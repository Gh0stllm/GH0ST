# Where GH0ST Guard belongs

For a vault protecting funds already held on Robinhood, the first external target
should be **Robinhood testnet (46630)**, followed by a separately reviewed and
authorised, tightly capped Robinhood mainnet (4663) demonstration. A separate
GL3 deployment fits GL3-native GH0ST agent budgets and later runtime experiments.

A Guard contract must enforce authorisation on the chain where its funds are
held. A GL3 contract cannot directly protect funds held on Robinhood. Bridging
funds to GL3 adds bridge and GL3 operator assumptions. Deployments on both chains
must use independent chain/contract domains and reject cross-chain replay.

## Public read-only observations

The reads in `reports/chain-readiness.json` were made during the 3 December 2026
client session. Exact observation time was not recorded. The recorded block
timestamp is a value returned by the endpoint, not a wall-clock observation time.
No new network calls were made when this report was written.

GL3's public RPC returned chain ID **4663001**. Direct ArbGasInfo reads returned
**32,000,000 maximum transaction execution gas**, a 32,000,000 block execution
budget and a 7,000,000-per-second gas speed parameter. The speed parameter is not
TPS. The RPC header's much larger `gasLimit` is Arbitrum's accounting value and
does not establish an unlimited execution budget.

The returned latest block was **20689**, timestamped **1 December 2026 at
15:18:24 UTC**. This was not a fresh-block liveness or transaction-submission
test. An idle Nitro chain may have no new blocks; this observation alone cannot
establish that the chain was stopped or unavailable.

`ArbSys.arbOSVersion()` returned **118**, and `ArbWasm.stylusVersion()` returned
**3**. A runtime-version read is not proof that a specific verifier can activate
or execute. The prototype uses portable Solidity; runtime-specific optimisation
can be evaluated separately.

Robinhood's public RPC returned **HTTP 403 Forbidden** for `eth_chainId`,
`eth_getBlockByNumber` and `eth_gasPrice` in this environment. Its current live
transaction gas cap and fee snapshot remain unverified. Before any external
deployment, obtain a fresh read from a permitted endpoint and check deployment,
verification and complete call costs against its actual limits.

## Official documentation

Robinhood documents ordinary Solidity/Vyper EVM deployment, ETH gas, and mainnet
4663 / testnet 46630. Its current differences page specifies a **96 KB runtime
code limit and 192 KB initcode limit**. These are documentation values, not
independent on-chain measurements. No current Robinhood Stylus activation support
was established by this assessment.

Robinhood fees include execution and Ethereum data publication. A large PQ
signature therefore requires a complete transaction estimate, not only a local
verifier gas measurement. The final local test reports contain the prototype's
measured gas and calldata; this document makes no fee or TPS projection.

- [Network configuration](https://docs.robinhood.com/chain/connecting/)
- [Deploy a contract; testnet recommended first](https://docs.robinhood.com/chain/deploy-smart-contracts/)
- [EVM differences and code-size limits](https://docs.robinhood.com/chain/differences-from-ethereum/)
- [Gas and fees](https://docs.robinhood.com/chain/gas-and-fees/)
- [Governance and validator assumptions](https://docs.robinhood.com/chain/governance/)
- [Arbitrum precompile reference](https://docs.arbitrum.io/arbitrum-essentials/precompiles/reference)
- [Arbitrum block gas accounting](https://docs.arbitrum.io/arbitrum-essentials/arbitrum-vs-ethereum/block-numbers-and-time)

## Security boundary

Hash-based application authorisation protects the explicitly implemented
application path. It does not make GL3 or Robinhood consensus, governance,
sequencers, bridges or ordinary EOA paths post-quantum secure. A Guard deployment
does not require a chain restart or configuration change.

This assessment sent no transactions, used no signing keys, paid no fees, and
changed no live chain configuration or processes.
