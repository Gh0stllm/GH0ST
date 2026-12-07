import { protocolKinds, type Config, type Kind, type ProtocolKind } from "./agents";
import { studioBase } from "./studio-base";
type Entry = [string, string, string, number?];
const shelves: Record<Exclude<Kind,ProtocolKind>, Entry[]> = {
  "Film & TV": [
    [
      "Coherence",
      "science fiction timecrimes dark mystery puzzle parallel reality cerebral hidden indie",
      "A dinner party gets stranger after a comet passes overhead. Its small setting turns every disagreement into a clue.",
      89,
    ],
    [
      "Primer",
      "science fiction timecrimes dark time travel puzzle technical hidden indie",
      "Two engineers build something in a garage that neither fully understands. Follow the decisions as closely as the science.",
      77,
    ],
    [
      "The Guilty (2018)",
      "Danish crime thriller mystery police tense suspense twist",
      "A dispatcher pieces together an emergency from one side of a phone line. The sound does much of the storytelling.",
      85,
    ],
    [
      "Kumbalangi Nights",
      "Malayalam family quiet character drama friendship",
      "Four brothers share a home in a fishing village. The story finds tenderness in small changes between them.",
      135,
    ],
    [
      "Nayattu",
      "Malayalam crime thriller investigation drishyam tense police",
      "Three Kerala police officers face mounting pressure during an election. The shifting balance of power keeps the story taut.",
      124,
    ],
    [
      "Ela Veezha Poonchira",
      "Malayalam thriller dark mystery short crime drishyam",
      "Two constables at a remote hilltop station face a grim discovery. Fog and isolation shape the mood.",
      104,
    ],
    [
      "Aattam",
      "Malayalam drama mystery drishyam ensemble quiet character",
      "A theatre troupe must decide how to respond to an allegation. Listen to how each retelling changes the conversation.",
      139,
    ],
    [
      "Moon",
      "space science fiction quiet character drama identity interstellar",
      "A worker nears the end of a lonely lunar assignment. The worn machinery makes its distant future feel lived in.",
      97,
    ],
    [
      "The Vast of Night",
      "science fiction alien mystery retro hidden quiet",
      "A switchboard operator and a radio host trace a strange signal across a small town. Voices and silence carry the suspense.",
      91,
    ],
    [
      "Run Lola Run",
      "time tenet thriller action puzzle fast",
      "A runner races across Berlin with twenty minutes to help her boyfriend. The editing turns small decisions into jolts of suspense.",
      81,
    ],
    [
      "The Lunchbox",
      "romance quiet character drama India food",
      "A mistaken lunch delivery begins a correspondence between two strangers. Each note changes the rhythm of their days.",
      104,
    ],
    [
      "Game Night",
      "comedy funny group fast mystery thriller",
      "A group of friends try to work out which parts of a game are staged. Its straight-faced cast makes the escalating confusion fun.",
      100,
    ],
    [
      "Hunt for the Wilderpeople",
      "adventure funny group comedy family warm",
      "A foster child and his reluctant guardian head into the New Zealand bush. Their bickering gives the adventure its heart.",
      101,
    ],
    [
      "Tampopo",
      "Japanese comedy funny group food cooking",
      "A noodle-shop owner gathers an unlikely crew to perfect her ramen. Side stories keep interrupting in unexpected ways.",
      114,
    ],
    [
      "After Yang",
      "science fiction quiet character drama memory family",
      "A family tries to repair its android companion. The investigation unfolds through fragments of ordinary life.",
      96,
    ],
    [
      "The Kid Detective",
      "mystery thriller crime detective hidden comedy",
      "A former child sleuth takes a serious case in the town that still remembers his childhood fame.",
      100,
    ],
    [
      "Beyond the Infinite Two Minutes",
      "Japanese time travel timecrimes short clever puzzle comedy hidden",
      "A café owner sees an image of himself two minutes in the future. The cast works the idea through a remarkably small space.",
      70,
    ],
    [
      "The Iron Giant",
      "animation family friendship warm group",
      "A boy befriends a giant machine near his Maine town. Their friendship turns on the choices the giant learns to make.",
      86,
    ],
  ],
  Writing: [
    [
      "Start with a small contradiction",
      "opening mystery scene vivid hook detail",
      "Give your main character an ordinary task. Introduce one detail that contradicts what they expected, then make them decide whether to mention it.",
    ],
    [
      "Cut the polite part",
      "dialogue natural character revision conversation",
      "Write a conversation in six lines. Remove the greetings and one direct answer. Let a physical action reveal what the speaker has withheld.",
    ],
    [
      "Make the clock visible",
      "suspense tension short scene mystery",
      "Choose one deadline the reader understands and one small obstacle. Write the scene twice, once before the character knows the time and once after.",
    ],
    [
      "Give a stranger a habit",
      "character prompt scene story",
      "Choose a person waiting somewhere. Give them a repeated gesture, then interrupt it. Write what they do next without explaining their feelings.",
    ],
    [
      "Revise by ear",
      "editing revise revision prose voice practical concise",
      "Read one paragraph aloud. Mark where you take a breath, then shorten the sentence that makes you rush.",
    ],
    [
      "Move the reveal",
      "plot mystery ending short story structure",
      "Take a fact you intended to reveal in your last paragraph. Put it in the first. List three new questions that opening creates.",
    ],
  ],
  Travel: [
    [
      "One neighbourhood on foot",
      "walking relaxed afternoon low-budget city discovery",
      "Choose a walkable district with a market and a public square. Begin at the market, follow one side street, and finish with an unhurried café stop.",
    ],
    [
      "An indoor afternoon",
      "rain rainy museum art gallery quiet",
      "Pick one museum or gallery and a nearby indoor café. Give yourself a single collection to explore, then check opening times before leaving.",
    ],
    [
      "A market-to-table walk",
      "food eat local market cuisine",
      "Start at a produce market and ask a vendor which ingredient is in season. Find a nearby lunch spot serving it and leave time for a second stop.",
    ],
    [
      "The slow morning",
      "relaxed quiet family rest local",
      "Choose one breakfast stop close to your lodging, then one nearby sight. Keep the rest of the morning open for a detour.",
    ],
    [
      "A small-budget day",
      "budget free walk low-budget outdoor",
      "Build the day around a park, a self-guided architecture walk and a simple lunch. Confirm transport fares before choosing the route.",
    ],
    [
      "An art walk",
      "art design galleries artists culture",
      "Visit one gallery, sketch or photograph a detail you like, and walk to a second space with a different medium. Allow time between visits.",
    ],
  ],
  Music: [
    [
      "Kind of Blue · Miles Davis",
      "jazz beginner night quiet classic record",
      "Listen for the spaces between trumpet phrases and the different ways the band answers.",
    ],
    [
      "Discovery · Daft Punk",
      "upbeat dance electronic drive group",
      "A bright, hook-heavy record for an energetic listen. Follow how the drum patterns change underneath the repeated phrases.",
    ],
    [
      "Music for Airports · Brian Eno",
      "ambient quiet focus late-night",
      "Slowly shifting loops give the record a sense of space. Start at a low volume and listen for the notes that seem to reappear.",
    ],
    [
      "Blue Train · John Coltrane",
      "jazz drive energetic brass",
      "A bold horn section gives way to individual voices. Listen for the contrast between the first ensemble passage and the solos.",
    ],
    [
      "In Rainbows · Radiohead",
      "alternative late-night drive electric",
      "Warm bass and interlocking rhythms give the record a restless pulse suited to evening listening.",
    ],
  ],
  Cooking: [
    [
      "Ginger egg rice",
      "rice eggs fast lunch fried quick",
      "Scramble eggs until set and set them aside. Stir-fry ginger and vegetables, add cooked rice, then fold the eggs back in.",
    ],
    [
      "Chickpea skillet",
      "chickpeas vegetarian quick lunch tomato",
      "Soften onion in oil, stir in cumin and tomatoes, then add cooked chickpeas. Simmer until the sauce clings and finish with lemon.",
    ],
    [
      "Mushroom toast",
      "mushrooms breakfast vegetarian fast simple",
      "Brown sliced mushrooms in a wide pan. Add garlic near the end, spoon onto toasted bread and finish with cracked pepper.",
    ],
    [
      "Lentil soup",
      "lentils vegetarian lunch simple",
      "Soften diced onion and carrot, add rinsed red lentils and stock, and simmer until tender. Finish with lemon and herbs.",
    ],
    [
      "Yogurt oats",
      "breakfast fast simple fruit",
      "Combine rolled oats, yogurt and milk. Refrigerate until softened and top with fruit just before serving.",
    ],
    [
      "Coconut vegetable rice",
      "rice vegetarian dinner Indian coconut",
      "Toast mustard seeds and curry leaves in oil. Add cooked vegetables, cooled cooked rice and coconut, then heat through thoroughly.",
    ],
  ],
  Books: [
    [
      "The Memory Police · Yōko Ogawa",
      "memory science fiction quiet loss speculative",
      "On an island where things disappear, a novelist tries to preserve the meaning of what has been lost.",
    ],
    [
      "Piranesi · Susanna Clarke",
      "mystery short speculative memory strange",
      "A man catalogues a vast house of statues and tides. His careful observations invite you to question what he takes for granted.",
    ],
    [
      "A Psalm for the Wild-Built · Becky Chambers",
      "short science fiction friendship quiet",
      "A travelling tea monk meets a robot on a forest path. The journey makes room for questions about work and purpose.",
    ],
    [
      "The Remains of the Day · Kazuo Ishiguro",
      "memory quiet character literary grief",
      "An English butler looks back on a lifetime of service. His precise voice leaves you to notice what he cannot quite say.",
    ],
    [
      "The Westing Game · Ellen Raskin",
      "short mystery puzzle detective ensemble",
      "An eccentric will brings a group of strangers into a puzzle. Clues and competing motives keep the cast in motion.",
    ],
    [
      "Convenience Store Woman · Sayaka Murata",
      "short quiet character literary",
      "A Tokyo shop worker has built a life around the store’s routines. Other people’s expectations begin to press in.",
    ],
  ],
};
const tokens = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .match(/[a-z0-9-]+/g) || [];
type CaseNote = [matches: string, observation: string, check: string];
const cases: Record<ProtocolKind, CaseNote[]> = {
  Watcher: [
    ["bundle bundled bundling buys bought block clustering wallets", "Buys in the same block share a timestamp. That observation alone cannot establish that the buyers belonged to a private bundle.", "Compare the senders, funding links and transaction order. Label any link you find with its receipt."],
    ["mint owner untested unchecked permission", "A passed owner check answers one question about control. The minting behavior remains unknown.", "Record the mint check as untested and identify which evidence would establish who can change the supply."],
    ["concentration holds holder half supply", "A large holder could be an exchange, pool, contract or individual wallet. Its share describes a balance at the sampled block.", "Verify the address role and the balance at that block before assigning the concentration to a person."],
    ["fingerprint scans changed code second", "Different code fingerprints deserve a comparison at the same address and network.", "Capture both block numbers and code hashes. If a proxy is involved, compare the implementation address at both blocks."],
    ["coverage score concern index scores", "The index summarizes observed concern. Equal values can cover different amounts of evidence.", "Read the coverage for each scan and list its untested checks alongside the score."],
  ],
  Bridge: [
    ["deposited deposit reached credit destination receipt proves", "A finalized Robinhood deposit confirms the source leg. Delivery is established by the matching credit on GL3.", "Match the recipient and amount across the two chain receipts, including the destination credit event."],
    ["mismatch differs recipient alias sign", "A direct deposit can have an expected GL3 recipient different from the address you intended.", "Pause before signing and compare the exact expected GL3 recipient with the address where you can receive the tokens."],
    ["withdraw withdraws withdrawal claim paid recorded", "A recorded GL3 withdrawal identifies its recipient. Payment on Robinhood is a later step.", "Check the finalized Robinhood claim and its transfer event against the recipient and amount in the GL3 withdrawal."],
    ["time times deposits delay delays timing minutes safety", "Deposit timing depends on Robinhood safety checks and when GL3 processes the deposit.", "Compare the source inclusion time and destination credit time for each deposit."],
    ["lost unknown confirmation retry again duplicate", "Closing a wallet prompt can leave a transaction's outcome unclear.", "Check the sending wallet's activity on the sending chain and recover the original transaction hash before submitting again."],
  ],
  Bounties: [
    ["approved approval paid hash finalized payout status", "Sponsor approval records a decision. A transaction hash gives you a release to follow.", "Check the successful finalized Robinhood receipt, payout wallet and amount before recording the bounty as paid."],
    ["funded funding escrow listed lists advertised", "A published reward amount describes the offer. The funding receipt establishes what entered escrow.", "Match the bounty identifier, GH0ST amount and escrow contract to the finalized funding transaction."],
    ["payout wallet receive address recipient", "For an escrowed bounty, the contributor sets the payout wallet when submitting evidence.", "Compare that recorded wallet to the recipient shown for the pending release."],
    ["reverted failed release revert", "A reverted transaction did not transfer the reward. The bounty should remain unpaid.", "Check the receipt status before another attempt and keep the failed transaction attached to the support record."],
    ["attach submission ready work evidence deliverable", "A reviewer needs enough material to compare the work against the posted acceptance criteria.", "Attach the exact deliverable or version and write one sentence for each requirement showing where it was met."],
  ],
  Memory: [
    ["exported copy copies yesterday revoke revoked downloaded", "Revocation stops future vault reads. A reader may still have an independent copy of previously exported entries.", "Check the current reader list. If sensitive material was exported, contact the holder of that copy separately."],
    ["teammate grant share one entry principal", "Vault reader access applies to the vault's entries. A single-entry handoff calls for a carefully selected excerpt.", "For vault access, verify the teammate's ICP principal before granting it. For one item, send only the intended content."],
    ["removed lost access check identity denied", "A change on the owner's reader list records the permission update. Testing from the affected reader checks the result.", "Use the removed principal to try a fresh read. A previously open tab or saved file may still display older content."],
    ["import importing backup json", "An imported backup brings a separate copy of saved material into a vault.", "Inspect the entries, confirm the intended vault and keep a backup of its current contents before importing."],
    ["example sample private notes synthetic show", "You can demonstrate the structure of an entry with invented text.", "Use a fictional title and body. Leave out real notes, account identifiers and credentials."],
  ],
  Synapse: [
    ["free preview returned earn paid charged", "A read-only preview computes an output. It creates no transaction or beneficiary credit.", "To document payment, match the paid inference's finalized receipt and beneficiary credit to the chosen graph."],
    ["backbone shared contributes embedding embeddings", "The shared backbone supplies positional embeddings and the language-model head. Expert contracts process intermediate activations.", "Identify the actual backbone and expert addresses referenced by the graph."],
    ["graphs experts two different compare", "Changing the expert graph can change the predicted token even when the input stays the same.", "Hold the input token IDs, backbone and block fixed. Record each graph address and compare their output IDs."],
    ["withdrawal withdrawn credited withdraw beneficiary", "A recorded credit is an amount owed to the beneficiary. Withdrawal moves accrued tokens to the recipient.", "Trace the paid inference and withdrawal separately. Match the recipient, token amount and successful transfer."],
    ["replay reproduce inputs next-token result", "A replay needs the same tokenized context and model graph that produced the original result.", "Save the graph address, input IDs, chain, block and returned token ID so a second reader can repeat the call."],
  ],
  Forge: [
    ["baseline majority accuracy 90 scored classifier", "When the classifier and majority baseline both score 90% on the same sample, their aggregate accuracy is tied.", "Compare per-class results on the same held-out rows. Check where the trained classifier recovers minority examples."],
    ["rows csv training uploaded data private", "Forge trains from the numeric CSV in the browser. Model export and dataset export are separate actions.", "Decide whether to share a model or the underlying rows before exporting either file."],
    ["verify weights match measured accuracy export", "Matching weights identify the computation. Measuring its accuracy also requires labeled evaluation examples.", "Replay the quantized model against the original held-out rows and compare the resulting confusion matrix."],
    ["costs cost fees preview prediction recorded", "A public read-only prediction has no module fee. Recording a prediction is a transaction and may include the creator's GH0ST fee.", "Read the configured prediction fee and the wallet's separate network gas estimate before choosing to record it."],
    ["update changing replace immutable deployed already", "Each deployed Forge model has immutable weights. Training a revision produces a separate model to deploy.", "Keep both contract addresses and their exported model hashes so readers can identify the version they used."],
  ],
};
function isProtocol(category: Kind): category is ProtocolKind {
  return protocolKinds.some(kind => kind === category);
}
function protocolAnswer(c: Config, q: string, privateNotes: string, category: ProtocolKind) {
  const question = new Set(tokens(q));
  const preferences = new Set(tokens([c.instructions, c.knowledge, privateNotes].join(" ")));
  const ranked = cases[category].map(note => {
    const words = tokens(note[0]);
    const matches = words.filter(word => question.has(word)).length;
    const preference = words.filter(word => preferences.has(word)).length;
    return { note, matches, preference };
  }).filter(item => item.matches > 0)
    .sort((a, b) => b.matches - a.matches || b.preference - a.preference);
  if (!ranked.length) {
    return "The " + category + " preview has no case for that question. Choose a suggested question or use On-device AI for an open-ended answer.";
  }
  const checkFirst = /lead with the next check|check first/i.test(c.instructions);
  const best = ranked[0];
  return ranked.filter(item => item.matches === best.matches)
    .slice(0, c.limit)
    .map(({note: [, observation, check]}) => {
      if (c.style === "Brief") return checkFirst ? check : observation;
      const parts = checkFirst ? [check, observation] : [observation, check];
      return parts.join(c.style === "Detailed" ? "\n\n" : " ");
    }).join("\n\n");
}
function minutes(s: string) {
  const m = s.match(
    /(?:under|less than|shorter than|max(?:imum)?|within|below|no more than)\s+(\d+|two|one|three)\s*(hours?|hrs?|h\b|minutes?|mins?|m\b)/i,
  );
  if (!m) return Infinity;
  const n =
    ({ one: 1, two: 2, three: 3 } as Record<string, number>)[
      m[1].toLowerCase()
    ] || Number(m[1]);
  return (
    n * (/^h/i.test(m[2]) ? 60 : 1) -
    (/^(under|less|shorter|below)/i.test(m[0]) ? 1 : 0)
  );
}
export function instant(c: Config, q: string, privateList = ""): string {
  if (isProtocol(c.category)) return protocolAnswer(c, q, privateList, c.category);
  const text = c.instructions + " " + q,
    question = new Set(tokens(q)),
    instructions = new Set(tokens(c.instructions)),
    refs = new Set(tokens(c.knowledge));
  const limit = Math.min(minutes(q), minutes(c.instructions)),
    malayalam =
      /malayalam/i.test(q) ||
      (/malayalam/i.test(c.instructions) &&
        !/when requested/i.test(c.instructions));
  const pool = shelves[c.category].filter(
    ([n, t, , m]) =>
      (!m || m <= limit) &&
      (!malayalam || c.category !== "Film & TV" || t.includes("Malayalam")) &&
      !privateList
        .split(/[,\n]/)
        .some(
          (x) => x.trim() && n.toLowerCase().includes(x.trim().toLowerCase()),
        ),
  );
  const score = (x: Entry) =>
    tokens(x[0] + " " + x[1]).reduce(
      (a, t) =>
        a +
        (question.has(t) ? 4 : 0) +
        (instructions.has(t) ? 1.4 : 0) +
        (refs.has(t) ? 0.35 : 0),
      0,
    );
  const list = [...pool].sort((a, b) => score(b) - score(a));
  const count = text
    .match(
      /(?:give|pick|choose|suggest|recommend)\s+(one|two|three|four|five|[1-5])\b/gi,
    )
    ?.at(-1)
    ?.split(/\s+/)
    .at(-1)
    ?.toLowerCase();
  const quantity = count
    ? Number(count) ||
      (
        { one: 1, two: 2, three: 3, four: 4, five: 5 } as Record<string, number>
      )[count]
    : c.limit;
  const short = c.style === "Brief" || /titles? only|names? only/i.test(text);
  return (
    list
      .slice(0, quantity)
      .map(
        ([name, t, desc, m], i) =>
          i +
          1 +
          ". " +
          name +
          (m ? " · " + m + " min" : "") +
          (short ? "" : "\n" + desc) +
          (c.style === "Detailed"
            ? "\nLook for " +
              t.toLowerCase().split(" ").slice(0, 3).join(", ") +
              "."
            : ""),
      )
      .join("\n\n") ||
    "The preview collection has no match for those constraints. Try a broader request or choose On-device AI."
  );
}
export const engineNames = ["Instant preview", "On-device AI"] as const;
export type Engine = (typeof engineNames)[number];
type Message = { role: "system" | "user"; content: string };
type CpuModel = {
  loadModel: (files: Blob[], opts: unknown) => Promise<void>;
  createChatCompletion: (messages: Message[], opts: unknown) => Promise<string>;
};
type Runtime = { Wllama: new (paths: Record<string, string>) => CpuModel };
let model: Promise<CpuModel> | null = null;
let queue: Promise<unknown> = Promise.resolve();
async function getModel(progress: (s: string) => void) {
  if (!model) {
    model = (async () => {
      const win = window as Window & { ForkroomCPU?: Runtime };
      if (!win.ForkroomCPU) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement("script");
          s.src = studioBase + "runtime/inference.js";
          s.onload = () => resolve();
          s.onerror = () => {
            s.remove();
            reject(
              Error("The local model runtime could not load. Please retry."),
            );
          };
          document.head.appendChild(s);
        });
      }
      const runtime = win.ForkroomCPU;
      if (!runtime) throw Error("The local model runtime is unavailable.");
      const llm = new runtime.Wllama({
        "single-thread/wllama.wasm": new URL(studioBase + "runtime/wllama.wasm", location.origin).href,
      });
      progress("Preparing the 105 MB on-device model…");
      const response = await fetch(
        "https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf",
      );
      if (!response.ok)
        throw Error("Model download returned HTTP " + response.status + ".");
      const blob = await response.blob();
      progress("Starting the on-device model…");
      await llm.loadModel([blob], { n_ctx: 2048, n_threads: 1 });
      return llm;
    })().catch((err: unknown) => {
      model = null;
      throw Error(
        "Couldn’t load the on-device model. Check your connection and browser storage, or choose Instant preview. " +
          (err instanceof Error ? err.message : ""),
      );
    });
  }
  return model;
}
export async function runAgent(
  c: Config,
  q: string,
  engine: Engine,
  progress: (s: string) => void,
  privateList = "",
) {
  if (engine === "Instant preview") return instant(c, q, privateList);
  const lm = await getModel(progress);
  progress("Generating an answer…");
  const system = [
    c.instructions,
    "Response style: " +
      c.style +
      ". Provide up to " +
      c.limit +
      " choices when applicable.",
    c.knowledge ? "Reference notes: " + c.knowledge : "",
    privateList ? (isProtocol(c.category) ? "Private context for this reply: " : "Exclude these previously seen items: ") + privateList : "",
  ]
    .filter(Boolean)
    .join("\n");
  const task = queue
    .catch(() => {})
    .then(() =>
      lm.createChatCompletion(
        [
          { role: "system", content: system.slice(0, 3000) },
          { role: "user", content: q },
        ],
        {
          nPredict: 180,
          sampling: { temp: 0.35, top_k: 30, top_p: 0.9 },
          useCache: false,
        },
      ),
    );
  queue = task;
  const content = (await task)?.trim();
  if (!content) throw Error("The model returned an empty answer. Try again.");
  return content;
}
