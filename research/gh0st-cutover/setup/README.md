# Set up an existing Robinhood token

The setup wizard is designed for the team that already administers a token on Robinhood Chain (4663). It reads the existing token, identifies supported permissions, pairs project-owned signers, and prepares two separate wallet reviews. Holders keep the existing token address.

## What the project reviews

1. The token address, code and current authority at a recorded block. A familiar function name alone does not establish which permissions it controls.
2. The project’s wallet signer and SLH-DSA-SHA2-128s public key. Each custodian demonstrates possession. Both keys are fixed in the controller. Confirm the backup before proceeding.
3. The new controller deployment, including the target, signer identities and verifier. Deploying the controller leaves the token under its existing authority.
4. The handoff from the current authority to that specific, verified deployment. This changes who can administer the existing token and is a separate signing decision.

Mint-only onboarding protects each mint. The four-control policy protects upgrades, mint-role grants and revocations, fee changes and reopening. A designated responder can pause immediately. Unsupported or ambiguous permissions need a project-specific integration review.
