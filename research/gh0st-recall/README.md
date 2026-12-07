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

The mainnet [appeal at block 128377208](https://robinhoodchain.blockscout.com/tx/0x0c233f0708cfe8e4d311ddae790b38e2fbb52c49e12b04dc9216d171f277572b) paid 1, 2 and 3 microETH to A, B and C. D's balance stayed at 6 microETH. The [second submission](https://robinhoodchain.blockscout.com/tx/0x0a5230c58a54e40ba997d3939ad8d44b987ba9fafbf65a4480bd1eb953e41eef) reverted with zero logs. All four balances matched the appeal block after the replay. Inspect the [public receipt page](https://gh0st.fyi/recall/) or the [independently verified balances and receipts](evidence/robinhood-mainnet.json).

The mainnet setup uses the [four designated demo wallets](mainnet.json) on chain 4663. The 0.000018 ETH payroll consists of 0.000012 ETH in original payments and a 0.000006 ETH correction reserve. A separate account pays the network fees.

The [unsigned mainnet estimate](evidence/mainnet-gas-quote.json) covers four transactions. At the quoted price of 0.020118 gwei the estimated fees total 0.000025627354536 ETH.

| Transaction | Estimated gas |
| --- | ---: |
| Fund the dedicated sponsor | 21,214 |
| Deploy and pay the original amounts | 1,041,491 |
| Relay wallet A's appeal and correct the three shortfalls | 183,725 |
| Replay the identical appeal to record its rejection | 27,422 |

The one signed funding transaction transferred 0.0000576777003525 ETH to the dedicated sponsor. The four transactions used **1,311,204 gas** and cost **0.000026342554578 ETH** in total network fees. The main wallet's actual debit including its funding fee was 0.0000581337171165 ETH, within the approved maximum of 0.0000584451517575 ETH. After the run, the sponsor retained 0.0000137911625385 ETH of unused funding.

After the run, `node scripts/publish-proof.cjs` checks the funding transfer, deployed contract, signed appeal, payment events, rejected replay and each wallet's historical balance. It writes the verified public record to `evidence/robinhood-mainnet.json` and the page's `site/proof.json`. The complete mainnet record requires the hashes in `evidence/robinhood-mainnet-transactions.json`. An archive endpoint can be supplied privately through `RECALL_RPC_URL` for historical reads.
