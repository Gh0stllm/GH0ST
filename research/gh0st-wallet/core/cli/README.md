# Relay a Robinhood wallet transaction

A project can deploy its own GH0ST Wallet and pay the gas for a payment authorized on Android. The project supplies its own ETH gas payer on Robinhood Chain (4663) and signs the outer Ethereum transaction with an external signer. The Android SLH keys control wallet funds. The payer's EVM key covers gas and transaction submission.

The CLI reads public wallet details, approved payment envelopes and an externally signed transaction. Its only command that broadcasts is `submit`. It accepts neither signing keys nor seed phrases. Install dependencies in the wallet directory with `npm ci --ignore-scripts`. The default endpoint is the public Robinhood RPC. To use an authenticated endpoint, set `ROBINHOOD_MAINNET_RPC_URL` in your environment.

## 1. Prepare an account

Create a local `account.json` with these fields. Replace the primary key placeholder with the 32-byte SLH public key exported by your Android signer. Wallet keys and limits are fixed at creation. Verify the key against the phone before signing the deployment. Losing the key and its backup can permanently lock funds.

```json
{
  "publicKey": "REPLACE_WITH_0x_AND_64_HEX_DIGITS",
  "secondPublicKey": "0x0000000000000000000000000000000000000000000000000000000000000000",
  "nativeCosignThreshold": "0",
  "policies": [
    {
      "token": "0x0000000000000000000000000000000000000000",
      "perPayment": "1000000000000000",
      "perDay": "2000000000000000"
    }
  ]
}
```

These sample limits permit 0.001 ETH per payment and 0.002 ETH per UTC day. An omitted asset has no amount caps. To require two devices, provide a distinct second public key and a positive threshold in wei. Both devices must approve every token payment and each ETH payment at or above the threshold.

From the wallet directory, set `PAYER` to the public Robinhood address that will pay gas and `BUDGET_WEI` to your own maximum total fee in wei. Each command takes one operation. A review runs the call against current Robinhood state, checks the verifier, freezes the payer nonce and quotes contract gas units with 20% headroom and the network gas price with 10% headroom. It rejects total fees above your budget.

```sh
node core/cli/relay.mjs prepare-deploy account.json "$PAYER" "$BUDGET_WEI" deploy-review.json
node core/cli/relay.mjs inspect deploy-review.json
node core/cli/relay.mjs signing-payload deploy-review.json deploy-to-sign.json
```

The summary gives the predicted account, keys, spending rules, payer, maximum ETH fee in wei and review hash. Confirm these and keep a separate copy of the displayed hash. Import the exported unsigned EIP-155 legacy transaction into your own external signer using the format it supports. The file includes the unsigned RLP, signing hash and parameters for an external signer supporting `eth_signTransaction`. Sign only. Export the signed raw transaction as a single `0x…` hex string in `signed.hex`. An ordinary browser wallet limited to sending transactions cannot perform this offline step.

## 2. Check and submit

```sh
node core/cli/relay.mjs check-signed deploy-review.json signed.hex
node core/cli/relay.mjs submit deploy-review.json signed.hex "$REVIEW_HASH"
node core/cli/relay.mjs status deploy-review.json signed.hex
```

Substitute the review hash you saved in `REVIEW_HASH`. Keep the signed raw transaction private until submission. The CLI compares the recovered sender and the complete unsigned transaction, including the chain, nonce, value, fees, destination and calldata. It checks the canonical review block and simulates again before submission. The review is valid for 15 minutes of chain time. This is a CLI limit. A signed deployment transaction itself remains usable by anyone holding its bytes while its payer nonce is valid.

A submission journal is written beside the review before broadcasting. If contact with the RPC drops, use `status` with the same files to reconcile the transaction hash. A known pending or mined transaction is never sent again. Keep the journal for an indeterminate result. A fresh transaction at that nonce could replace a pending payment.

A `mined-and-verified` deployment includes the actual account address and block hash after checking the runtime, wallet keys, verifier and each reviewed limit. This is an inclusion check at the named block. Use your own confirmation policy before funding the wallet. An ordinary Robinhood transfer can then fund its address with ETH or a supported ERC-20.

## 3. Relay a payment

In the extension prepare the payment request and export the JSON. On Android, pair the verified account and approve the exact payment. Save the returned primary signature envelope as `primary.json`. If the account requires a second signature, have the independent signer approve the same request and append its envelope's filename after `pay-review.json` below.

```sh
node core/cli/relay.mjs prepare-payment payment.json primary.json "$PAYER" "$BUDGET_WEI" pay-review.json
node core/cli/relay.mjs inspect pay-review.json
node core/cli/relay.mjs signing-payload pay-review.json payment-to-sign.json
```

Externally sign the new transaction, save it as `signed-payment.hex`, and set `REVIEW_HASH` to the hash for this payment.

```sh
node core/cli/relay.mjs check-signed pay-review.json signed-payment.hex
node core/cli/relay.mjs submit pay-review.json signed-payment.hex "$REVIEW_HASH"
node core/cli/relay.mjs status pay-review.json signed-payment.hex
```

Payment verification checks the deployed account, attested signer keys, payment nonce, expiry, required approvals and the actual simulated call. The mined receipt must contain exactly one matching payment event from that account, with the exact signed asset, amount, recipient, nonce and digest. Simulating a signed payment exposes its valid approval to the selected RPC. Anyone holding the approval can relay that exact payment until it expires or its nonce is used. The wallet permits that payment nonce to execute once. If another relay wins the race after simulation, your own transaction may revert and still consume ETH gas.
