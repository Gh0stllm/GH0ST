"use client";
import { useEffect, useRef, useState } from "react";
import {
  GitFork,
  Layers,
  X,
  FlaskConical,
  EyeOff,
  Check,
  LoaderCircle,
  Play,
  Coins,
  GitMerge,
} from "lucide-react";
import {
  kinds,
  protocolKinds,
  prompts,
  numberOf,
  type Agent,
  type Config,
  type Snapshot,
  type Round,
  type Battle,
} from "@/lib/agents";
import { runAgent, engineNames, type Engine } from "@/lib/runner";
export type Mutation = (payload: Record<string, unknown>) => Promise<any>;
export function Dialog({
  title,
  onClose,
  children,
  large = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  large?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    const last = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = last;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={"modal " + (large ? "large" : "")}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = ref.current!.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
      aria-label={title}
    >
      <header className="dialog-head">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close dialog" onClick={onClose}>
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Editor({
  agent,
  mode,
  mutate,
  onDone,
  onClose,
}: {
  agent: Agent;
  mode: "create" | "edit" | "fork";
  mutate: Mutation;
  onDone: (id: string) => void;
  onClose: () => void;
}) {
  const [c, setC] = useState<Config>(() => ({
    ...agent.config,
    ...(mode === "fork"
      ? { name: agent.config.name.slice(0, 54) + " fork" }
      : mode === "create"
        ? {
            name: "",
            description: "",
            instructions: "",
            knowledge: "",
            category: protocolKinds[0],
          }
        : {}),
  }));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [id] = useState(() => crypto.randomUUID());
  const set = (key: keyof Config, value: string | number) =>
    setC((prev) => ({ ...prev, [key]: value }));
  const title =
    mode === "edit"
      ? "Edit agent"
      : mode === "fork"
        ? "Fork agent"
        : "Create an agent";
  const categories =
    mode === "create" || protocolKinds.some((kind) => kind === agent.config.category)
      ? protocolKinds
      : kinds;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await mutate({
        action: mode === "edit" ? "update" : mode,
        id: mode === "edit" ? agent.id : id,
        version: agent.version,
        parentId: agent.id,
        parentVersion: agent.version,
        config: c,
      });
      onDone(r.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="dialog-body stack" onSubmit={submit}>
        {mode === "fork" && (
          <div className="source-line">
            <GitFork size={17} /> Forking <strong>{agent.config.name}</strong>{" "}
            <code>{numberOf(agent.version)}</code>
          </div>
        )}
        <label>
          Name
          <input
            required
            maxLength={60}
            value={c.name}
            placeholder="e.g. Bridge receipt reader"
            onChange={(e) => set("name", e.target.value)}
          />
        </label>
        <label>
          Short description
          <input
            required
            maxLength={220}
            value={c.description}
            placeholder="Which question can this agent answer?"
            onChange={(e) => set("description", e.target.value)}
          />
        </label>
        <label>
          Instructions
          <textarea
            required
            maxLength={4000}
            rows={4}
            value={c.instructions}
            placeholder="Explain what the receipt confirms, then name the evidence still missing."
            onChange={(e) => set("instructions", e.target.value)}
          />
        </label>
        <label>
          Shareable knowledge
          <textarea
            maxLength={4000}
            rows={2}
            value={c.knowledge}
            placeholder="Public protocol notes that other forks can use"
            onChange={(e) => set("knowledge", e.target.value)}
          />
        </label>
        <div className="form-grid">
          <label>
            Category
            <select
              value={c.category}
              onChange={(e) => set("category", e.target.value)}
            >
              {categories.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Response style
            <select
              value={c.style}
              onChange={(e) => set("style", e.target.value)}
            >
              {["Brief", "Balanced", "Detailed"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-grid">
          <label>
            Items per answer
            <select
              value={c.limit}
              onChange={(e) => set("limit", +e.target.value)}
            >
              {[1, 2, 3, 4, 5].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Share on future forks (%)
            <input
              type="number"
              required
              min="0"
              max="100"
              value={c.upstreamShare}
              onChange={(e) => set("upstreamShare", +e.target.value)}
            />
          </label>
        </div>
        {mode === "fork" && (
          <small>
            The parent receives {agent.config.upstreamShare}% of this fork’s net
            demo credits on metered runs.
          </small>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button disabled={busy} className="btn primary">
            {busy ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <GitFork size={16} />
            )}{" "}
            {mode === "edit"
              ? "Save new version"
              : mode === "fork"
                ? "Create fork"
                : "Create agent"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export function EngineSelect({
  engine,
  change,
  disabled,
}: {
  engine: Engine;
  change: (v: Engine) => void;
  disabled?: boolean;
}) {
  return (
    <div>
      <label>
        Answer engine
        <select
          value={engine}
          disabled={disabled}
          onChange={(e) => change(e.target.value as Engine)}
        >
          {engineNames.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <small>
        {engine === "Instant preview"
          ? "Matches your question to the agent’s built-in reference notes."
          : "SmolLM2 runs in your browser. The first run downloads the 105 MB model."}
      </small>
    </div>
  );
}
export function TryAgent({
  agent,
  onClose,
  privateList,
  protocolNotes = "",
  mutate,
}: {
  agent: Agent;
  onClose: () => void;
  privateList: string;
  protocolNotes?: string;
  mutate: Mutation;
}) {
  const [meter, setMeter] = useState(false),
    [receipt, setReceipt] = useState("");
  const [q, setQ] = useState(prompts[agent.config.category][0]),
    [eng, setEng] = useState<Engine>("Instant preview"),
    [out, setOut] = useState(""),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [err, setErr] = useState("");
  const alive = useRef(true);
  const usesProtocolNotes = protocolKinds.some((kind) => kind === agent.config.category);
  const localContext = usesProtocolNotes
    ? protocolNotes
    : agent.config.category === "Film & TV"
      ? privateList
      : "";
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function run() {
    setBusy(true);
    setErr("");
    setOut("");
    setReceipt("");
    setStatus("Generating an answer…");
    try {
      const a = await runAgent(
        agent.config,
        q,
        eng,
        (s) => {
          if (alive.current) setStatus(s);
        },
        localContext,
      );
      if (alive.current) {
        setOut(a);
        if (meter) {
          const r = await mutate({
            action: "meter",
            id: agent.id,
            version: agent.version,
            requestId: crypto.randomUUID(),
          });
          setReceipt(
            r.payouts
              .map(
                (p: { name: string; credits: number }) =>
                  p.name + " · " + p.credits.toFixed(2),
              )
              .join(" / "),
          );
        }
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={"Try " + agent.config.name} onClose={onClose}>
      <div className="dialog-body stack">
        <label>
          Your question
          <textarea
            maxLength={600}
            rows={3}
            value={q}
            disabled={busy}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <EngineSelect engine={eng} change={setEng} disabled={busy} />
        {usesProtocolNotes && protocolNotes.trim() && (
          <small>Your private workspace notes are included in this browser run.</small>
        )}
        <label className="check-row">
          <input
            type="checkbox"
            checked={meter}
            disabled={busy}
            onChange={(e) => setMeter(e.target.checked)}
          />
          Split 1 demo credit among the creators on this run
        </label>
        {receipt && (
          <div className="diff new">
            <small>Demo credit distribution</small>
            <p>{receipt}</p>
          </div>
        )}
        <button
          className="btn primary"
          disabled={busy || !q.trim()}
          onClick={run}
        >
          {busy ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <Play size={16} />
          )}
          Run agent
        </button>
        {busy && <small role="status">{status}</small>}
        {err && (
          <p role="alert" className="error">
            {err}
          </p>
        )}
        {out && (
          <div className="answer-box">
            <b>Answer</b>
            <div className="answer-text">{out}</div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
export function ProposalForm({
  agent,
  mutate,
  onClose,
  onDone,
}: {
  agent: Agent;
  mutate: Mutation;
  onClose: () => void;
  onDone: () => void;
}) {
  const fields = (["instructions", "knowledge", "style"] as const).filter(
    (f) => agent.config[f] !== agent.parent?.config[f],
  );
  const [field, setField] = useState<(typeof fields)[number]>(fields[0]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [id] = useState(() => crypto.randomUUID());
  return (
    <Dialog title="Propose an upstream change" onClose={onClose}>
      <div className="dialog-body stack">
        <p>
          Send one change to <b>{agent.parent?.config.name}</b> for review.
        </p>
        {fields.length ? (
          <>
            <label>
              Change to propose
              <select
                value={field}
                onChange={(e) => setField(e.target.value as typeof field)}
              >
                {fields.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            <div className="diff old">
              <small>Parent version</small>
              <p>{agent.parent?.config[field] || "Empty"}</p>
            </div>
            <div className="diff new">
              <small>Your change</small>
              <p>{agent.config[field] || "Empty"}</p>
            </div>
            <button
              className="btn primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await mutate({
                    action: "propose",
                    id: agent.id,
                    field,
                    requestId: id,
                  });
                  onDone();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <GitMerge size={16} />
              Send proposal
            </button>
          </>
        ) : (
          <p className="soft">
            Edit your fork’s instructions, knowledge, or style before sending a
            proposal.
          </p>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </Dialog>
  );
}
export function score(b: Battle) {
  const n = [0, 0, 0];
  b.rounds.forEach((r) => {
    if (r.vote === "tie") n[2]++;
    else n[(r.vote === "A") === r.leftFirst ? 0 : 1]++;
  });
  return n;
}
export function Results({ battle }: { battle: Battle }) {
  const s = score(battle);
  return (
    <div className="stack">
      <div className="result-heading">
        <FlaskConical size={24} />
        <h3>
          {s[0] === s[1]
            ? "A tied comparison"
            : battle.names[s[0] > s[1] ? 0 : 1] + " wins"}
        </h3>
      </div>
      <div className="scores">
        {battle.names.map((n, i) => (
          <div key={i}>
            <strong>{s[i]}</strong>
            <span>
              {n} · {numberOf(battle.versions[i])}
            </span>
          </div>
        ))}
        <div>
          <strong>{s[2]}</strong>
          <span>Tied</span>
        </div>
      </div>
      {battle.rounds.map((r, i) => (
        <details key={i}>
          <summary>
            {i + 1}. {r.question}
          </summary>
          <small>
            {r.vote === "tie"
              ? "Tie"
              : "You preferred " +
                battle.names[(r.vote === "A") === r.leftFirst ? 0 : 1]}
          </small>
          {r.answers.map((a, j) => (
            <div className="answer-box" key={j}>
              <b>{battle.names[(j === 0) === r.leftFirst ? 0 : 1]}</b>
              <div className="answer-text">{a}</div>
            </div>
          ))}
        </details>
      ))}
    </div>
  );
}
export function BlindTest({
  agents,
  pair,
  onClose,
  mutate,
  privateList,
}: {
  agents: Agent[];
  pair?: [Snapshot, Snapshot];
  onClose: () => void;
  mutate: Mutation;
  privateList: string;
}) {
  const candidates: Snapshot[] = Array.from(
    new Map(
      [...(pair || []), ...agents].map((a) => [a.id + "@" + a.version, a]),
    ).values(),
  );
  const key = (a: Snapshot) => a.id + "@" + a.version;
  const [ids, setIds] = useState<[string, string]>(() => [
    key(pair?.[0] || candidates[0]),
    key(pair?.[1] || candidates[1]),
  ]);
  const resolve = (i: number) => candidates.find((a) => key(a) === ids[i])!;
  const [qs, setQs] = useState(
      prompts[(pair?.[0] || candidates[0]).config.category].join("\n"),
    ),
    [engine, setEngine] = useState<Engine>("Instant preview"),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [rounds, setRounds] = useState<Round[]>([]),
    [idx, setIdx] = useState(0),
    [done, setDone] = useState<Battle | null>(null),
    [saved, setSaved] = useState(false);
  const alive = useRef(true);
  function chooseCandidate(index: number, value: string) {
    if (index === 0 && qs === prompts[resolve(0).config.category].join("\n")) {
      const selected = candidates.find((a) => key(a) === value);
      if (selected) setQs(prompts[selected.config.category].join("\n"));
    }
    setIds(index === 0 ? [value, ids[1]] : [ids[0], value]);
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function start() {
    const questions = qs
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (
      !questions.length ||
      questions.length > 5 ||
      questions.some((q) => q.length > 600) ||
      ids[0] === ids[1]
    ) {
      setError(
        "Choose two different versions and enter one to five questions, up to 600 characters each.",
      );
      return;
    }
    setBusy(true);
    setError("");
    const out: Round[] = [];
    try {
      for (let i = 0; i < questions.length; i++) {
        if (!alive.current) return;
        setStatus(
          "Preparing question " + (i + 1) + " of " + questions.length + "…",
        );
        const results: string[] = [];
        for (let j = 0; j < 2; j++) {
          if (!alive.current) return;
          const c = resolve(j).config;
          results.push(
            await runAgent(
              c,
              questions[i],
              engine,
              (s) => alive.current && setStatus(s),
              c.category === "Film & TV" ? privateList : "",
            ),
          );
        }
        const leftFirst =
          (crypto.getRandomValues(new Uint8Array(1))[0] & 1) === 0;
        out.push({
          question: questions[i],
          answers: leftFirst
            ? [results[0], results[1]]
            : [results[1], results[0]],
          leftFirst,
          vote: "tie",
        });
      }
      if (alive.current) {
        setRounds(out);
        setIdx(0);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(b: Battle) {
    setBusy(true);
    setError("");
    try {
      await mutate({ action: "test", test: b });
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function vote(v: Round["vote"]) {
    const next = rounds.map((r, i) => (i === idx ? { ...r, vote: v } : r));
    setRounds(next);
    if (idx < rounds.length - 1) {
      setIdx(idx + 1);
      return;
    }
    const b: Battle = {
      id: crypto.randomUUID(),
      names: [resolve(0).config.name, resolve(1).config.name],
      versions: [resolve(0).version, resolve(1).version],
      rounds: next,
      created: Date.now(),
      engine,
    };
    setDone(b);
    await save(b);
  }
  const row = rounds[idx];
  return (
    <Dialog
      title={done ? "Comparison results" : "Blind test lab"}
      large
      onClose={onClose}
    >
      <div className="dialog-body stack">
        {done ? (
          <>
            <Results battle={done} />
            <div className="actions end">
              {saved ? (
                <small>
                  <Check size={14} /> Saved to Blind tests
                </small>
              ) : (
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => save(done)}
                >
                  Save result
                </button>
              )}
              <button onClick={onClose} className="btn primary">
                Done
              </button>
            </div>
          </>
        ) : row ? (
          <>
            <div className="meta">
              <EyeOff size={15} /> Identities hidden · Question {idx + 1} of{" "}
              {rounds.length}
            </div>
            <h3>{row.question}</h3>
            <div className="duo">
              {row.answers.map((a, j) => (
                <section key={j} className="answer-box">
                  <b>Answer {j === 0 ? "A" : "B"}</b>
                  <div className="answer-text">{a}</div>
                  <button
                    className="btn"
                    onClick={() => vote(j === 0 ? "A" : "B")}
                  >
                    Prefer {j === 0 ? "A" : "B"}
                  </button>
                </section>
              ))}
            </div>
            <button className="btn center" onClick={() => vote("tie")}>
              It’s a tie
            </button>
          </>
        ) : (
          <>
            <p className="soft">
              Give both versions the same case. Vote on their answers, then
              reveal which version wrote each one. Test results save to your workspace.
            </p>
            <div className="form-grid">
              {[0, 1].map((i) => (
                <label key={i}>
                  Agent {i + 1}
                  <select
                    value={ids[i]}
                    disabled={busy}
                    onChange={(e) => chooseCandidate(i, e.target.value)}
                  >
                    {candidates.map((a) => (
                      <option key={key(a)} value={key(a)}>
                        {a.config.name} · {numberOf(a.version)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <label>
              Questions <span className="hint">One per line, up to five</span>
              <textarea
                rows={5}
                maxLength={3004}
                value={qs}
                disabled={busy}
                onChange={(e) => setQs(e.target.value)}
              />
            </label>
            <EngineSelect engine={engine} change={setEngine} disabled={busy} />
            <button className="btn primary" disabled={busy} onClick={start}>
              {busy ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <FlaskConical size={16} />
              )}
              Start blind test
            </button>
            {busy && <small role="status">{status}</small>}
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
