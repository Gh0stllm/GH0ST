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
