# Payment account and wire format

The experimental Robinhood account accepts ETH and standard ERC-20 balances. It executes a signed ETH payment or an exact-amount ERC-20 transfer. Its immutable keys and spending rules are defined at deployment. Relayers submit signed calldata and pay network gas on Robinhood Chain (4663).

## Account rules

- Every transfer needs the primary SLH-DSA-SHA2-128s signature. The account verifies the hash of the verifier's deployed code.
- An optional independent SLH key is required for every ERC-20 transfer and for native transfers at or above the configured base-unit threshold. A second signature alone cannot spend. A per-payment threshold still allows a series of smaller authorized payments.
- The constructor can set separate per-payment and UTC-calendar-day budgets for each asset. All successful payments of a limited asset count toward its daily budget, including payments approved by both keys. Assets omitted from that list have no amount caps. A token with a transfer fee or a reflection that changes the measured debit or credit causes the transaction to revert.
- No generic contract call, allowance, NFT transfer, factory, relayer service, in-place key rotation, recovery, or upgrade is implemented here. Merely sending ERC-721s or unhandled assets to the address may strand them. A lost private key can permanently lock the payments governed by that key.

## Sign and relay

The JSON request is versioned as `gh0st-wallet/payment-v1`. The [cross-platform vectors](../test/wire-vectors.json) cover ETH and ERC-20 instructions on Robinhood. The native token uses the zero address. Amount, nonce and expiry are canonical decimal strings. Expiry is Unix time in seconds. The typed domain is `GH0ST Wallet`, version `1`, chain ID 4663 and the specific wallet contract. Both signers approve the same 32-byte EIP-712 digest with pure SLH-DSA and an empty context. Each returns a `gh0st-wallet/signature-v1` envelope.

Use `attestWallet` to read the deployed account and verifier at one block, and `paymentDigest` to compute the exact instruction hash. Compare with the contract's `paymentDigest` and current nonce. `paymentCalldata` locally verifies the signature envelope against the attested key and builds the call for a relayer to simulate. The contract independently enforces policy, signature checks, expiry and nonce. Current keys are fixed. A relayer cannot use a signature to select a different token, amount, recipient, account or chain.

An optional [independent relay CLI](cli/README.md) prepares an account deployment or payment for an external gas payer. It checks a signed raw transaction against its frozen review before an explicit submission and verifies the mined result.

## Reproduce

From the wallet directory run `npm ci --ignore-scripts`, `npm run compile` and `npm test` with Node 22.12 or later. Payment tests run on an isolated EVM configured with Robinhood's chain ID. The Ethereum-style local gas figures exclude rollup posting fees. The fixture uses the deployed Robinhood Guard verifier's exact runtime, keccak256 `0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700`. [Verified Robinhood source](https://repo.sourcify.dev/4663/0x891B273174f1F29653841Ff209111227cc3b7d72) · [Upstream license](../test/guard-verifier.LICENSE)
