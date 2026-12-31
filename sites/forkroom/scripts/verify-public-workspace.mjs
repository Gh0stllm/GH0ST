import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

// Exercise the Worker routes with the real D1 schema in a transient local database.
const root = new URL("../", import.meta.url);
const file = path => readFile(new URL(path, root), "utf8");
const sqlite = new DatabaseSync(":memory:");
for (const migration of ["0000_curious_old_lace", "0001_melted_mother_askani"]) {
  sqlite.exec(await file("drizzle/" + migration + ".sql"));
}
function statement(sql, values = []) {
  const s = sqlite.prepare(sql);
  return {
    bind: (...params) => statement(sql, params),
    first: async () => s.get(...values) || null,
    all: async () => ({results: s.all(...values)}),
    run: async () => ({meta: s.run(...values)}),
  };
}
globalThis.testBindings = {DB: {
  prepare: statement,
  async batch(queries) {
    sqlite.exec("BEGIN");
    try {
      const result = [];
      for (const query of queries) result.push(await query.run());
      sqlite.exec("COMMIT"); return result;
    } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  },
}};
function moduleUrl(source) {
  const js = ts.transpileModule(source, {compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
  }}).outputText;
  return "data:text/javascript;base64," + Buffer.from(js).toString("base64");
}
const agents = moduleUrl(await file("lib/agents.ts"));
const worker = (await file("app/api/workspace/route.ts"))
  .replace('import { env } from "cloudflare:workers";', "const env = globalThis.testBindings;")
  .replace('"@/lib/agents"', JSON.stringify(agents));
const {GET, POST} = await import(moduleUrl(worker));
const url = "https://studio.example/api/workspace";
const token = () => "fr_guest_" + randomBytes(32).toString("hex");
const alpha = {"x-forkroom-guest": token()}, betaToken = token();
const beta = {Authorization: "Bearer " + betaToken};
const native = {"oai-authenticated-user-id": "fixture-member", "oai-authenticated-user-full-name": "Member", ...alpha};
const get = (headers, query = "") => GET(new Request(url + query, {headers}));
const post = (headers, payload, origin = "https://studio.example") => POST(new Request(url, {
  method: "POST", headers: {"content-type": "application/json", origin, ...headers}, body: JSON.stringify(payload),
}));
const json = async r => {
  assert.equal(r.status, 200);
  assert.match(r.headers.get("cache-control"), /private, no-store/);
  return r.json();
};
try {
  const baseline = await json(await get({}));
  assert.equal(baseline.user, null);
  const watcher = baseline.agents.find(a => a.id === "watcher"), id = randomUUID();
  const fork = {action: "fork", parentId: watcher.id, parentVersion: 1, id,
    config: {...watcher.config, name: "My private Watcher"}};
  assert.equal((await post({}, fork)).status, 401);
  assert.equal((await post(alpha, fork, "https://unrelated.example")).status, 403);
  await json(await post(alpha, fork, "https://gh0st.fyi"));
  const a = await json(await get(alpha)), b = await json(await get(beta));
  assert(a.guest && b.guest); assert(a.agents.some(v => v.id === id && v.mine));
  assert(!b.agents.some(v => v.id === id)); assert.equal((await get(beta, "?agent=" + id)).status, 404);
  assert.equal(b.agents.find(v => v.id === "watcher").forks, watcher.forks);
  assert.equal((await get(native, "?agent=" + id)).status, 404);
  assert.equal((await json(await get(native))).user, "Member");
  assert.equal((await post(beta, {action: "publish", id, version: 1})).status, 403);
  const test = {id: randomUUID(), names: ["Watcher","A fork"], versions: [1,1], engine: "Instant preview",
    rounds: [{question: "Which receipt matters?", answers: ["Source", "Destination"], leftFirst: true, vote: "B"}]};
  await json(await post(alpha, {action: "test", test}));
  assert.equal((await json(await get(alpha))).tests[0].id, test.id);
  assert.equal((await json(await get(beta))).tests.length, 0);
  await json(await post(alpha, {action: "publish", id, version: 1}));
  assert.equal((await json(await get({}, "?agent=" + id + "&v=1"))).config.name, fork.config.name);
  await json(await post(alpha, {action: "update", id, version: 1, config: {...fork.config, name: "New private draft"}}));
  assert.equal((await get(beta, "?agent=" + id + "&v=2")).status, 404);
  assert.equal((await json(await get(beta, "?agent=" + id))).version, 1);
  // An earlier owner-only Site release remains readable by its owner until they publish it publicly.
  sqlite.exec("UPDATE agents SET release=json_remove(release,'$.visibility') WHERE release IS NOT NULL");
  sqlite.exec("UPDATE releases SET data=json_remove(data,'$.visibility')");
  assert.equal((await get(beta, "?agent=" + id + "&v=1")).status, 404);
  assert.equal((await json(await get(alpha, "?agent=" + id + "&v=1"))).version, 1);
  await json(await post(alpha, {action: "publish", id, version: 2}));
  assert.equal((await json(await get({}, "?agent=" + id + "&v=2"))).config.name, "New private draft");
  assert.equal((await get({}, "?agent=" + id + "&v=1")).status, 404);
  assert.equal((await json(await get({}, "?agent=midnight-cut&v=1"))).config.name, "Midnight Cut");
  console.log("Verified guest forks, sealed-off drafts, saved blind tests, explicit public shares, previously restricted versions and account isolation.");
} finally { sqlite.close(); }
