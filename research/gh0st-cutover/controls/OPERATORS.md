# Operating Cutover controls

Cutover has four policies for a compatible project contract on Robinhood mainnet. A wallet signature and an SLH-DSA-SHA2-128s signature authorize the same action under the same controller. Emergency pause is the one responder action. Reopening requires both keys.

| Policy | Approved fields | Effect |
| --- | --- | --- |
| Upgrade | Target, next implementation, hash of its deployed code, hash of the initialization calldata | The target upgrades to the approved implementation and executes that initialization. |
| Mint-role grant or removal | Target, fixed mint role, member address, grant or remove | Changes that account's mint permission. |
| Protocol fees | Target, fee in basis points, recipient | Changes the transfer fee and destination together. The controller limits the rate to 100 basis points (1%). |
| Emergency response | Responder address for immediate pause. Both signatures approve the target and the current pause epoch to reopen. | A new pause invalidates an approval issued for a previous pause. |

Dual-signature actions share one sequential nonce and include an expiry, Robinhood chain ID and controller address. Each signature covers a specific action. Upgrading a token authorizes code that can change how its storage and permissions work. Review the exact implementation and initialization before approval. The demo checks that balances and supply are preserved for its V1-to-V2 change.

## Adoption

An existing project must expose compatible upgrade, role, fee and emergency controls, or use a separately reviewed adapter. Inventory the accounts that can replace the implementation, grant permissions, or override fees and pause state. Assign the intended powers to the controller and verify the old authority's access at the final block. A project that has permanently removed a permission cannot recreate it by installing Cutover.

The demo uses an isolated token. A production project should place the classical signer and the post-quantum signer under separate custody. This controller uses fixed keys and has no recovery backdoor.

## Review and use an action

Export a draft from [Cutover controls](https://gh0st.fyi/cutover/#controls). Use Node.js 22.12 or later and the package's locked dependencies. Run these commands from the Cutover package. The operator tool reads Robinhood state and checks the controller runtime, token binding, verifier, nonce, expiry and upgrade code hash before returning a digest.

1. Run `node controls/operator.mjs inspect draft.json`. Check the returned target, parameters, signer addresses and digest. The wallet signer can sign the returned `typedData` using EIP-712. Save its 65-byte signature as a quoted JSON string in `wallet-signature.json`, or as `{"digest":"…","signature":"…"}`.
2. On the post-quantum signer's own machine, review the same draft and run `node controls/operator.mjs pq-sign draft.json /path/to/restricted-key APPROVED_DIGEST > pq-signature.json`. Supply the digest you reviewed. The key file must be owner-readable only and contain a 64-byte SLH-DSA-SHA2-128s secret key as hex with the 0x prefix. Only the signature leaves that machine.
3. Run `node controls/operator.mjs assemble draft.json wallet-signature.json pq-signature.json`. The tool checks both signatures and simulates the call before printing the transaction and a current gas estimate. A relayer can submit the resulting calldata. Treat unexpired signatures as approvals that any relayer can use.
4. For the responder's emergency pause, use `node controls/operator.mjs assemble draft.json`. Only the configured responder can send the resulting transaction. Drafts to reopen include the pause epoch and require both signatures.

## Use an EVM wallet in the browser

Prepare the same draft on the public page and expand **Approve or relay this draft**. **Check live configuration** compares the deployed controller with the compiled release, checks that the proxy delegates authority to it, and identifies the two public keys. The configured wallet signer can approve the EIP-712 message in the page. A relayer can paste an existing ECDSA approval and import the matching post-quantum signature file. The private post-quantum key stays with its signer.

**Simulate transaction** checks the exact calldata and displays the estimated gas. **Review transaction in wallet** performs a fresh check before asking the wallet to submit the action. The emergency pause uses the responder's wallet; grant, revoke, fee, upgrade and reopen require both approvals. The browser links to the transaction hash so the user can check its receipt. Separate deployment of a compatible target and controller is required for a project to operate its own policies.
