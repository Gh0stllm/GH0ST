# Robinhood mainnet demonstration

Run from the Cutover package after compiling its contracts. The release uses an isolated demonstration operator, a new ERC-20 named CUTDEMO, and the existing Guard verifier on chain 4663. Test fixtures are disposable. The public JSON reports contain no signing keys or reusable encrypted wallets.

## Signing review

1. `node release/review.mjs prepare` creates restricted local keys and calculates a Robinhood estimate for the planned calls with temporary rehearsal state. The failed call is checked for the exact `NotMinter()` reason. The quote identifies whether its gas came from an available target trace or isolated execution.
2. `node release/review.mjs review` opens a randomized localhost review. The funding wallet signs one capped ETH transfer carrying a commitment to the ordered operations, their input hashes, the fee ceilings and the return of eligible unused ETH. The six planned demo calls have zero ETH value. The unlock password remains in the browser.
3. The reviewed sequence deploys both contracts, mints once through the original authority, transfers the role, submits the same direct mint expecting a revert, and mints the same amount to the same recipient through the dual-signature controller. Any economical refund goes to the original funding wallet. Unspent balance, returned ETH and the exact debit are separately reported.

The release uses `ROBINHOOD_MAINNET_RPC_URL` when configured and falls back to Robinhood's public RPC. `CUTOVER_ENCRYPTED_KEYSTORE` may point to a restricted encrypted V3 keystore for the pinned funding address. Private operator state is under the gitignored `private/cutover-release-4663` directory. Preserve it through an interrupted review or deployment.

## Recovery and receipts

`node release/review.mjs status` reads the journal. After signing, `node release/review.mjs execute` resumes the existing fixed plan, checks canonical receipts before each subsequent transaction and publishes `reports/mainnet-proof.json` only after every assertion passes. A journaled submission with unknown network status requires reconciliation by hash. `execute <hash>` permits retransmission of only those exact signed bytes after the nonce and fee checks pass. Do not create another sponsor or new funding transfer for an unresolved release.

The refund is signed only to the funding address, with an amount determined by the remaining balance and a market fee within the reviewed ceiling. Total sponsor spend, refund and any dust must equal the funding transfer. A transaction receipt is more informative than a gas quote; quotes in `reports/mainnet-gas-review.json` identify their measurement method.

If the original refund quote is stale before its first submission, the release preserves the original signature and records a single EIP-1559 revision at the same nonce. It checks the original hash, both wallet nonces, the recipient and both signed fee ceilings first. The revised fee reserve can leave a small, explicitly reported balance. When the primary RPC has pruned historical state, archived reads require the same Robinhood chain ID and canonical block hash as the primary. Transactions always use the primary RPC.

Run `node --test release/*.test.mjs` for isolated release checks. The full rehearsal exercises a second run of the exact same funded plan and checks that it returns the original transaction receipts without duplicating a mint or refund.
