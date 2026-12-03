# Set up an existing Robinhood token

The setup wizard is designed for the team that already administers a token on Robinhood Chain (4663). It reads the existing token, identifies supported permissions, pairs project-owned signers, and prepares two separate wallet reviews. Holders keep the existing token address.

## What the project reviews

1. The token address, code and current authority at a recorded block. A familiar function name alone does not establish which permissions it controls.
2. The project’s wallet signer and SLH-DSA-SHA2-128s public key. Each custodian demonstrates possession. Both keys are fixed in the controller. Confirm the backup before proceeding.
3. The new controller deployment, including the target, signer identities and verifier. Deploying the controller leaves the token under its existing authority.
4. The handoff from the current authority to that specific, verified deployment. This changes who can administer the existing token and is a separate signing decision.

Mint-only onboarding protects each mint. The four-control policy protects upgrades, mint-role grants and revocations, fee changes and reopening. A designated responder can pause immediately. Unsupported or ambiguous permissions need a project-specific integration review.

## Supported project contracts

| Existing token | Automated handoff |
| --- | --- |
| Direct OpenZeppelin ERC-20 whose sole owner-only token operation is mint, with a reviewed runtime | The current owner transfers ownership to the project's dedicated mint controller. Every later mint requires both signatures. |
| Matched Cutover sole-minter token | The current minter transfers its role to the project’s mint controller. |
| Matched Cutover controls proxy with a reviewed implementation and open handoff | The current authority moves upgrades, mint-role changes, fees and reopening to the project’s controls controller. |
| Renounced authority, fixed-supply token, already protected project, unknown code or contract-administered token | The wizard reports the evidence and keeps signing closed. Custom roles, proxy patterns and multisig-controlled handoffs require a separate review. |

The OpenZeppelin profile is reproduced from [one reviewed contract](templates/OwnerMint.sol), two base-class orders, two optimization settings, Solidity 0.8.20, 0.8.24 and 0.8.30, and OpenZeppelin 5.0.2 and 5.4.0. Each fingerprint checks deployed instructions and metadata layout. Only the IPFS digest inside the recognized Solidity metadata may differ. Names, symbols and constructor allocations can vary. Exposing another owner operation changes the code and requires review.

The current token administrator connects for deployment and handoff. The ECDSA signer registered on the new controller may be a different individual EVM wallet. On a separate device the other custodian creates or restores a passphrase-encrypted backup, proves possession for this token and exports a public response file. Store the encrypted backup and passphrase under the project’s recovery procedures. Neither private key is included in a transaction. [Project key desk](https://gh0st.fyi/cutover/keys.html) · [Two-device signing guide](keys-guide.md)

If a wallet disconnects, reopen the wizard in the same browser and choose **Resume saved review**. It reconciles the original transaction against Robinhood before enabling the next step. If another transaction consumed the handoff nonce after deployment, the wizard can prepare a new handoff review for the existing controller. The browser never resubmits a pending transaction automatically.

## After handoff

For four-control projects, enter the project's controller and token addresses in [Review an action](https://gh0st.fyi/cutover/#controls). For a per-mint project, create a draft with `schemaVersion: 1`, `kind: "cutover-mint-draft"`, `chainId: 4663` and your controller, token, recipient, amount, nonce and expiry. Use decimal strings for these last three numeric fields, token base units for the amount, `nextNonce()` from the controller for the nonce and Unix seconds for expiry.

1. Run `node setup/mint-operator.mjs draft.json`. Review the recipient and amount. The command checks the live controller and returns the digest and wallet typed data.
2. Have the registered wallet sign that typed data and save the digest and signature in a JSON file. The second custodian imports the same draft on the key desk and produces a post-quantum signature file from the encrypted backup.
3. Run `node setup/mint-operator.mjs draft.json wallet-signature.json pq-signature.json`. It verifies both signatures, simulates the call and returns calldata and a gas estimate for the relayer to review. This command uses read-only RPC. Once signed, the authorization can be relayed until it expires or its nonce is used.

## Reproduce the checks

From the Cutover package, run `npm ci --ignore-scripts` and `npm ci --ignore-scripts --prefix setup/templates`. Generate the ignored compiler outputs with `npm run compile` and `npm run compile:controls`. Run `npm run test:setup` and `npm run test:setup-project`. The project test deploys a separately named token with a holder balance in an isolated EVM, restores an encrypted project key, verifies both enrollment proofs, executes both wallet steps, checks that the old owner loses mint access and mints one token using the recovered key plus the wallet signature. These checks use disposable keys and spend no Robinhood funds.

Use `npm run build --prefix setup/templates` to regenerate the OpenZeppelin fingerprints, `node setup/build-templates.mjs` to rebuild the deployment templates, and `npm run build:setup-web` to build the browser files. The production release record is in [site-release.json](site-release.json).
