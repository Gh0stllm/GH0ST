"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { guestWorkspaceDurable, workspaceFetch } from "@/lib/workspace-client";
import {
  GitFork,
  GitBranch,
  GitMerge,
  Compass,
  Layers,
  FlaskConical,
  Plus,
  Search,
  Bookmark,
  SlidersHorizontal,
  Film,
  ScanEye,
  Cable,
  ScrollText,
  Archive,
  Network,
  Hammer,
  Feather,
  Map,
  Disc3,
  CookingPot,
  BookOpen,
  Check,
  X,
  CircleHelp,
  Play,
  Ellipsis,
  Share2,
  Copy,
  EyeOff,
  ChevronDown,
  RotateCcw,
  Pencil,
  PanelTop,
  UserRound,
  Menu,
  CheckCheck,
  Activity,
} from "lucide-react";
import {
  seeds,
  allSeeds,
  protocolKinds,
  kinds,
  numberOf,
  snapshot,
  type Agent,
  type Battle,
  type Config,
  type Kind,
  type Proposal,
  type Snapshot,
} from "@/lib/agents";
import { covers } from "@/lib/art";
import { studioBase } from "@/lib/studio-base";
import BranchArt from "@/components/BranchArt";
import {
  Dialog,
  Editor,
  TryAgent,
  BlindTest,
  ProposalForm,
  Results,
  score,
} from "@/components/StudioTools";
type Screen = "Explore" | "Workspace" | "Blind tests";
type Mode =
  | "details"
  | "fork"
  | "edit"
  | "create"
  | "try"
  | "compare"
  | "propose"
  | "settings"
  | null;
