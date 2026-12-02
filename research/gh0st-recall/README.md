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
