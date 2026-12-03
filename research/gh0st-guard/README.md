# GH0ST Guard

A Robinhood Chain vault that requires a wallet signature and a hash-based post-quantum signature for every ETH payment. Each vault has its own owner, public key, recipient list, per-payment limit and UTC-day spending limit. [Vault contract](contracts/GhostGuard.sol) · [Public factory](contracts/GhostGuardFactory.sol)

## How it works

1. A single project deployment creates the factory and its direct SLH-DSA-SHA2-128s verifier. The factory has no administrator.
2. A user calls `createVault(pqPublicKey, recipients, perTransactionCap, dailyCap)` with zero value from their ECDSA wallet. The caller becomes the vault’s signer. A contract account such as a Safe cannot supply the ECDSA signature for its own address. The `VaultCreated` event identifies the new vault. `isVault(address)` checks its origin.
3. ETH sent to the vault becomes its balance. Sending ERC-20s or NFTs can permanently strand them. Keys, verifier, recipients and spending limits are fixed, and losing either key can permanently lock ETH.
4. Both keys authorize the same recipient, amount, next sequential nonce and expiry. EIP-712 binds that payment to this chain and vault. Anyone can submit the signed payment and sponsor gas. The vault verifies both signatures, checks the available balance and limits, sends ETH, and emits `PaymentExecuted`.
5. One daily allowance becomes available at midnight UTC. Payments just before and after midnight may use consecutive days’ allowances.

The contracts have received local testing and target-chain simulation. An independent security audit remains outstanding. The two keys protect the vault payment path. Chain governance, consensus and users’ other wallets retain their own security assumptions. [Threat model](docs/THREAT_MODEL.md)

## Gas and verification

The factory and its shared verifier were deployed in [one Robinhood mainnet transaction](https://robin.etherscan.io/tx/0xa9ae7286580343c778725ff637f183e42bec9fdd477c130ade41c6156b445d54), at block 128,807,440. The receipt records 1,313,939 gas and a fee of 0.000026741286528 ETH. The release checked the factory's verifier address and both deployed programs against the compiled artifacts. [Deployment evidence](reports/mainnet-deployment.json)

The [Robinhood mainnet gas report](reports/mainnet-gas.json) records the block, exact deployment-data hash, gas price and estimates for project deployment, creation of a one-recipient vault and a first dual-signed payment. A correct signature pair and an altered post-quantum signature serve as positive and negative controls. These are unsigned RPC simulations. User operations use temporary code, balances and storage representing the new vault. A mainnet deployment requires a successful public receipt.

The [local vault tests](reports/local-tests.json), [factory tests](reports/factory-local.json) and [selected NIST reference cases](reports/nist-vectors.json) have separate evidence files. Reference-vector agreement is limited to the cases exercised. [Verifier source and license](docs/CRYPTO_PROVENANCE.md)

## Reproduce

Use Node.js 22.12 or later.

```sh
npm ci --ignore-scripts
npm run check
npm run compile
npm run quote:mainnet
```

The compiler is pinned to Solidity 0.8.30 with Shanghai bytecode, IR optimization and 200 runs. The quote defaults to the public Robinhood endpoint and asserts chain ID 4663. An optional private endpoint can be supplied in the environment as `ROBINHOOD_MAINNET_RPC_URL`. Test and simulation keys are public fixtures for reproducibility. Never use them for funds.

## Signed payment format

ECDSA uses this EIP-712 domain and data structure.

```text
domain: name="GH0ST Guard", version="1", chainId, verifyingContract
Payment(address recipient,uint256 amount,uint256 nonce,uint256 expiry)
```

SLH-DSA signs the same 32-byte digest using the FIPS 205 pure external interface with empty context. The public key is 32 bytes and the signature is 7,856 bytes. [Signing helper](scripts/signing.mjs) · [Reference vectors](docs/NIST_VECTORS.md)
