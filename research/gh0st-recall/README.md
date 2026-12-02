# GH0ST Recall

One worker signs an appeal. A separate wallet pays the gas, and the contract sends the missing pay to every affected worker in the same transaction. This demo runs on a fresh, in-memory EVM on your machine, chain ID 31337.

## Run the demo

Use Node 22 or later and run these commands from this directory.

```sh
npm ci
npm run demo
```

The demo creates its own local wallets. After dependency installation it runs offline. Each run starts the same four-worker pay period from scratch.

| Worker | Original pay | One appeal | Total pay after appeal | Total pay after replay |
| --- | ---: | ---: | ---: | ---: |
| A, who signed | 2 | +1 | 3 | 3 |
| B | 2 | +2 | 4 | 4 |
| C | 2 | +3 | 5 | 5 |
| D | 6 | 0 | 6 | 6 |

Amounts are in microETH of local test currency and exclude each wallet's starting balance. The contract issues 12 microETH in original payments and holds 6 for corrections. The appeal pays out those 6. A second transaction submits the identical signed appeal, reverts with `AlreadySettled`, and emits zero payment events.

## Inspect the receipts

Run `node test/recall.cjs` for JSON containing the full wallet balances, transaction receipts, event amounts, and gas used. The verifier checks the contract bytecode, wallet A's signature, each balance change at its block, and the rejected replay. The test also checks that if a recipient declines its payment, the entire correction rolls back. [Recorded local evidence](evidence/local.json)

The demo fixes four synthetic work records at deployment and verifies how the contract corrects their payments.

## Robinhood mainnet

The public receipt page is at [gh0st.fyi/recall](https://gh0st.fyi/recall/). It displays a pending state until the four-wallet run has verified mainnet receipts. It is a read-only page.

The mainnet setup uses the [four designated demo wallets](mainnet.json) on chain 4663. The 0.000018 ETH payroll consists of 0.000012 ETH in original payments and a 0.000006 ETH correction reserve. A separate account pays the network fees.

The [unsigned mainnet estimate](evidence/mainnet-gas-quote.json) covers four transactions. At the quoted price of 0.020118 gwei the estimated fees total 0.000025627354536 ETH.

| Transaction | Estimated gas |
| --- | ---: |
| Fund the dedicated sponsor | 21,214 |
| Deploy and pay the original amounts | 1,041,491 |
| Relay wallet A's appeal and correct the three shortfalls | 183,725 |
| Replay the identical appeal to record its rejection | 27,422 |

The signing page reviews one transfer of 0.0000576777003525 ETH to the dedicated sponsor. The maximum main-wallet debit including that transfer's gas is 0.0000584451517575 ETH. The sponsor holds any unused execution budget. The browser signs one funding transaction, then the sponsor submits the reviewed deployment, appeal and replay. The site publishes measured fees once the receipts verify.

After the run, `node scripts/publish-proof.cjs` checks the funding transfer, deployed contract, signed appeal, payment events, rejected replay and each wallet's historical balance. It writes the verified public record to `evidence/robinhood-mainnet.json` and the page's `site/proof.json`. The complete mainnet record requires the hashes in `evidence/robinhood-mainnet-transactions.json`. An archive endpoint can be supplied privately through `RECALL_RPC_URL` for historical reads.
