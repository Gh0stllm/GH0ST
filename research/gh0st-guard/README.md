# GH0ST Guard

A Robinhood Chain vault that requires a wallet signature and a hash-based post-quantum signature for every ETH payment. Each vault has its own owner, public key, recipient list, per-payment limit and UTC-day spending limit. [Vault contract](contracts/GhostGuard.sol) · [Public factory](contracts/GhostGuardFactory.sol)

Robinhood mainnet deployment spent **0.000026741286528 ETH** in block **128807440**. The shared factory and verifier have exact public source matches. [Deployment receipt](https://robin.etherscan.io/tx/0xa9ae7286580343c778725ff637f183e42bec9fdd477c130ade41c6156b445d54) · [Factory source](https://repo.sourcify.dev/4663/0xF63FC307648E5fB3Da4C323EbAaD3d613Ffab4BB) · [Verifier source](https://repo.sourcify.dev/4663/0x891B273174f1F29653841Ff209111227cc3b7d72)

## How it works

1. A single project deployment creates the factory and its direct SLH-DSA-SHA2-128s verifier. The factory has no administrator.
2. A user calls `createVault(pqPublicKey, recipients, perTransactionCap, dailyCap)` with zero value from their ECDSA wallet. The caller becomes the vault’s signer. A contract account such as a Safe cannot supply the ECDSA signature for its own address. The `VaultCreated` event identifies the new vault. `isVault(address)` checks its origin.
3. ETH sent to the vault becomes its balance. Sending ERC-20s or NFTs can permanently strand them. Keys, verifier, recipients and spending limits are fixed, and losing either key can permanently lock ETH.
4. Both keys authorize the same recipient, amount, next sequential nonce and expiry. EIP-712 binds that payment to this chain and vault. Anyone can submit the signed payment and sponsor gas. The vault verifies both signatures, checks the available balance and limits, sends ETH, and emits `PaymentExecuted`.
5. One daily allowance becomes available at midnight UTC. Payments just before and after midnight may use consecutive days’ allowances.

The contracts have received local testing and target-chain simulation. An independent security audit remains outstanding. The two keys protect the vault payment path. Chain governance, consensus and users’ other wallets retain their own security assumptions. [Threat model](docs/THREAT_MODEL.md)

## Use the public page

Open [GH0ST Guard](https://gh0st.fyi/guard/) in a browser with an EVM wallet. Under **Second key**, generate the encrypted backup, save it and reopen it to verify your passphrase. For separate signing devices, transfer only the exported public key to your wallet device. Under **Create vault**, choose approved recipients and limits, sign the free wallet-compatibility message, review the settings and create your empty vault. Save its address before funding it with native ETH.

Under **Use a vault**, prepare a payment and sign it with your wallet. Review the same recipient, amount, vault and expiry in the second signer. Export and import the payment file when using separate devices. After both signatures verify, the owner or a sponsor can submit the payment. The second device can sign offline after the page reports its signing code is loaded.

## Gas and verification

The factory and its shared verifier were deployed in [one Robinhood mainnet transaction](https://robin.etherscan.io/tx/0xa9ae7286580343c778725ff637f183e42bec9fdd477c130ade41c6156b445d54), at block 128,807,440. The receipt records 1,313,939 gas and a fee of 0.000026741286528 ETH. The release checked the factory's verifier address and both deployed programs against the compiled artifacts. [Deployment evidence](reports/mainnet-deployment.json)

The [pre-deployment estimate](reports/mainnet-gas.json) records the deployment-data hash, gas price and simulated gas. After deployment, a [second mainnet check](reports/mainnet-factory-readback.json) simulated creating a one-recipient vault through the live factory at **642,525 gas**. The complete first payment took an estimated **1,429,626 gas** against the deployed verifier using a temporary vault. An altered signature was rejected. Both user operations were simulations with zero funds moved.

The [local vault tests](reports/local-tests.json), [factory tests](reports/factory-local.json) and [selected NIST reference cases](reports/nist-vectors.json) have separate evidence files. Reference-vector agreement is limited to the cases exercised. [Verifier source and license](docs/CRYPTO_PROVENANCE.md)

Sourcify matched the deployed creation and runtime code for both the [factory](https://repo.sourcify.dev/4663/0xF63FC307648E5fB3Da4C323EbAaD3d613Ffab4BB) and the [shared verifier](https://repo.sourcify.dev/4663/0x891B273174f1F29653841Ff209111227cc3b7d72).

## Reproduce

Use Node.js 22.12 or later.

```sh
npm ci --ignore-scripts
npm run check
npm run compile
npm run quote:mainnet
```

Run `sh web/build.sh` to rebuild the browser bundles. The public assets are under `site/` and use relative assets under the `/guard/` route. The browser-flow test uses Playwright with Chromium and can be run with `node web/browser.test.mjs` after compiling. The operator's additive Netlify publisher uses the existing gh0st.fyi deployment tooling in the GH0ST workspace.

The compiler is pinned to Solidity 0.8.30 with Shanghai bytecode, IR optimization and 200 runs. The quote defaults to the public Robinhood endpoint and asserts chain ID 4663. An optional private endpoint can be supplied in the environment as `ROBINHOOD_MAINNET_RPC_URL`. Test and simulation keys are public fixtures for reproducibility. Never use them for funds.

## Signed payment format

ECDSA uses this EIP-712 domain and data structure.

```text
domain: name="GH0ST Guard", version="1", chainId, verifyingContract
Payment(address recipient,uint256 amount,uint256 nonce,uint256 expiry)
```

SLH-DSA signs the same 32-byte digest using the FIPS 205 pure external interface with empty context. The public key is 32 bytes and the signature is 7,856 bytes. [Signing helper](scripts/signing.mjs) · [Reference vectors](docs/NIST_VECTORS.md)
