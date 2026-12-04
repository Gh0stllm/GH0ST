// Public product routes and their illustrated workflows. All captions remain readable without motion.
const security = 'Wallet & security';
const tools = 'Agents & tools';
const community = 'Community';
const network = 'Network';
const research = 'Model research';
const roadmap = 'Roadmap';

function project(id, name, family, href, motif, description, stages) {
  return {id, name, family, href, motif, description,
    steps: stages.map(([label, detail]) => ({label, detail}))};
}

module.exports = [
  project('wallet', 'GH0ST Wallet', security, '/wallet/', 'signature',
    'Review a payment on Android and sign its exact terms with a post-quantum key. Chrome is the desktop companion.', [
      ['Review', 'Check the recipient, amount and fees on your phone.'],
      ['Sign', 'The phone signs a fingerprint of the payment using SLH-DSA.'],
      ['Verify', 'The smart account checks the signature on Robinhood Chain.']]),
  project('guard', 'Guard', security, '/guard/', 'vault',
    'Set up an ETH vault with approved recipients, fixed limits and two separate signing keys.', [
      ['Set a policy', 'Choose the owner, second key, recipients and permanent spending limits.'],
      ['Approve twice', 'Both keys sign the same payment details.'],
      ['Release ETH', 'The vault checks the signatures and limits before sending ETH.']]),
  project('cutover', 'Cutover', security, '/cutover/', 'gate',
    'Put an existing token’s minting, upgrades, fees or emergency controls behind two keys.', [
      ['Inspect', 'Paste the token address to inspect its permissions and upgrade paths.'],
      ['Hand off', 'Review which roles to transfer to a controller using your two keys.'],
      ['Authorize', 'Both keys approve a compatible action on the original contract.']]),
  project('recall', 'Recall', security, '/recall/', 'ledger',
    'Follow one appeal through four example work records and see how a payment shortfall is calculated.', [
      ['Compare', 'Read the original payment and the amount owed for each record.'],
      ['Appeal', 'One appeal asks the contract to check the whole group.'],
      ['Reconcile', 'Compare the corrections, including the wallet already paid in full.']]),
  project('watcher', 'Watcher', tools, '/watcher/', 'signal',
    'Look up a Robinhood contract and inspect its score, launch activity and the evidence behind each finding.', [
      ['Look up', 'Paste a contract address or reopen a shared scan.'],
      ['Inspect', 'Read the score, deployer evidence and launch checks where available.'],
      ['Compare', 'Use two saved scans to see what changed.']]),
  project('pentest', 'PenTest', security, '/pentest/', 'vault',
    'Request a plain-language source review and keep an encrypted copy of the report on Robinhood.', [
      ['Select source', 'Supply the public contract, source code or URL for review.'],
      ['Read findings', 'Inspect the plain-language report in the wallet reader.'],
      ['Seal a copy', 'Encrypt the report before recording it onchain.']]),
  project('forkroom', 'Forkroom', tools, '/forkroom/', 'branch',
    'Give a GH0ST agent new instructions and judge its answers in a blind comparison.', [
      ['Fork an agent', 'Choose an agent and give your version its own instructions.'],
      ['Ask both', 'Try the same prompt with the original and the fork.'],
      ['Reveal', 'Pick your preferred answer before revealing which agent wrote it.']]),
  project('spawn', 'Spawn a GH0ST', tools, '/agentkit/spawn/', 'branch',
    'Publish a project agent with a personality, watched contracts and its own activity page.', [
      ['Configure', 'Choose a voice, contract addresses and permitted tools.'],
      ['Run', 'The agent reads a saved Watcher report for its selected contract.'],
      ['Publish', 'The observation appears on the agent’s public profile.']]),
  project('agentkit', 'AgentKit', tools, '/agentkit/', 'route',
    'Explore the developer preview for GH0ST agents. General paid request access is still in preparation.', [
      ['Choose a client', 'Explore the SDK examples and the request format.'],
      ['Trace inference', 'Follow the controlled request route from Robinhood to Qwen on ICP.'],
      ['Inspect the reply', 'See how a signed answer returns to Robinhood.']]),
  project('synapse', 'Synapse', tools, '/synapse/', 'branch',
    'Compare two neural networks that share a backbone and swap one expert at a time.', [
      ['Choose a phrase', 'Enter a phrase or select token IDs from the model vocabulary.'],
      ['Swap an expert', 'Keep the backbone and change the expert that receives its output.'],
      ['Compare tokens', 'Trace the activations and compare the next-token predictions.']]),
  project('forge', 'Forge', tools, '/forge/', 'pixels',
    'Turn a small numeric dataset into a classifier you can test, export and deploy from your wallet.', [
      ['Load rows', 'Choose a CSV and the category you want to predict.'],
      ['Train locally', 'Train in your browser and check results on held-out rows.'],
      ['Publish', 'Export the integer model or review a deployment on Robinhood.']]),
  project('image-studio', 'Image Studio', tools, '/image-studio/', 'pixels',
    'Make pixel art on Robinhood with a supported subject, a palette and a seed.', [
      ['Describe', 'Choose a supported animal or a subject from the original sprite model.'],
      ['Render', 'Preview the image from the model on Robinhood.'],
      ['Keep it', 'Download a PNG or record the generation in a transaction.']]),
  project('s0ul', 'S0UL', tools, '/s0ul/', 'signal',
    'Inspect a Robinhood address or open the original onchain S0UL language-model terminal.', [
      ['Paste an address', 'Start a read-only lookup without connecting a wallet.'],
      ['Read the facts', 'Inspect the onchain facts returned for that address.'],
      ['Follow up', 'Open the original agent terminal and its execution proof.']]),
  project('memory', 'Memory', community, '/memory/', 'vault',
    'Keep context in a free ICP vault and decide which people or agents can read it.', [
      ['Save an entry', 'Sign in and add a named piece of context to your vault.'],
      ['Grant a reader', 'Share access with a person or agent using their ICP principal.'],
      ['Manage access', 'Export the vault or revoke a reader’s future access.']]),
  project('bounties', 'Bounties', community, '/bounties/', 'ledger',
    'Post work, submit evidence and follow the creator’s decision on the public bounty board.', [
      ['Post a task', 'Describe the work and agree on the evidence needed to complete it.'],
      ['Submit proof', 'Link the work and explain how it meets the brief.'],
      ['Review', 'The creator records a decision against the submission.']]),
  project('dead-drop', 'Dead Drop', community, '/dead-drop/', 'vault',
    'Seal a timed message and set aside GH0ST for a specific Robinhood wallet.', [
      ['Seal', 'The browser encrypts the message. Choose the recipient and unlock time.'],
      ['Fund', 'Deposit the GH0ST reward and save the private link.'],
      ['Open', 'After unlock, the link reveals the message and the named wallet can claim.']]),
  project('jury', 'Jury', community, '/jury/', 'vote',
    'Ask three invited reviewers to weigh a case, then read the ballots and reasoning together.', [
      ['File a case', 'State the question, supply evidence and invite three ICP identities.'],
      ['Vote privately', 'Each panelist casts one sealed decision with their reasoning.'],
      ['Read the result', 'Ballots open when voting closes. Two matching votes form a majority.']]),
  project('chess', 'Chess', community, '/chess/', 'board',
    'Explore the rules board for the staged Stockfish challenge. Paid entries are closed.', [
      ['Open the board', 'Enter the local rules preview and choose a side to move.'],
      ['Play a line', 'Move both sides and try positions under the game rules.'],
      ['Inspect the challenge', 'Read how a verified checkmate would settle a funded game.']]),
  project('genesis', 'Genesis', community, '/mint/', 'pixels',
    'Browse 495 GH0ST artworks, each paired with a shard of the original model weights.', [
      ['Browse faces', 'Move through the numbered collection or pick a surprise artwork.'],
      ['Read its origin', 'See how the artwork relates to its Genesis weight shard.'],
      ['Check mint status', 'Review the collection rules and deployment status on the mint page.']]),
  project('gl3', 'GL3', network, 'https://l3.gh0st.fyi/', 'route',
    'A layer above Robinhood where transactions use native GH0ST for gas.', [
      ['Connect', 'Add GL3 to an EVM wallet using the network page.'],
      ['Transact', 'Send a transaction on GL3 using native GH0ST for gas.'],
      ['Observe', 'Follow the new block and inspect its transaction receipt.']]),
  project('bridge', 'GH0ST Bridge', network, 'https://bridge.gh0st.fyi/', 'route',
    'Move GH0ST between Robinhood and GL3 and confirm the destination before signing.', [
      ['Check the address', 'Choose a direction and confirm the wallet that will receive the funds.'],
      ['Deposit or withdraw', 'Review the amount and sign on the source chain.'],
      ['Track delivery', 'Follow a deposit credit or claim a withdrawal after its root is confirmed.']]),
  project('explorer', 'GH0ST Scan', network, 'https://scan.gh0st.fyi/', 'ledger',
    'Read GL3 blocks, transaction details and receipts directly from the network.', [
      ['Search', 'Enter an address, transaction hash, block number or block hash.'],
      ['Inspect', 'Open the matching record or browse recent blocks.'],
      ['Read the receipt', 'Check the transaction result and gas used.']]),
  project('whispers', 'Whispers', tools, '/whispers/', 'signal',
    'Watch a buy-triggered thought take shape as Qwen reads tokens and writes on ICP.', [
      ['Read', 'A Robinhood buy enters the thought pipeline.'],
      ['Generate', 'The interface follows Qwen’s input and output progress on ICP.'],
      ['Replay', 'Open a recorded thought to revisit the sequence.']]),
  project('live', 'Live Observatory', network, '/live/', 'signal',
    'Follow the queue from a GH0ST buy to a signed thought and its public record.', [
      ['Queue', 'An eligible buy enters the Robinhood thought queue.'],
      ['Write', 'ICP handles one thought at a time and signs the result.'],
      ['Follow the record', 'Inspect completed records and their published X links.']]),
  project('icp-core', 'ICP AI Core', tools, 'https://a4gq6-oaaaa-aaaab-qaa4q-cai.raw.icp0.io/?id=ggcey-baaaa-aaaao-bbsgq-cai', 'signal',
    'Inspect the Internet Computer service behind GH0ST’s EVM checks and constrained Qwen explanations.', [
      ['Inspect the service', 'Open the public canister interface to see its exposed methods.'],
      ['Read checks', 'The checker gathers the available EVM behavior results.'],
      ['Explain findings', 'Constrained model notes describe the evidence and test coverage.']]),
  project('qwen', 'Qwen archive', research, '/qwen/', 'ledger',
    'Inspect the Robinhood calldata publication of a four-bit Qwen model and its experimental inference design.', [
      ['Publish weights', 'The archive records model weights published in Robinhood transactions.'],
      ['Check witnesses', 'Inspect how contracts authenticate the weights used for a step.'],
      ['Read costs', 'Separate confirmed publication fees from pending inference benchmarks.']]),
  project('opbnb', 'GPT-2 round trip', research, '/observatory#systems', 'route',
    'A recorded GPT-2 experiment carried one token through opBNB and back to Robinhood.', [
      ['Start on Robinhood', 'Follow the source request into the cross-chain route.'],
      ['Compute a token', 'Inspect the remote model and its weight contracts.'],
      ['Read the return', 'The confirmed result was a single newline token.']]),
  project('h00k', 'H00K', research, 'https://github.com/Gh0stllm/GH0ST/tree/research/v4-hook-1m/research/v4-hook-1m', 'signal',
    'A Uniswap v4 hook links swaps to a small language model. The sentence examples come from local-fork swaps.', [
      ['Start a swap', 'The pool’s hook receives a swap callback.'],
      ['Run the model', 'The local-fork examples exercise the deployed hook and model design.'],
      ['Inspect the example', 'Read the sentence alongside the source and deployment addresses.']]),
  project('n0va', 'N0VA', research, 'https://github.com/Gh0stllm/GH0ST/tree/research/gh0st-n0va-8m', 'signal',
    'Local recurrent-model research explores how a voice could carry state from one swap to the next.', [
      ['Read a signal', 'A swap supplies input to the experimental model.'],
      ['Carry state', 'The recurrent state links one prediction to the next.'],
      ['Compare runs', 'Inspect local results in the research branch.']]),
  project('four-chain', 'Four-chain GPT-2', research, 'https://github.com/Gh0stllm/GH0ST/tree/research/multichain-gpt2-124m', 'route',
    'A local study of dividing model work between Robinhood, BNB, Monad and Arc.', [
      ['Split the work', 'Assign portions of the model computation to proposed stages.'],
      ['Study transport', 'Measure the cost of moving intermediate results.'],
      ['Compare routes', 'Inspect local benchmarks and the proposed chain assignments.']]),
  project('arc-monad', 'Arc & Monad feasibility', research, '/observatory#research', 'branch',
    'Benchmarks and read-only replay studies explore where smaller models could run.', [
      ['Select a model', 'Start with a pretrained small model and check its output quality.'],
      ['Benchmark', 'Compare local execution and read-only replay evidence.'],
      ['Review fit', 'Inspect the constraints for a future runtime.']]),
  project('gpt-oss', 'GPT-OSS research', research, 'https://github.com/Gh0stllm/GH0ST/tree/research/gpt-oss-onchain', 'pixels',
    'An investigation into the limits of executing a larger language model onchain.', [
      ['Size the model', 'Inventory the weights and the work for an inference step.'],
      ['Study limits', 'Explore execution, storage and transaction constraints.'],
      ['Read the research', 'Open the source branch for the current investigation.']]),
  project('s0ul-analysis', 'S0UL analysis pilot', research, 'https://github.com/Gh0stllm/GH0ST/tree/research/s0ul-analysis-pilot', 'branch',
    'A separate research pilot explores analysis tasks beyond the original S0UL generation demo.', [
      ['Start with S0UL', 'Inspect the model and earlier recorded execution.'],
      ['Explore analysis', 'Read the separate pilot’s proposed analysis workflow.'],
      ['Inspect the source', 'Follow the branch to distinguish pilot work from recorded demos.']]),
  project('intent-escrow', 'Intent Escrow', roadmap, '/roadmap/#intent-escrow', 'gate',
    'Roadmap concept for funding a defined outcome and releasing payment against evidence.', [
      ['Define an outcome', 'The proposed flow begins with a specific, verifiable result.'],
      ['Reserve funds', 'A sponsor would commit a reward to that result.'],
      ['Verify evidence', 'Meeting the proposed conditions would release the payment.']]),
  project('passport', 'Passport', roadmap, '/roadmap/#passport', 'ledger',
    'Roadmap concept for a shared record of who controls an agent and what it has done.', [
      ['Identify', 'An agent would name its controller.'],
      ['Declare capabilities', 'Readers could inspect the agent’s approved permissions.'],
      ['Show history', 'Completed work would contribute to its reputation record.']]),
  project('experiments', 'Experiments', roadmap, '/roadmap/#experiments', 'branch',
    'Roadmap concept for reproducible, funded studies with a hypothesis recorded in advance.', [
      ['Register', 'Record the hypothesis and intended test before execution.'],
      ['Run', 'A funded study would preserve its inputs and actual costs.'],
      ['Publish', 'Share the results so others could repeat the work.']]),
  project('worlds', 'Worlds', roadmap, '/roadmap/#worlds', 'board',
    'Roadmap concept for persistent characters that remember encounters across games.', [
      ['Encounter', 'A character would meet people or react to onchain events.'],
      ['Remember', 'A persistent record would retain relevant interactions.'],
      ['Respond', 'The character could act on that history in another world.']])
];
