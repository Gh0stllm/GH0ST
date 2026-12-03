# Robinhood deployment target

GH0ST Guard vaults protect native ETH held on Robinhood Chain, chain ID 4663. The shared factory and verifier run as ordinary Solidity contracts. Creating the factory or a vault needs no chain-operator permission. All authorization is specific to the vault address and chain ID.

Read-only mainnet simulation exercised factory deployment, user vault creation and the full payment function with wallet and SLH-DSA signatures. The [gas report](../reports/mainnet-gas.json) records the RPC, block, calldata sizes and price. It identifies which operations used ephemeral state overrides. Gas prices and actual gas used can differ at inclusion.

A separate deployment would be required for GL3-native balances. This release operates on Robinhood.

- [Robinhood network configuration](https://docs.robinhood.com/chain/connecting/)
- [Robinhood contract deployment](https://docs.robinhood.com/chain/deploy-smart-contracts/)
- [Gas and fees](https://docs.robinhood.com/chain/gas-and-fees/)