const icons = {
  Watcher: ScanEye,
  Bridge: Cable,
  Bounties: ScrollText,
  Memory: Archive,
  Synapse: Network,
  Forge: Hammer,
  "Film & TV": Film,
  Writing: Feather,
  Travel: Map,
  Music: Disc3,
  Cooking: CookingPot,
  Books: BookOpen,
};
const projectLinks: Partial<Record<Kind, string>> = {
  Watcher: "https://gh0st.fyi/watcher/",
  Bridge: "https://bridge.gh0st.fyi/",
  Bounties: "https://gh0st.fyi/bounties/",
  Memory: "https://gh0st.fyi/memory/",
  Synapse: "https://gh0st.fyi/synapse/",
  Forge: "https://gh0st.fyi/forge/",
};
const fmt = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
type Data = {
  guest?: boolean;
  wallet?: {
    balance: number;
    recent: { id: string; created: number; spent: number; earned: number }[];
  };
  agents: Agent[];
  user: string | null;
  tests: Battle[];
  proposals: Proposal[];
};
function Card({
  a,
  open,
  fork,
  saved,
  toggle,
}: {
  a: Agent;
  open: () => void;
  fork: () => void;
  saved: boolean;
  toggle: () => void;
}) {
  const Icon = icons[a.config.category];
  return (
    <article className="agent-card">
      <button
        className="cover-button"
        onClick={open}
        aria-label={"Open " + a.config.name}
      >
        <img
          className="cover"
          src={studioBase + "art/" + covers[a.config.category] + ".webp"}
          alt=""
        />
      </button>
      <button
        className={"save-button " + (saved ? "marked" : "")}
        onClick={toggle}
        aria-label={(saved ? "Unsave " : "Save ") + a.config.name}
        aria-pressed={saved}
      >
        <Bookmark size={15} fill={saved ? "currentColor" : "none"} />
      </button>
      <div className="card-body">
        <div className="category">
          <Icon size={13} />
          {a.config.category}
        </div>
        <button onClick={open} className="card-title">
          {a.config.name}
        </button>
        <p>{a.config.description}</p>
      </div>
      <div className="card-foot">
        <span className="card-version">
          <GitBranch size={13} />
          {numberOf(a.version)}
        </span>
        <span className="foot-divider" />
        <span className="card-forks">
          {a.forks} {a.forks === 1 ? "fork" : "forks"}
        </span>
        <button className="fork-small" onClick={fork}>
          <GitFork size={14} />
          Fork
        </button>
      </div>
    </article>
  );
}
function Empty({
  title,
  text,
  action,
  go,
}: {
  title: string;
  text: string;
  action?: string;
  go?: () => void;
}) {
  return (
    <div className="empty">
      <Layers size={27} />
      <h3>{title}</h3>
      <p>{text}</p>
      {action && (
        <button className="btn" onClick={go}>
          {action}
        </button>
      )}
    </div>
  );
}
export default function Home() {
  const [data, setData] = useState<Data>({
      agents: seeds,
      user: null,
      tests: [],
      proposals: [],
    }),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [screen, setScreen] = useState<Screen>("Explore"),
    [workspace, setWorkspace] = useState("My agents"),
    [mode, setMode] = useState<Mode>(null),
    [selected, setSelected] = useState<Agent>(seeds[0]),
    [pair, setPair] = useState<[Snapshot, Snapshot] | undefined>(),
    [battle, setBattle] = useState<Battle | null>(null),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("All"),
    [sort, setSort] = useState("Featured"),
    [showSort, setShowSort] = useState(false),
    [saved, setSaved] = useState<string[]>([]),
    [privateList, setPrivateList] = useState(""),
    [protocolNotes, setProtocolNotes] = useState(""),
    [toast, setToast] = useState(""),
    [mobileNav, setMobileNav] = useState(false),
    [actionBusy, setActionBusy] = useState(false),
    [detailErr, setDetailErr] = useState(""),
    [split, setSplit] = useState("10"),
    [link, setLink] = useState("");
  const library = useRef<HTMLElement>(null),
    toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    loadedLink = useRef(false);
  function tell(s: string) {
    setToast(s);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3400);
  }
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await workspaceFetch();
      const d = (await r.json()) as Data & { error?: string };
      if (!r.ok) throw Error(d.error || "Couldn’t load the workspace.");
      setData(d);
      setError("");
      return d as Data;
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load().catch(() => {});
    try {
      const s = JSON.parse(localStorage.getItem("forkroom-bookmarks") || "[]");
      if (Array.isArray(s)) setSaved(s);
      setPrivateList(localStorage.getItem("forkroom-private-film-list") || "");
      setProtocolNotes(localStorage.getItem("gh0st-forkroom-notes") || "");
    } catch {}
  }, [load]);
  useEffect(() => {
    if (loadedLink.current) return;
    loadedLink.current = true;
    const url = new URL(window.location.href),
      id = url.searchParams.get("agent");
    if (id) {
      workspaceFetch(
          new URLSearchParams({
            agent: id,
            v: url.searchParams.get("v") || "",
          }),
      )
        .then(async (r) => {
          const a = (await r.json()) as Agent & { error: string };
          if (!r.ok) throw Error(a.error);
          setSelected(a);
          setMode("details");
        })
        .catch((e) => tell(e.message));
    }
  }, []);
  async function mutate(payload: Record<string, unknown>) {
    const r = await workspaceFetch(undefined, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const v = (await r.json()) as { id: string; error?: string };
    if (!r.ok) throw Error(v.error || "Couldn’t save changes.");
    const updated = await load();
    return { ...v, updated };
  }
  function open(a: Agent, m: Mode = "details") {
    setSelected(a);
    setDetailErr("");
    setLink("");
    setMode(m);
  }
  function nav(s: Screen) {
    setScreen(s);
    setMode(null);
    setBattle(null);
    setMobileNav(false);
    setSearch("");
    setFilter("All");
    setShowSort(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function close() {
    setMode(null);
    setDetailErr("");
    setLink("");
    if (new URL(window.location.href).searchParams.has("agent"))
      history.replaceState(null, "", location.pathname);
  }
  function bookmark(id: string) {
    const exists = saved.includes(id),
      n = exists ? saved.filter((s) => s !== id) : [...saved, id];
    setSaved(n);
    try {
      localStorage.setItem("forkroom-bookmarks", JSON.stringify(n));
    } catch {}
    tell(exists ? "Removed from saved agents" : "Saved to your workspace");
  }
  function compare(a?: Agent) {
    let p: [Snapshot, Snapshot] | undefined;
    if (a?.parent) p = [a.parent, snapshot(a)];
    else if (a) {
      const child = data.agents.find((x) => x.parent?.id === a.id);
      p = [
        snapshot(a),
        snapshot(
          child ||
            data.agents.find(
              (x) => x.id !== a.id && x.config.category === a.config.category,
            ) ||
            data.agents.find((x) => x.id !== a.id)!,
        ),
      ];
    } else {
      const featured =
        data.agents.find((x) => x.id === "watcher-field-notes") ||
        seeds[seeds.length - 1];
      p = [featured.parent || snapshot(seeds[0]), snapshot(featured)];
    }
    setPair(p);
    setMode("compare");
    setMobileNav(false);
  }
  async function share(a: Agent) {
    setActionBusy(true);
    setDetailErr("");
    try {
      if (a.mine && a.released !== a.version) {
        const result = await mutate({
          action: "publish",
          id: a.id,
          version: a.version,
        });
        const next = result.updated.agents.find(
          (item: Agent) => item.id === a.id,
        );
        if (next) setSelected(next);
      }
      const url = new URL(location.pathname, location.origin);
      url.searchParams.set("agent", a.id);
      url.searchParams.set("v", String(a.version));
      setLink(url.href);
      try {
        await navigator.clipboard.writeText(url.href);
        tell("Version link copied");
      } catch {
        tell("Version link is ready");
      }
    } catch (e) {
      setDetailErr((e as Error).message);
    } finally {
      setActionBusy(false);
    }
  }
  async function onDone(id: string) {
    try {
      const r = await workspaceFetch(new URLSearchParams({agent: id}));
      const a = (await r.json()) as Agent & { error: string };
      if (!r.ok) throw Error(a.error);
      setScreen("Workspace");
      setWorkspace("My agents");
      setSelected(a);
      setMode("details");
      tell("Version saved to your workspace");
    } catch (e) {
      tell((e as Error).message);
      close();
    }
  }
  async function decide(p: Proposal, decision: string) {
    setActionBusy(true);
    try {
      await mutate({ action: "review", id: p.id, decision });
      tell(
        decision === "merge"
          ? "Change merged into the parent"
          : "Proposal declined",
      );
    } catch (e) {
      tell((e as Error).message);
    } finally {
      setActionBusy(false);
    }
  }
  const all = data.agents;
  const savedStarters = allSeeds.filter(
    (a) => saved.includes(a.id) && !all.some((current) => current.id === a.id),
  );
  const collection = screen === "Workspace" && workspace === "Saved"
    ? [...all, ...savedStarters] : all;
  const filterKinds = kinds.filter((kind) =>
    protocolKinds.some((official) => official === kind) ||
    collection.some((a) => a.config.category === kind),
  );
  const list = collection
    .filter((a) =>
      screen !== "Workspace"
        ? a.released > 0 || !a.mine
        : workspace === "Saved"
          ? saved.includes(a.id)
          : a.mine,
    )
    .filter((a) => filter === "All" || a.config.category === filter)
    .filter((a) =>
      (
        a.config.name +
        " " +
        a.config.description +
        " " +
        a.config.category +
        " " +
        a.author
      )
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Name A–Z"
        ? a.config.name.localeCompare(b.config.name)
        : sort === "Most forked"
          ? b.forks - a.forks
          : sort === "Recently updated"
            ? b.updated - a.updated
            : 0,
    );
  const results = screen === "Blind tests";
  const items =
    screen === "Explore" ||
    (screen === "Workspace" && workspace !== "Proposals");
  const viewNav = (name: Screen, Icon: typeof Compass) => (
    <button
      className={"nav-link " + (screen === name ? "current" : "")}
      onClick={() => nav(name)}
      aria-current={screen === name ? "page" : undefined}
    >
      <Icon size={16} />
      {name}
    </button>
  );
  return (
    <>
      <header className="topbar">
        <div className="top-inner">
          <button
            className="brand"
            aria-label="GH0ST Forkroom home"
            onClick={() => nav("Explore")}
          >
            <img className="brand-mark" src={studioBase + "favicon.svg"} alt="" width="36" height="36" />
            <span className="brand-type"><span>GH0ST</span><span>Forkroom</span></span>
          </button>
          <nav aria-label="Main navigation">
            {viewNav("Explore", Compass)}
            {viewNav("Workspace", Layers)}
            {viewNav("Blind tests", FlaskConical)}
          </nav>
          <div className="head-end">
            <button
              className="btn dark create-top"
              onClick={() => open(seeds[0], "create")}
            >
              <Plus size={16} />
              Create agent
            </button>
            <button
              className="avatar"
              title="Profile and preferences"
              aria-label="Profile and preferences"
              onClick={() => setMode("settings")}
            >
              {data.user && data.user !== "Creator" ? (
                data.user[0].toUpperCase()
              ) : (
                <UserRound size={16} />
              )}
            </button>
            <button
              className="icon nav-toggle"
              aria-label="Open navigation"
              aria-expanded={mobileNav}
              onClick={() => setMobileNav(!mobileNav)}
            >
              <Menu size={20} />
            </button>
          </div>
        </div>
        {mobileNav && (
          <div className="mobile-menu">
            {viewNav("Explore", Compass)}
            {viewNav("Workspace", Layers)}
            {viewNav("Blind tests", FlaskConical)}
          </div>
        )}
      </header>
      <main className="shell">
        {screen === "Explore" && (
          <section className="hero">
            <div className="hero-copy">
              <div className="hero-label">
                <GitBranch size={14} /> Agent studio
              </div>
              <h1>
                GH0ST
                <br />
                <em>Forkroom.</em>
              </h1>
              <p>
                Give a GH0ST agent your own instructions. Put it up against the
                original and pick the better answer before the names are revealed.
              </p>
              <div className="actions">
                <button
                  className="btn lime"
                  onClick={() => {
                    library.current?.scrollIntoView({
                      behavior: "smooth",
                      block: "start",
                    });
                  }}
                >
                  <Compass size={16} />
                  Explore agents
                </button>
                <button
                  className="btn hero-secondary"
                  onClick={() => compare()}
                >
                  <FlaskConical size={15} />
                  Try a blind test
                </button>
              </div>
            </div>
            <div className="hero-art">
              <BranchArt />
            </div>
          </section>
        )}
        {error && (
          <div className="load-error" role="alert">
            {error}
            <button onClick={() => load().catch(() => {})}>
              <RotateCcw size={14} />
              Retry
            </button>
          </div>
        )}
        <section ref={library} className="library">
          <div className="section-line">
            <div>
              {screen === "Workspace" && (
                <div className="section-kicker">Personal workspace</div>
              )}
              {results && <div className="section-kicker">Comparison lab</div>}
              <h2>
                {screen === "Explore"
                  ? "Protocol agents"
                  : screen === "Workspace"
                    ? "Workspace"
                    : "Blind tests"}
              </h2>
              {screen !== "Explore" && (
                <p className="subhead">
                  {results
                    ? "Compare two versions without knowing which wrote each answer."
                    : "Your agents, saved discoveries, and upstream proposals."}
                </p>
              )}
            </div>
            {screen === "Explore" ? (
              <div className="search">
                <Search size={16} />
                <input
                  aria-label="Search agents"
                  placeholder="Search…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <button
                    className="clear"
                    aria-label="Clear search"
                    onClick={() => setSearch("")}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ) : results ? (
              <button className="btn primary" onClick={() => compare()}>
                <Plus size={15} />
                New blind test
              </button>
            ) : (
              <button
                className="btn primary"
                onClick={() => open(seeds[0], "create")}
              >
                <Plus size={15} />
                Create agent
              </button>
            )}
          </div>
          {screen === "Workspace" && (
            <div className="workspace-tabs">
              {["My agents", "Saved", "Proposals"].map((s) => (
                <button
                  key={s}
                  className={s === workspace ? "active" : ""}
                  onClick={() => setWorkspace(s)}
                >
                  {s}
                  {s === "Proposals" &&
                    data.proposals.filter((p) => p.status === "open").length >
                      0 && (
                      <span>
                        {" "}
                        {
                          data.proposals.filter((p) => p.status === "open")
                            .length
                        }
                      </span>
                    )}
                </button>
              ))}
            </div>
          )}
          {items && (
            <>
              <div className="filters">
                <div className="chips">
                  {["All", ...filterKinds].map((s) => (
                    <button
                      key={s}
                      onClick={() => setFilter(s)}
                      className={"chip " + (filter === s ? "active" : "")}
                      aria-pressed={filter === s}
                    >
                      {s === "All" ? "All agents" : s}
                    </button>
                  ))}
                </div>
                <div className="sort">
                  <button
                    className="sort-button"
                    onClick={() => setShowSort(!showSort)}
                    aria-expanded={showSort}
                  >
                    <SlidersHorizontal size={14} />
                    {sort}
                    <ChevronDown size={13} />
                  </button>
                  {showSort && (
                    <div className="drop">
                      {[
                        "Featured",
                        "Name A–Z",
                        "Most forked",
                        "Recently updated",
                      ].map((s) => (
                        <button
                          key={s}
                          onClick={() => {
                            setSort(s);
                            setShowSort(false);
                          }}
                        >
                          {s}
                          {s === sort && <Check size={14} />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {list.length ? (
                <div className="cards">
                  {list.map((a) => (
                    <Card
                      key={a.id}
                      a={a}
                      open={() => open(a)}
                      fork={() => open(a, "fork")}
                      saved={saved.includes(a.id)}
                      toggle={() => bookmark(a.id)}
                    />
                  ))}
                </div>
              ) : (
                <Empty
                  title={
                    loading
                      ? "Loading agents…"
                      : search || filter !== "All"
                        ? "No matching agents"
                        : workspace === "Saved"
                          ? "Your saved agents live here"
                          : "Give an agent your own spin"
                  }
                  text={
                    search || filter !== "All"
                      ? "Try a different search or category."
                      : workspace === "Saved"
                        ? "Bookmark an agent in the library to find it here."
                        : "Fork a starter, or create your own agent from scratch."
                  }
                  action={
                    search || filter !== "All"
                      ? "Clear filters"
                      : "Explore agents"
                  }
                  go={() => {
                    if (search || filter !== "All") {
                      setSearch("");
                      setFilter("All");
                    } else nav("Explore");
                  }}
                />
              )}
            </>
          )}
          {results &&
            (data.tests.length ? (
              <div className="history">
                {data.tests.map((t) => (
                  <button key={t.id} onClick={() => setBattle(t)}>
                    <span className="item-icon">
                      <FlaskConical size={20} />
                    </span>
                    <span>
                      <b>{t.names.join(" vs. ")}</b>
                      <small>
                        {t.rounds.length} questions · {t.engine} ·{" "}
                        {fmt(t.created)}
                      </small>
                    </span>
                    <code>
                      {score(t)[0]} – {score(t)[1]}
                    </code>
                  </button>
                ))}
              </div>
            ) : (
              <Empty
                title="Your first blind test"
                text="Give Watcher and its fork the same launch evidence. Vote on their answers, then reveal which agent wrote each one."
                action="Start comparison"
                go={() => compare()}
              />
            ))}
          {screen === "Workspace" &&
            workspace === "Proposals" &&
            (data.proposals.length ? (
              <div className="proposal-list">
                {data.proposals.map((p) => (
                  <article className="proposal" key={p.id}>
                    <div className="section-line">
                      <h3>
                        <GitMerge size={18} /> {p.sourceName} → {p.targetName}
                      </h3>
                      <code>{p.status}</code>
                    </div>
                    <small>
                      {p.field} · {fmt(p.created)}
                    </small>
                    <div className="diff old">
                      <small>Original</small>
                      <p>{p.before || "Empty"}</p>
                    </div>
                    <div className="diff new">
                      <small>Proposed</small>
                      <p>{p.after || "Empty"}</p>
                    </div>
                    {p.incoming && p.status === "open" && (
                      <div className="actions">
                        <button
                          disabled={actionBusy}
                          className="btn primary"
                          onClick={() => decide(p, "merge")}
                        >
                          Merge change
                        </button>
                        <button
                          disabled={actionBusy}
                          className="btn"
                          onClick={() => decide(p, "decline")}
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <Empty
                title="No upstream proposals yet"
                text="Edit a fork, then propose one behaviour change to its parent."
              />
            ))}
        </section>
        <footer>
          <span>
            <GitFork size={14} /> GH0ST Forkroom
          </span>
          <a href="https://gh0st.fyi/">gh0st.fyi</a>
        </footer>
      </main>
      {mode === "details" && (
        <Dialog title="Agent details" onClose={close}>
          <div className="dialog-body stack">
            <img
              className="detail-cover"
              alt=""
              src={studioBase + "art/" + covers[selected.config.category] + ".webp"}
            />
            <div className="meta">
              {selected.config.category}
              <span>·</span>
              {numberOf(selected.version)}
              <span>·</span>
              {selected.author}
            </div>
            <h2 className="detail-name">{selected.config.name}</h2>
            <p className="soft">{selected.config.description}</p>
            {projectLinks[selected.config.category] && (
              <a href={projectLinks[selected.config.category]} target="_blank" rel="noreferrer" className="project-reference">
                Open GH0ST {selected.config.category}
              </a>
            )}
            <div className="actions">
              <button
                className="btn primary"
                onClick={() => open(selected, "fork")}
              >
                <GitFork size={15} />
                Fork agent
              </button>
              <button className="btn" onClick={() => setMode("try")}>
                <Play size={15} />
                Try agent
              </button>
              <button className="btn" onClick={() => compare(selected)}>
                <FlaskConical size={15} />
                Compare
              </button>
            </div>
            <div className="spec">
              <h4>Instructions</h4>
              <p>{selected.config.instructions}</p>
              {selected.config.knowledge && (
                <>
                  <h4>Shareable knowledge</h4>
                  <p>{selected.config.knowledge}</p>
                </>
              )}
              <small>
                {selected.config.style} responses · Up to{" "}
                {selected.config.limit} choices
              </small>
            </div>
            {selected.parent && (
              <div className="source-line">
                <GitBranch size={16} />
                Forked from <strong>{selected.parent.config.name}</strong>
                <code>{numberOf(selected.parent.version)}</code>
              </div>
            )}
            <details>
              <summary>Creator split</summary>
              <small>
                Preview the direct parent share. Optional demo-credit runs
                distribute credits through the fork’s ancestry.
              </small>
              <label>
                Practice credits to split
                <input
                  type="number"
                  min="0"
                  max="1000000"
                  step="0.1"
                  value={split}
                  onChange={(e) => setSplit(e.target.value)}
                />
              </label>
              <p>
                {selected.parent
                  ? selected.parent.config.name +
                    " (parent) · " +
                    selected.parent.config.upstreamShare +
                    "% · " +
                    (
                      (Math.max(0, Number(split)) *
                        selected.parent.config.upstreamShare) /
                      100
                    ).toFixed(2) + " credits"
                  : "Original agent · no parent share"}
              </p>
              <p>
                {selected.config.name} ·{" "}
                {(
                  Math.max(0, Number(split)) *
                  (1 - (selected.parent?.config.upstreamShare || 0) / 100)
                ).toFixed(2)} credits
              </p>
              <small>
                New forks of this version reserve{" "}
                {selected.config.upstreamShare}% for it.
              </small>
            </details>
            <div className="actions">
              {selected.mine && (
                <button className="btn" onClick={() => open(selected, "edit")}>
                  <Pencil size={14} />
                  Edit agent
                </button>
              )}
              {selected.mine && selected.parent && (
                <button className="btn" onClick={() => setMode("propose")}>
                  <GitMerge size={15} />
                  Propose change
                </button>
              )}
              <button
                className="btn"
                disabled={actionBusy}
                onClick={() => share(selected)}
              >
                <Share2 size={14} />
                {selected.mine && selected.released !== selected.version
                  ? "Publish publicly"
                  : "Copy version link"}
              </button>
            </div>
            {selected.mine && selected.released !== selected.version && (
              <small>Publishing shares this version’s instructions and knowledge with everyone{selected.parent ? ", including its parent snapshot" : ""}.</small>
            )}
            {link && (
              <label>
                Version link
                <input
                  readOnly
                  value={link}
                  onFocus={(e) => e.target.select()}
                />
                <small>
                  Anyone with the link can open this published version.
                </small>
              </label>
            )}
            {detailErr && <p className="error">{detailErr}</p>}
          </div>
        </Dialog>
      )}
      {(mode === "fork" || mode === "edit" || mode === "create") && (
        <Editor
          key={mode + selected.id}
          mode={mode}
          agent={selected}
          mutate={mutate}
          onClose={close}
          onDone={onDone}
        />
      )}
      {mode === "propose" && (
        <ProposalForm
          agent={selected}
          mutate={mutate}
          onClose={close}
          onDone={() => {
            close();
            nav("Workspace");
            setWorkspace("Proposals");
            tell("Proposal sent");
          }}
        />
      )}
      {mode === "try" && (
        <TryAgent
          agent={selected}
          privateList={privateList}
          protocolNotes={protocolNotes}
          mutate={mutate}
          onClose={close}
        />
      )}
      {mode === "compare" && (
        <BlindTest
          agents={all}
          pair={pair}
          privateList={privateList}
          onClose={close}
          mutate={mutate}
        />
      )}
      {battle && (
        <Dialog large title="Saved blind test" onClose={() => setBattle(null)}>
          <div className="dialog-body">
            <Results battle={battle} />
          </div>
        </Dialog>
      )}
      {mode === "settings" && (
        <Dialog title="Your preferences" onClose={close}>
          <div className="dialog-body stack">
            <div className="source-line">
              <UserRound size={16} />
              {data.user || "Personal workspace"}
            </div>
            {data.guest && (
              <p className="soft">{guestWorkspaceDurable()
                ? "This browser remembers your private forks and blind tests. Clearing its site data removes your access."
                : "Browser storage is unavailable. Your private workspace is accessible until you close or reload this tab."}</p>
            )}
            <div className="spec">
              <h4>
                Demo credit balance ·{" "}
                {data.wallet?.balance.toFixed(2) ?? "100.00"}
              </h4>
              <p>
                New workspaces start with 100 practice credits. A metered run
                distributes one credit among the agent’s creators. Credits have
                no cash value.
              </p>
              {data.wallet?.recent?.length ? (
                <small>
                  Latest run · {data.wallet.recent[0].spent.toFixed(2)} spent ·{" "}
                  {data.wallet.recent[0].earned.toFixed(2)} earned
                </small>
              ) : null}
            </div>
            <label>
              Private protocol notes
              <textarea
                rows={5}
                value={protocolNotes}
                maxLength={6000}
                onChange={(e) => setProtocolNotes(e.target.value)}
                placeholder="For example, ask me for the destination receipt before marking a bridge transfer complete."
              />
            </label>
            <small>
              Individual agent runs can use these notes on this device. Shared forks and blind tests exclude them.
            </small>
            {(privateList || selected.config.category === "Film & TV" || collection.some(a => a.config.category === "Film & TV")) && (
              <label>Previously seen films
                <textarea rows={3} maxLength={6000} value={privateList}
                  onChange={(e) => setPrivateList(e.target.value)} />
              </label>
            )}
            <button
              className="btn primary"
              onClick={() => {
                try {
                  localStorage.setItem("gh0st-forkroom-notes", protocolNotes);
                  localStorage.setItem(
                    "forkroom-private-film-list",
                    privateList,
                  );
                  tell("Preferences saved");
                  close();
                } catch {
                  tell("This browser could not save preferences.");
                }
              }}
            >
              Save preferences
            </button>
          </div>
        </Dialog>
      )}
      {toast && (
        <div role="status" className="toast">
          <Check size={15} />
          {toast}
        </div>
      )}
    </>
  );
}
