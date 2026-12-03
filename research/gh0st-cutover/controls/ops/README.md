# Robinhood controls demonstration release

The release uses a new CUTCTRL proxy and two implementations, a fresh controller, a dedicated ETH operator and an independent SLH-DSA key. The funding wallet supplies a bounded amount of ETH for gas. No existing project token or contract enters the handoff.

## Prepare and sign

From the repository root, run `node research/gh0st-cutover/controls/ops/review.mjs prepare`. The quote in `controls/reports/mainnet-gas-review.json` records the block, individual execution estimates, expected reverts, fee ceilings, predicted contract addresses and hash commitment. Preparation runs the complete sequence locally. It quotes the successful operations through Robinhood’s read-only estimator with temporary storage overrides. For dual-signed actions the estimator receives a disposable PQ signature and matching temporary public key. The approved signatures stay in the private journal until execution. Failed-call estimates use the local mined gas and the same rejection selector on Robinhood.

Run `node research/gh0st-cutover/controls/ops/review.mjs review` to open the localhost signing page. The wallet signs one EIP-1559 transfer. Its data commits to the twenty ordered actions, their calldata hashes, recipients, nonces, expected outcomes, gas limits and demo configuration. The transfer goes to a project-operated EOA. The local release software enforces the plan for that EOA. It is a gas-funding workflow, not an onchain escrow. The ECDSA and PQ demo keys are held on the same machine.

The successful actions hand over governance, upgrade V1 to V2, grant a mint role, mint one CUTCTRL, revoke the role, set a 0.50% fee, transfer 100 CUTCTRL, pause transfers, reopen and transfer 10 CUTCTRL. The controller requires both keys for the upgrade, grant, revoke, fee and reopening. The responder alone can pause. Several calls intentionally revert to demonstrate the effect of the handoff. These consume gas.

## Resume a signed run

`review.mjs status` reports whether the saved intent awaits a signature, is signed, or has verified receipts. `review.mjs execute` reconciles the recorded funding and demo transactions by hash. The journal is under `controls/private/controls-4663` and contains signing material. Keep its permissions restricted and exclude it from Git.

If RPC submission ended ambiguously, reconcile the original transaction, the sender’s pending and mined nonces, and the fee ceiling. `review.mjs execute <hash>` retries only the same signed bytes for that explicitly reconciled transaction. A conflicting pending nonce or out-of-cap fee stops execution. The `refresh` command is available only for an unsigned funding plan.

The final refund sends economical unused ETH to the original funder, within the preapproved gas limits. Any reserve left after the refund fee is accounted for separately. The public mainnet proof records checked historic state, canonical receipts, total fees, returned ETH, residual and the net funding-wallet debit. The original mint demonstration has its own journal, receipt bundle and contracts.

## Isolated rehearsal

`node research/gh0st-cutover/controls/ops/fixture.mjs` exercises all twenty actions plus funding and refund, then repeats release reconciliation and checks that all hashes and nonces stayed the same. It creates disposable keys and a private temporary journal in an isolated local EVM. Add `--serve` to expose its public test receipts through a loopback-only read interface for the independent verifier. Fixture data must never be published as mainnet evidence.
