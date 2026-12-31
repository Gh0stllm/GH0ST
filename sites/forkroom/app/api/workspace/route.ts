import { env } from "cloudflare:workers";
import {
  seeds,
  allSeeds,
  sanitize,
  snapshot,
  type Agent,
  type Snapshot,
  type Config,
  type Round,
} from "@/lib/agents";
export const dynamic = "force-dynamic";
type Row = {
  id: string;
  owner: string;
  author: string;
  version: number;
  data: string;
  parent: string | null;
  release: string | null;
  updated: number;
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", "CDN-Cache-Control": "no-store", Vary: "Origin, Authorization, Cookie, X-Forkroom-Guest" },
  });
const problem = (s: string, n = 400) =>
  Object.assign(new Error(s), { status: n });
function db() {
  if (!env.DB) throw problem("Workspace storage is unavailable.", 503);
  return env.DB;
}
async function who(req: Request) {
  // The Sites dispatcher supplies authenticated identity on its own origin.
  // The public GH0ST relay sends only a browser credential to this service.
  const id = req.headers.get("oai-authenticated-user-id");
  if (!id) {
    const auth = req.headers.get("authorization");
    const key = req.headers.get("x-forkroom-guest") || auth?.match(/^Bearer (fr_guest_[0-9a-f]{64})$/)?.[1];
    if (!key) return { id: "", author: "", guest: false };
    if (!/^fr_guest_[0-9a-f]{64}$/.test(key)) throw problem("Invalid browser workspace credential.", 401);
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
    const digest = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, "0")).join("");
    return { id: "guest:" + digest, author: "Guest creator", guest: true };
  }
  let full = req.headers.get("oai-authenticated-user-full-name") || "Creator";
  try {
    if (
      req.headers.get("oai-authenticated-user-full-name-encoding") ===
      "percent-encoded-utf-8"
    )
      full = decodeURIComponent(full);
  } catch {}
  return { id, author: full.slice(0, 60), guest: false };
}
function unpack(r: Row, me: string): Agent {
  const content = JSON.parse(r.data);
  const latest = r.release ? JSON.parse(r.release) : null;
  return {
    id: r.id,
    author: r.author,
    version: r.version,
    config: content.config,
    parent: content.parent,
    mine: r.owner === me,
    released: latest?.visibility === "public" ? latest.version : 0,
    forks: 0,
    updated: r.updated,
  };
}
const getRow = (id: string) =>
  db().prepare("SELECT * FROM agents WHERE id=?").bind(id).first<Row>();
