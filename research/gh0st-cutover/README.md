# GH0ST Cutover

Cutover demonstrates a mint-authority handoff on Robinhood Chain (4663). One demonstration token keeps its address while its only minting permission moves from a wallet to a controller. Each subsequent mint through the controller needs both EIP-712 ECDSA and SLH-DSA-SHA2-128s approval of the same instruction.

## What to look for

1. The original minter creates a demonstration unit.
2. That same wallet transfers the sole minting permission to the controller.
3. It submits the original mint call again. A mined failed receipt, the decoded authorization error and unchanged token state establish the rejection.
4. The operator and the independent post-quantum key authorize the same recipient and amount. The controller submits the mint to the original token. The new balance and supply establish the result.

The project uses a dedicated demonstration token, a disposable operator and the [existing Guard signature verifier](https://repo.sourcify.dev/4663/0x891B273174f1F29653841Ff209111227cc3b7d72). The original operator and the recipients receive demonstration units only. No authority over the GH0ST platform token is involved.

## Integration scope

The token needs a transferable minting role. A third-party token may have other minters, a role administrator, a proxy or an upgrade path. Those authorities must be inspected for that token individually. The demonstration controller authorizes minting on a single token. Its policy includes the chain, controller, token, recipient, amount, sequential nonce and expiry.

The operator still supplies the ECDSA half of the new policy. Its wallet alone loses the power to mint. This demonstration uses two different signing keys on the release machine. A production integration should place them under independent custody. This immutable controller has no recovery, key rotation, role handback or proxy upgrade mechanism.

## Inspect the evidence

The [public viewer](https://gh0st.fyi/cutover/) shows the before-and-after addresses, mint permission, supply and gas. A pending state means the site is still waiting for a checked receipt bundle.

The [local rehearsal](reports/local-rehearsal.json) covers 22 checks. The [mainnet gas review](reports/mainnet-gas-review.json) separates Robinhood estimates from the local gas measurement for the deliberately reverted call. That failed call still incurs a transaction fee.

With Node.js 22.12 or later, run the following from this directory. For older historical state, use an archive endpoint via `ROBINHOOD_MAINNET_RPC_URL`. The public checker reads a receipt bundle and public RPC data without signing a transaction.

```sh
npm ci --ignore-scripts
npm run check
node scripts/verify-public.mjs
```
