export const protocolKinds = [
  "Watcher", "Bridge", "Bounties", "Memory", "Synapse", "Forge",
] as const;
export type ProtocolKind = (typeof protocolKinds)[number];
export const kinds = [
  ...protocolKinds,
  "Film & TV",
  "Writing",
  "Travel",
  "Music",
  "Cooking",
  "Books",
] as const;
export type Kind = (typeof kinds)[number];
export type Config = {
  name: string;
  description: string;
  instructions: string;
  knowledge: string;
  category: Kind;
  style: "Brief" | "Balanced" | "Detailed";
  limit: number;
  upstreamShare: number;
};
export type Snapshot = {
  id: string;
  version: number;
  author: string;
  config: Config;
};
export type Agent = Snapshot & {
  parent: Snapshot | null;
  mine: boolean;
  released: number;
  forks: number;
  updated: number;
};
export type Proposal = {
  id: string;
  target: string;
  source: string;
  targetName: string;
  sourceName: string;
  field: "instructions" | "knowledge" | "style";
  before: string;
  after: string;
  status: string;
  incoming: boolean;
  created: number;
};
export type Round = {
  question: string;
  answers: [string, string];
  leftFirst: boolean;
  vote: "A" | "B" | "tie";
};
export type Battle = {
  id: string;
  names: [string, string];
  versions: [number, number];
  rounds: Round[];
  created: number;
  engine: string;
};
type Source = [string, string, Kind, string, string, string];
const protocolSources: Source[] = [
  [
    "watcher", "GH0ST Watcher", "Watcher",
    "Read the evidence behind a token scan on Robinhood Chain.",
    "Explain what the supplied scan observed, then give the next check. Call out gaps in source, coverage and wallet history.",
    "A higher Watcher concern index indicates more concern. Same-block trades can be observed publicly. Private bundle membership needs separate evidence.",
  ],
  [
    "bridge", "Bridge Desk", "Bridge",
    "Trace a GH0ST deposit or withdrawal between Robinhood Chain and GL3.",
    "Name the sending chain, receiving chain and expected recipient. Report the last step supported by the receipts in the question.",
    "Deposits need a GL3 credit at the expected address. A withdrawal claim on Robinhood pays the recipient recorded in the withdrawal.",
  ],
  [
    "bounties", "Bounty Clerk", "Bounties",
    "Read a bounty submission from proof of work through the reward receipt.",
    "Tell the contributor which step has happened and exactly what would establish the next one.",
    "A sponsor can approve a submission and release an escrowed GH0ST reward. The board verifies the finalized Robinhood transaction before recording the payout.",
  ],
  [
    "memory", "Memory Keeper", "Memory",
    "Work out who can read a vault entry and what happens to exported copies.",
    "Explain which vault permission to change, who it affects and how to check the result. Use neutral examples in place of private entries.",
    "GH0ST Memory gives readers explicit access that can be revoked. A JSON export is a separate copy of the data.",
  ],
  [
    "synapse", "Synapse Guide", "Synapse",
    "Follow one token prediction through the shared backbone and expert contracts.",
    "Distinguish a read-only preview from a paid inference. Use the supplied input, expert and graph when explaining a result.",
    "GH0ST Synapse composes a small Solidity model on Robinhood Chain. A paid execution credits module beneficiaries, who can withdraw accrued credits.",
  ],
  [
    "forge", "Forge Bench", "Forge",
    "Compare a trained classifier with its baseline before deploying it.",
    "Read the held-out results before judging a model. Ask which dataset and quantized weights produced the measurement.",
    "GH0ST Forge trains small numeric classifiers in the browser. Deployment pins immutable weights on Robinhood Chain. A read-only prediction and a paid recorded prediction are distinct.",
  ],
];
const legacySources: Source[] = [
  [
    "projectionist",
    "The Projectionist",
    "Film & TV",
    "Find your next film through mood, pacing, and the stories you love.",
    "Recommend films by mood and theme. Give each choice a spoiler-free hook and a reason to watch.",
    "Favour thoughtful science fiction, mysteries, world cinema and a mix of familiar and overlooked films.",
  ],
  [
    "margin-note",
    "Margin Note",
    "Writing",
    "Turn a loose idea into a story with a sharper opening and a voice of its own.",
    "Offer practical writing exercises. Start with a vivid detail and finish with a concrete next step.",
    "Use scene, contrast, structure and character to help a writer get unstuck.",
  ],
  [
    "field-guide",
    "Field Guide",
    "Travel",
    "Build an unhurried itinerary around the things worth stopping for.",
    "Suggest walks and itinerary ideas with realistic pacing. Keep time for rest and local discovery.",
    "Give each day one anchor activity. Treat opening times and transport details as things to check locally.",
  ],
  [
    "side-b",
    "Side B",
    "Music",
    "Find another record for the mood you’re already in.",
    "Suggest albums by atmosphere, genre and listening context. Give concrete musical details.",
    "Mix familiar records with discoveries from different decades.",
  ],
  [
    "kitchen-counter",
    "Kitchen Counter",
    "Cooking",
    "Make a small set of ingredients feel like an actual dinner plan.",
    "Suggest practical meal ideas using the ingredients the cook mentions. Prefer simple techniques.",
    "Be clear about substitutions, preparation and texture.",
  ],
  [
    "bookmarks",
    "Bookmarks",
    "Books",
    "Meet your next book through voice, setting, and the feeling it leaves.",
    "Recommend books by theme and tone. Keep plot descriptions spoiler-free.",
    "Include a mix of literary fiction, mysteries and speculative fiction.",
  ],
];
function makeAgents(sources: Source[], author: string): Agent[] {
  return sources.map(([id, name, category, description, instructions, knowledge]) => ({
    id,
    version: 1,
    author,
    config: {
      name,
      description,
      instructions,
      knowledge,
      category,
      style: "Balanced",
      limit: 3,
      upstreamShare: 20,
    },
    parent: null,
    mine: false,
    released: 1,
    forks: 0,
    updated: 0,
  }));
}
export const seeds = makeAgents(protocolSources, "GH0ST");
const legacySeeds = makeAgents(legacySources, "Forkroom");
export function snapshot(a: Agent): Snapshot {
  return {
    id: a.id,
    author: a.author,
    version: a.version,
    config: { ...a.config },
  };
}
export function numberOf(v: number) {
  return "v1." + String(Math.max(0, v - 1));
}
export const prompts: Record<Kind, string[]> = {
  Watcher: [
    "Four wallets bought in the same block. Does that prove a bundle?",
    "The owner check passed but the mint check was untested. What can we say?",
    "One address holds half the supply. What should we check first?",
    "A second scan shows a different code fingerprint. How should I compare them?",
    "Two tokens have the same concern index but different coverage. How do I read that?",
  ],
  Bridge: [
    "My deposit has a Robinhood receipt. What proves the GH0ST reached GL3?",
    "The expected deposit recipient differs from my wallet. Should I sign?",
    "My withdrawal is recorded on GL3. What shows the claim paid on Robinhood?",
    "Why can two deposits have different credit times?",
    "I lost the wallet confirmation for a deposit. What can I check before trying again?",
  ],
  Bounties: [
    "The sponsor approved my proof and sent a hash. Has my bounty been paid?",
    "A bounty lists a reward. What shows the escrow is funded?",
    "Which payout wallet will receive my reward?",
    "The release transaction reverted. What should the bounty board show?",
    "My submission is ready. What proof should I attach for the sponsor?",
  ],
  Memory: [
    "I revoked a reader yesterday. Can they still open an exported copy?",
    "How should I give a teammate access to one vault entry?",
    "How can I check that a removed reader lost vault access?",
    "What should I check before importing a JSON backup?",
    "Can I show a sample vault entry without sharing private notes?",
  ],
  Synapse: [
    "A free preview returned a token. Did the expert earn GH0ST?",
    "What does the shared backbone contribute to a prediction?",
    "Two expert graphs return different tokens. How should I compare them?",
    "How do I tell a beneficiary credit from a withdrawal?",
    "What inputs do I need to replay a next-token result?",
  ],
  Forge: [
    "My classifier scored 90%. What if the majority baseline is also 90%?",
    "Where do the rows of my training CSV go?",
    "The weights match my export. Does that verify its accuracy?",
    "Which costs apply to a preview prediction and a recorded prediction?",
    "Can I update the weights inside an already deployed model?",
  ],
  "Film & TV": [
    "Find a clever mystery for tonight.",
    "Pick a science-fiction film under two hours.",
    "Recommend a Malayalam thriller.",
    "Give me a quiet character drama.",
    "Choose a funny film for a group.",
  ],
  Writing: [
    "Help me open a mystery story.",
    "How can I make dialogue feel natural?",
    "Give me a revision exercise.",
    "Suggest a character prompt.",
    "Help me build suspense.",
  ],
  Travel: [
    "Plan a relaxed walking afternoon.",
    "Suggest a rainy-day itinerary.",
    "Help me plan a food walk.",
    "Design a low-budget day.",
    "Plan an art-focused visit.",
  ],
  Music: [
    "Find a late-night record.",
    "Pick an album for a long drive.",
    "Suggest jazz for a beginner.",
    "Find something ambient for focus.",
    "Pick an upbeat album.",
  ],
  Cooking: [
    "What can I make with rice and eggs?",
    "Suggest a fast vegetarian dinner.",
    "Give me a chickpea lunch.",
    "Suggest something with mushrooms.",
    "Plan a simple breakfast.",
  ],
  Books: [
    "Find a book about memory.",
    "Suggest a short mystery.",
    "Find a science-fiction novel.",
    "Give me a quiet character study.",
    "Choose a book about friendship.",
  ],
};
export function sanitize(raw: unknown): Config {
  if (!raw || typeof raw !== "object")
    throw Error("Agent configuration is missing.");
  const c = raw as Record<string, unknown>;
  function str(k: string, max: number, required = true) {
    if (typeof c[k] !== "string") throw Error("Invalid " + k + ".");
    const s = (c[k] as string).trim();
    if ((required && !s) || s.length > max)
      throw Error(
        "Check the " + k + " field (maximum " + max + " characters).",
      );
    return s;
  }
  if (
    !kinds.includes(c.category as Kind) ||
    !["Brief", "Balanced", "Detailed"].includes(String(c.style))
  )
    throw Error("Choose a valid category and response style.");
  if (
    !Number.isInteger(c.limit) ||
    Number(c.limit) < 1 ||
    Number(c.limit) > 5 ||
    !Number.isInteger(c.upstreamShare) ||
    Number(c.upstreamShare) < 0 ||
    Number(c.upstreamShare) > 100
  )
    throw Error("Invalid response length or creator split.");
  return {
    name: str("name", 60),
    description: str("description", 220),
    instructions: str("instructions", 4000),
    knowledge: str("knowledge", 4000, false),
    category: c.category as Kind,
    style: c.style as Config["style"],
    limit: Number(c.limit),
    upstreamShare: Number(c.upstreamShare),
  };
}
const cinema = legacySeeds[0];
legacySeeds.push({
  ...cinema,
  id: "midnight-cut",
  parent: snapshot(cinema),
  config: {
    ...cinema.config,
    name: "Midnight Cut",
    description:
      "Short, twisty films for the late shift. A fork of The Projectionist.",
    instructions:
      "Pick two films under two hours. Favour hidden mysteries, time puzzles, and Malayalam thrillers when requested. Keep each hook spoiler-free.",
    style: "Brief",
    limit: 2,
  },
});
const watcher = seeds[0];
seeds.push({
  ...watcher,
  id: "watcher-field-notes",
  parent: snapshot(watcher),
  config: {
    ...watcher.config,
    name: "Watcher Field Notes",
    description: "A compact Watcher fork that starts with the next check.",
    instructions: "Lead with the next check. Give one observation in plain English and be precise about missing evidence.",
    style: "Brief",
    limit: 1,
  },
});
export const allSeeds: Agent[] = [...seeds, ...legacySeeds];
for (const agent of allSeeds) {
  agent.forks = allSeeds.filter(child => child.parent?.id === agent.id).length;
}
