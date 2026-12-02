# GH0ST Recall

One worker signs an appeal. A separate gas payer submits it, and one contract transaction pays every shortfall in a four-worker pay run. The contract fixes the recipients and amounts before anyone appeals.

The Robinhood Chain testnet demonstration uses synthetic work records and test ETH. A work unit earns 0.000001 test ETH. Deployment actually issues the four original payments and retains the entire correction reserve.

| Test wallet | Units earned | Originally paid (microETH) | Correction (microETH) |
| --- | ---: | ---: | ---: |
| A, the appellant | 3 | 2 | 1 |
| B | 4 | 2 | 2 |
| C | 5 | 2 | 3 |
| D | 6 | 6 | 0 |

One microETH is one millionth of an ETH. A successful appeal pays A, B and C atomically. D has already received its six units. Any later appeal reverts. A separate relayer covers gas so native balance changes can be compared directly.

This prototype uses a closed, public four-record fixture supplied at deployment. It demonstrates settlement and replay protection. Private payroll, independently attested offchain hours and a general-purpose proof system are outside this demonstration.

## Reproduce the four-wallet test

Install the pinned dependencies with `npm ci` and run `npm test`. The output shows original payments, the balance changes at the appeal block, and the unchanged balances after the duplicate attempt. The independent verifier also checks the bytecode, signature and ordered transaction logs. [Local rehearsal evidence](evidence/local.json)

The Robinhood public RPC independently executed these three steps in a read-only simulation at base block 160286930. A, B and C received 1, 2 and 3 microETH in the simulation; D stayed at 6. The duplicate reverted with no logs. Run `node scripts/rehearse-rpc.cjs --replay` to repeat the same simulation against the saved block. This record has no mined transaction hashes. [Public RPC simulation and balance evidence](evidence/robinhood-testnet-simulation.json)

## Run on Robinhood Chain testnet

The network is chain 46630. The demo uses a fresh sponsor that pays the gas for all four test wallets. The testnet launcher is fixed to the public Robinhood testnet endpoint. [Network details](https://docs.robinhood.com/chain/connecting/)

1. Run `node scripts/accounts.cjs` to generate five disposable test accounts. The command prints just the public addresses. The keys and signed requests stay in the ignored, owner-only `private/` directory.
2. Give **only the sponsor** free Robinhood test ETH from the [official faucet](https://faucet.testnet.chain.robinhood.com/). Run `npm run testnet -- status` to check its balance.
3. Run `npm run testnet -- run`. It deploys the funded contract, relays wallet A's signed appeal and submits the identical appeal again to produce a rejected receipt. It saves the public hashes in `evidence/robinhood-testnet-transactions.json`. If an RPC call is interrupted, rerun the command from the same directory to reconcile the same signed transactions.
4. Run `node scripts/verify.cjs evidence/robinhood-testnet-transactions.json` to read all the evidence independently. Verification uses the public addresses, hashes, Solidity source and historical chain state. It requires no private keys.
