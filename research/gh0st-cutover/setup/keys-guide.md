# Project keys

The project chooses an individual EVM wallet as its classical signer and an SLH-DSA-SHA2-128s key as its post-quantum signer. Its current token administrator can use a different wallet for deployment and handoff. The controller permanently records both public identifiers. Verify that each custodian can restore their own backup before transferring any authority.

## Enroll two devices

1. In [project setup](https://gh0st.fyi/cutover/#setup), enter the project token and the public address of the intended wallet signer. Create the public key request and send the downloaded JSON to the second custodian.
2. The second custodian opens the [key desk](https://gh0st.fyi/cutover/keys.html) on their device, selects the request and compares its token and wallet address with the project. Under **Create an encrypted backup**, enter a passphrase and download the file. Keep the backup and the passphrase separately.
3. Select that saved backup, enter its passphrase, and sign the reviewed request. Send only the public proof JSON back to the project. Key generation, decryption and signing run in a short-lived browser worker. The backup encrypts a random 48-byte seed using AES-256-GCM and PBKDF2-SHA256 with 600,000 iterations. Each operation restores the seed afresh.
4. In the wizard, verify the public proof. The wallet signer reviews and signs the **GH0ST Cutover Key Setup** EIP-712 message. It binds both public keys to the project token, Robinhood chain ID 4663 and this setup's random challenge. The message is an enrollment proof. Deployment and handoff each have their own wallet transaction review.
5. Check that both public identifiers under deployment match the two custodians' copies. The wizard supports an encrypted backup on the same device as well. Separate custody protects the team against losing both keys through one compromised device.

## Sign an operation later

For a four-control controller, export a draft from the public controls page. On the key desk, select the draft and choose **Review request**. Compare the project, controller, parameters, nonce, expiry and digest before selecting an encrypted backup. The desk rechecks Robinhood state on review and again immediately before signing. It downloads a file containing the digest and signature, suitable for importing in the controls page. The live review requires public Robinhood read access.

For a mint-only controller, a project's operator can supply this JSON shape:

```json
{
  "schemaVersion": 1,
  "kind": "cutover-mint-draft",
  "chainId": 4663,
  "controller": "<project mint controller address>",
  "token": "<existing project token address>",
  "recipient": "<wallet receiving the mint>",
  "amount": "<positive integer in token base units>",
  "nonce": "<current nextNonce as an integer string>",
  "expiry": "<Unix seconds as an integer string>"
}
```

The desk verifies the deployed mint-controller template, bound token, public keys, verifier code, nonce, chain ID, expiry and on-chain mint digest before signing. The returned `signature` is the post-quantum signature argument for `executeMint`. The classical signer must independently approve the same EIP-712 Mint payload. The operator should simulate the full call with both signatures before submitting it. These operations can mint tokens and are distinct from a setup proof.
