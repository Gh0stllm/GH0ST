# Guard public page

The files in `../site/` serve at `/guard/`. The wallet supplies the Robinhood RPC. The page reads its same-origin deployment manifest, checks the chain ID, hashes the factory and verifier bytecode and verifies factory membership before using a vault. The footer links to the factory deployment receipt.

## Using two devices

1. Open the Second key tab on your signing device. Wait for the local signer to finish loading before disconnecting from the network. Generate an encrypted backup, reopen it and verify the passphrase, then export the **public key** file.
2. On the wallet device, connect your Robinhood ECDSA wallet and import that public file. Enter recipients and spending caps. The first setup signature checks that the connected address can sign the policy. The wallet transaction then creates an empty ETH vault.
3. Fund the vault with native ETH. Review a payment and sign it with the owner wallet. Export the wallet-signed payment.
4. On the separate device, unlock its backup and import the payment. Inspect the full recipient, amount, vault and expiry before signing it with the second key. Export the dual-signed payment.
5. On the submitting device, open **Use a vault → Import payment** and check the details. Any EVM wallet on Robinhood can submit the unchanged payment and pay the gas. The owner wallet can be the sponsor.

Both steps can also run on one device. A compromised shared device could expose both signing factors. The encrypted backup holds a randomly generated 48-byte SLH-DSA seed; PBKDF2-SHA-256 (600,000 iterations, 16-byte random salt) derives an AES-256-GCM key with a 12-byte random IV. Backup verification rederives the public key from the decrypted seed. The public export carries a proof of possession. Plaintext signing keys are held only in a dedicated local worker, with a five-minute unlock period. The page stores only recently opened public vault addresses in browser storage. Keep the backup and passphrase recoverable; the contract provides no key rotation, recipient edits or administrator recovery.

## Build and browser verification

Use Node 22.12+ and install the locked dependencies in the parent package. Run `./web/build.sh` there. The build uses esbuild 0.28.1 and packages browser JS with the dependencies pinned in the parent lockfile. The site includes dependency and font notices.

To exercise the public UI on an isolated EVM, generate `artifacts/compiled.json` with `npm run compile` and run `node web/browser.test.mjs` with Playwright installed. `PLAYWRIGHT_MODULE` can point to an installed Playwright package and `CHROME_BIN` to a Chrome binary. The test intercepts the site's origin in Chrome and injects a test wallet backed by the in-process chain. No transaction goes to a public chain. Optional `SCREENSHOT_DIR` captures desktop and mobile views.