async function resolve(
  id: string,
  me: string,
  version?: number,
): Promise<Agent> {
  const r = await getRow(id);
  if (r && r.owner === me && (!version || r.version === version))
    return unpack(r, me);
  if (r?.release) {
    const release = JSON.parse(r.release) as Agent;
    if (isPublicRelease(release) && (!version || release.version === version))
      return { ...release, mine: false };
  }
  if (version) {
    const frozen = await db()
      .prepare("SELECT data FROM releases WHERE id=? AND agent=?")
      .bind(id + "@" + version, id)
      .first<{ data: string }>();
    if (frozen) {
      const record = JSON.parse(frozen.data);
      if (isPublicRelease(record) || r?.owner === me) return { ...record, mine: false };
    }
  }
  const seed = allSeeds.find((s) => s.id === id);
  if (seed && (!version || version === 1)) return seed;
  throw problem("This version is private or no longer available.", 404);
}
function isPublicRelease(agent: Agent & { visibility?: string }) {
  return agent.visibility === "public";
}
async function ensureSeed(a: Agent) {
  const seed = allSeeds.find(s => s.id === a.id);
  if (!seed) return;
  await db()
    .prepare(
      "INSERT OR IGNORE INTO agents(id,owner,author,version,data,parent,release,updated) VALUES(?,?,?,?,?,?,?,?)",
    )
    .bind(
      seed.id,
      "system:forkroom",
      seed.author,
      seed.version,
      JSON.stringify({ config: seed.config, parent: seed.parent }),
      seed.parent?.id ?? null,
      JSON.stringify(seed),
      0,
    )
    .run();
}
function err(e: unknown) {
  return reply(
    { error: e instanceof Error ? e.message : "Please try again." },
    Number((e as { status?: number })?.status) || 400,
  );
}
const balanceQuery = `10000 - COALESCE((SELECT SUM(price) FROM usage_receipts WHERE buyer=?),0) + COALESCE((SELECT SUM(json_extract(part.value,'$.amount')) FROM usage_receipts, json_each(usage_receipts.payouts) part WHERE json_extract(part.value,'$.owner')=?),0)`;
async function wallet(id: string) {
  if (!id) return { balance: 0, recent: [] };
  const balance = await db()
    .prepare("SELECT (" + balanceQuery + ") AS n")
    .bind(id, id)
    .first<{ n: number }>();
  const recent = await db()
    .prepare(
      `SELECT id,agent,buyer,price,payouts,created FROM usage_receipts WHERE buyer=? OR EXISTS(SELECT 1 FROM json_each(payouts) j WHERE json_extract(j.value,'$.owner')=?) ORDER BY created DESC LIMIT 12`,
    )
    .bind(id, id)
    .all<any>();
  return {
    balance: (balance?.n || 0) / 100,
    recent: recent.results.map((r) => ({
      id: r.id,
      created: r.created,
      spent: r.buyer === id ? r.price / 100 : 0,
      earned:
        JSON.parse(r.payouts)
          .filter((p: any) => p.owner === id)
          .reduce((n: number, p: any) => n + p.amount, 0) / 100,
    })),
  };
}
async function distribution(agent: Agent) {
  const parts: { owner: string; name: string; amount: number }[] = [];
  let a: Snapshot = agent;
  let parent: Snapshot | null = agent.parent;
  let available = 100;
  const seen = new Set<string>();
  while (available > 0) {
    if (seen.has(a.id) || seen.size >= 64)
      throw problem("The fork lineage could not be resolved.");
    seen.add(a.id);
    const record = await getRow(a.id);
    const seed = allSeeds.find((s) => s.id === a.id);
    const owner = seed ? "system:forkroom" : record?.owner;
    if (!owner) throw problem("A creator record is missing.", 409);
    const upstream = parent
      ? Math.floor((available * parent.config.upstreamShare) / 100)
      : 0;
    parts.push({ owner, name: a.config.name, amount: available - upstream });
    if (!upstream || !parent) break;
    available = upstream;
    a = parent;
    const row = await getRow(a.id);
    parent = row
      ? JSON.parse(row.data).parent
      : allSeeds.find((s) => s.id === a.id)?.parent || null;
  }
  return parts;
}
export async function GET(req: Request) {
  try {
    const me = await who(req),
      url = new URL(req.url);
    if (url.searchParams.get("agent")) {
      const v = Number(url.searchParams.get("v"));
      return reply(
        await resolve(url.searchParams.get("agent")!, me.id, v || undefined),
      );
    }
    const sql = db();
    const builtInForkIds = allSeeds.filter(s => s.parent).map(s => s.id);
    const [records, counts, props, history] = await Promise.all([
      sql
        .prepare(
          "SELECT * FROM agents WHERE owner=? OR json_extract(release,'$.visibility')='public' ORDER BY updated DESC",
        )
        .bind(me.id)
        .all<Row>(),
      sql
        .prepare(
          `SELECT parent,COUNT(*) AS n FROM agents WHERE parent IS NOT NULL AND (json_extract(release,'$.visibility')='public' OR owner=?) AND id NOT IN (${builtInForkIds.map(() => "?").join(",")}) GROUP BY parent`,
        )
        .bind(me.id, ...builtInForkIds)
        .all<{ parent: string; n: number }>(),
      sql
        .prepare(
          "SELECT * FROM proposals WHERE sender=? OR receiver=? ORDER BY created DESC LIMIT 150",
        )
        .bind(me.id, me.id)
        .all<any>(),
      sql
        .prepare(
          "SELECT id,data,created FROM comparisons WHERE owner=? ORDER BY created DESC LIMIT 100",
        )
        .bind(me.id)
        .all<any>(),
    ]);
    const map = new Map(seeds.map((s) => [s.id, { ...s }]));
    for (const r of records.results) {
      const a =
        r.owner === me.id
          ? unpack(r, me.id)
          : { ...JSON.parse(r.release!), mine: false };
      const seed = allSeeds.find(s => s.id === r.id);
      if (seed) a.forks = seed.forks;
      map.set(r.id, a);
    }
    for (const entry of counts.results) {
      const a = map.get(entry.parent);
      if (a) a.forks += entry.n;
    }
    return reply({
      agents: [...map.values()],
      user: me.id ? me.author : null,
      guest: me.guest,
      wallet: await wallet(me.id),
      proposals: props.results.map((p) => ({
        ...JSON.parse(p.data),
        id: p.id,
        source: p.source,
        target: p.target,
        status: p.status,
        created: p.created,
        incoming: p.receiver === me.id,
      })),
      tests: history.results.map((t) => ({
        ...JSON.parse(t.data),
        id: t.id,
        created: t.created,
      })),
    });
  } catch (e) {
    return err(e);
  }
}
export async function POST(req: Request) {
  try {
    const me = await who(req);
    if (!me.id) return reply({ error: "Open Forkroom in your browser to save changes." }, 401);
    const origin = req.headers.get("origin");
    if (origin && origin !== new URL(req.url).origin && !(origin === "https://gh0st.fyi" && me.guest))
      return reply({ error: "Invalid request origin." }, 403);
    if (req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
      return reply({ error: "Send a JSON workspace change." }, 415);
    const body = await req.text();
    if (body.length > 80000) throw problem("This change is too large.");
    const b = JSON.parse(body);
    const sql = db(),
      now = Date.now();
    if (b.action === "create" || b.action === "fork") {
      const c = sanitize(b.config);
      let parent: Snapshot | null = null;
      if (b.action === "fork") {
        const a = await resolve(
          String(b.parentId),
          me.id,
          Number(b.parentVersion),
        );
        await ensureSeed(a);
        parent = snapshot(a);
      }
      const id = String(b.id);
      if (!/^[a-f0-9-]{36}$/.test(id))
        throw problem("Invalid agent identifier.");
      const data = JSON.stringify({ config: c, parent });
      const op = await sql
        .prepare(
          "INSERT OR IGNORE INTO agents(id,owner,author,data,version,parent,updated) VALUES(?,?,?,?,1,?,?)",
        )
        .bind(id, me.id, me.author, data, parent?.id ?? null, now)
        .run();
      if (!op.meta.changes) {
        const prior = await getRow(id);
        if (prior?.owner !== me.id || prior.data !== data)
          throw problem("This identifier is in use.", 409);
      }
      return reply({ id });
    }
    if (b.action === "update" || b.action === "publish") {
      const row = await getRow(String(b.id));
      if (!row || row.owner !== me.id)
        throw problem("Only the maintainer can change this agent.", 403);
      if (row.version !== b.version)
        throw problem("This agent changed. Reload it before saving.", 409);
      const a = unpack(row, me.id);
      if (b.action === "update") {
        const config = sanitize(b.config);
        const op = await sql
          .prepare(
            "UPDATE agents SET data=?,version=version+1,updated=? WHERE id=? AND version=?",
          )
          .bind(
            JSON.stringify({ config, parent: a.parent }),
            now,
            a.id,
            a.version,
          )
          .run();
        if (!op.meta.changes)
          throw problem("The version changed. Reload and retry.", 409);
      } else {
        const published = JSON.stringify({
          ...a,
          mine: false,
          released: a.version,
          visibility: "public",
        });
        const result = await sql.batch([
          sql
            .prepare(
              "INSERT INTO releases(id,agent,data) SELECT ?,?,? FROM agents WHERE id=? AND version=? ON CONFLICT(id) DO UPDATE SET data=excluded.data WHERE releases.agent=excluded.agent",
            )
            .bind(a.id + "@" + a.version, a.id, published, a.id, a.version),
          sql
            .prepare(
              "UPDATE agents SET release=?,updated=? WHERE id=? AND version=?",
            )
            .bind(published, now, a.id, a.version),
        ]);
        if (!result[1].meta.changes)
          throw problem("This version changed. Reload and retry.", 409);
      }
      return reply({ id: a.id });
    }
    if (b.action === "propose") {
      const source = await resolve(String(b.id), me.id);
      if (!source.mine || !source.parent)
        throw problem("Choose a fork you own.");
      const parent = source.parent;
      const target = await getRow(parent.id);
      if (!target) throw problem("Parent agent is unavailable.");
      const field = String(b.field) as keyof Config;
      if (!["instructions", "knowledge", "style"].includes(field))
        throw problem("Choose one behaviour change.");
      if (source.config[field] === parent.config[field])
        throw problem("Change this field in your fork first.");
      const data = JSON.stringify({
        targetName: parent.config.name,
        sourceName: source.config.name,
        field,
        before: parent.config[field],
        after: source.config[field],
      });
      const id = String(b.requestId);
      if (!/^[a-f0-9-]{36}$/.test(id)) throw problem("Invalid request.");
      await sql
        .prepare(
          "INSERT OR IGNORE INTO proposals(id,target,source,sender,receiver,data,status,created) VALUES(?,?,?,?,?,?,'open',?)",
        )
        .bind(id, parent.id, source.id, me.id, target.owner, data, now)
        .run();
      return reply({ id });
    }
    if (b.action === "review") {
      const p = await sql
        .prepare("SELECT * FROM proposals WHERE id=? AND receiver=?")
        .bind(String(b.id), me.id)
        .first<any>();
      if (!p) throw problem("Proposal unavailable.", 404);
      if (p.status !== "open") return reply({ id: p.id });
      if (b.decision === "decline") {
        await sql
          .prepare(
            "UPDATE proposals SET status='declined' WHERE id=? AND status='open'",
          )
          .bind(p.id)
          .run();
        return reply({ id: p.id });
      }
      if (b.decision !== "merge") throw problem("Choose a decision.");
      const t = await getRow(p.target);
      if (!t || t.owner !== me.id) throw problem("Parent unavailable.", 403);
      const content = JSON.parse(t.data),
        delta = JSON.parse(p.data);
      if (content.config[delta.field] !== delta.before)
        throw problem(
          "The parent field changed since the fork. Reconcile it in a fresh fork.",
          409,
        );
      content.config = sanitize({
        ...content.config,
        [delta.field]: delta.after,
      });
      const result = await sql.batch([
        sql
          .prepare(
            "UPDATE agents SET data=?,version=version+1,updated=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM proposals WHERE id=? AND status='open')",
          )
          .bind(JSON.stringify(content), now, t.id, t.version, p.id),
        sql
          .prepare(
            "UPDATE proposals SET status='merged' WHERE id=? AND status='open' AND changes()=1",
          )
          .bind(p.id),
      ]);
      if (!result[0].meta.changes)
        throw problem("The parent changed. Refresh and retry.", 409);
      return reply({ id: t.id });
    }
    if (b.action === "meter") {
      if (!/^[a-f0-9-]{36}$/.test(String(b.requestId)))
        throw problem("Invalid run identifier.");
      const a = await resolve(String(b.id), me.id, Number(b.version));
      const parts = await distribution(a);
      const op = await sql
        .prepare(
          "INSERT OR IGNORE INTO usage_receipts(id,buyer,agent,price,payouts,created) SELECT ?,?,?,100,?,? WHERE (" +
            balanceQuery +
            ") >= 100",
        )
        .bind(
          b.requestId,
          me.id,
          a.id,
          JSON.stringify(parts),
          now,
          me.id,
          me.id,
        )
        .run();
      if (!op.meta.changes) {
        const old = await sql
          .prepare("SELECT buyer,agent FROM usage_receipts WHERE id=?")
          .bind(b.requestId)
          .first<{ buyer: string; agent: string }>();
        if (old?.buyer !== me.id || old.agent !== a.id)
          throw problem("Insufficient demo credits or expired run.", 409);
      }
      return reply({
        id: b.requestId,
        payouts: parts
          .filter((p) => p.amount)
          .map((p) => ({ name: p.name, credits: p.amount / 100 })),
      });
    }
    if (b.action === "test") {
      const v = b.test;
      if (
        !v ||
        !/^[a-f0-9-]{36}$/.test(v.id) ||
        !Array.isArray(v.rounds) ||
        v.rounds.length < 1 ||
        v.rounds.length > 5 ||
        !Array.isArray(v.names) ||
        v.names.length !== 2 ||
        !v.names.every(
          (n: unknown) => typeof n === "string" && n.length <= 60,
        ) ||
        !Array.isArray(v.versions) ||
        v.versions.length !== 2 ||
        !v.versions.every(Number.isInteger)
      )
        throw problem("Invalid test results.");
      for (const r of v.rounds as Round[]) {
        if (
          typeof r.question !== "string" ||
          r.question.length > 600 ||
          typeof r.leftFirst !== "boolean" ||
          !Array.isArray(r.answers) ||
          r.answers.length !== 2 ||
          !r.answers.every((a) => typeof a === "string" && a.length <= 5000) ||
          !["A", "B", "tie"].includes(r.vote)
        )
          throw problem("Invalid test round.");
      }
      await sql
        .prepare(
          "INSERT OR IGNORE INTO comparisons(id,owner,data,created) VALUES(?,?,?,?)",
        )
        .bind(
          v.id,
          me.id,
          JSON.stringify({
            names: v.names,
            versions: v.versions,
            rounds: v.rounds,
            engine: String(v.engine).slice(0, 60),
          }),
          now,
        )
        .run();
      return reply({ id: v.id });
    }
    return reply({ error: "Unknown operation." }, 400);
  } catch (e) {
    return err(e);
  }
}
