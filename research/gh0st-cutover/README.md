# GH0ST Cutover

Cutover demonstrates a mint-authority handoff on Robinhood Chain (4663). One demonstration token keeps its address while its only minting permission moves from a wallet to a controller. Each subsequent mint through the controller needs both EIP-712 ECDSA and SLH-DSA-SHA2-128s approval of the same instruction.

## Four administrative controls

Projects can start with their existing token in the [setup wizard](https://gh0st.fyi/cutover/#setup). It checks which permissions fit, pairs two project-owned keys and gives the current administrator separate reviews for deployment and handoff. The [setup guide](setup/README.md) describes the supported token families, recovery and how to authorize the first mint.

Open [Cutover controls](https://gh0st.fyi/cutover/#controls) to prepare an upgrade, grant or remove the mint role, change the transfer fee and recipient, or pause and reopen a compatible project. A draft can be exported for separate signers. The page can check the controller, simulate the exact transaction, then present it to an EVM wallet for review. The fee ceiling is 1%. The emergency responder can pause immediately, and reopening is bound to a specific pause cycle.

Robinhood mainnet recorded [22 transactions](controls/reports/mainnet-proof.json) for the [CUTCTRL demonstration token](https://robin.etherscan.io/address/0xD3eB516155D9c3896025A2f8c00190dCb3334BE9). Its [controller](https://robin.etherscan.io/address/0x2D12460A20e1597c2F8E87e26cB1d6576200795d) verified five approvals signed with both ECDSA and SLH-DSA. Six deliberately unauthorized or paused operations reverted.

| Control | What happened on Robinhood |
| --- | --- |
| Upgrade | [V2 went live at the same token address](https://robin.etherscan.io/tx/0x9fe5e3d3946c95a950185c7e73f2d4779586b025472cba5fcd520ebce19df94e). Balances, total supply and an existing allowance carried over. |
| Mint role | A [role grant](https://robin.etherscan.io/tx/0x84f3ab3bd6a14f46bb4894bcdd346a0e8444619f6fc3846ff143f2de01fb2760) enabled a mint of one CUTCTRL. After revocation, [another mint reverted](https://robin.etherscan.io/tx/0x5de88861b5c27a5dc5a5ea27488caf38133265985831ca0773fda1f6ffe05dc7). |
| Transfer fee | After a 0.5% fee was approved, a [transfer of 100 CUTCTRL](https://robin.etherscan.io/tx/0xd0d8043ce9254a5848454a4ceb56a1dc98842d2ac00df6d6f05d7e734c7dd886) delivered 99.5 to the recipient and 0.5 to the fee wallet. |
| Emergency | A responder paused the token and a transfer reverted. Both keys [approved reopening](https://robin.etherscan.io/tx/0x36eed82d69c698214142e7600493cc1868849fabef95f8c6347c480b79fd7316), after which [a transfer succeeded](https://robin.etherscan.io/tx/0xf7dbb597215c1d651c18ade3e15237581403501090eb853f5b817afd6db3da57). |

The full run used **10,181,914 gas** and paid **0.000205244592472 ETH** in fees. The [refund](https://robin.etherscan.io/tx/0x289daed1561351bac17591339d4860d28301a7c35039bf515a6a59e8e31b27e1) returned 0.000363306113301 ETH to the funding wallet. For this demonstration both signing keys were held on one machine. Projects can use separate key custody with the [operator instructions](controls/OPERATORS.md). Existing projects need a compatible authority interface or a reviewed adapter. See the [policy contracts](controls/contracts), [local checks](controls/reports/local.json) and [Robinhood gas review](controls/reports/mainnet-gas-review.json).

## What to look for

1. The original minter creates a demonstration unit.
2. That same wallet transfers the sole minting permission to the controller.
3. It submits the original mint call again. A mined failed receipt, the decoded authorization error and unchanged token state establish the rejection.
4. The operator and the independent post-quantum key authorize the same recipient and amount. The controller submits the mint to the original token. The new balance and supply establish the result.

The project uses a dedicated demonstration token, a disposable operator and the [existing Guard signature verifier](https://repo.sourcify.dev/4663/0x891B273174f1F29653841Ff209111227cc3b7d72). The original operator and the recipients receive demonstration units only. No authority over the GH0ST platform token is involved.

## Integration scope

### Token checker

The read-only checker accepts a Robinhood mainnet address. It reports the mint authority, the authority that can grant that permission again, and possible upgrade paths. Each check is tied to a block. Known implementations are recognized by runtime code. For other contracts, getter responses, role memberships and proxy storage are evidence for a review. An unrecognized permission model stays unresolved.

Open the [token checker](https://gh0st.fyi/cutover/#checker) and paste an address or select an example. The browser queries public Robinhood providers. No wallet connection or network fee is required.

- **CUTDEMO** demonstrates a sole minter that verifies both signatures. The checker compares both deployed programs and confirms that the controller points to the requested token.
- **CUTCTRL** demonstrates a two-key controller for upgrades, mint-role changes, fees and reopening. The checker verifies recognized code and controller bindings at the selected block. It reports the named signer's mint-role membership separately from the full membership list, which this contract does not enumerate.
- **$GH0ST** uses the verified Pons launcher implementation. Only the documented immutable address operands may vary for a template match. This code can burn tokens after deployment but cannot mint more.
- **USDG** demonstrates an external supply-control contract and a separately authorized implementation upgrade. The specialized findings require the matching proxy and implementation. The checker reads the policy addresses at the selected block. [Robinhood token directory](https://docs.robinhood.com/chain/contracts/)
- **Other contracts** are checked for minter, ownership and role signals, ERC-1967 implementation, admin and beacon slots, and the standard minimal proxy. Listed members are checked with `hasRole`. The checker bounds member enumeration and treats indexed grants as candidates. An empty proxy slot or an unrecognized mint interface cannot rule out custom code.

The [live check results](reports/checker-mainnet.json) include block hashes and the addresses returned for each example. To reproduce the checks from this directory, run `node --test test/authority*.test.mjs` and `node scripts/check-live-authority.mjs`. The latter reads the current chain and will flag changes to the example tokens.

The token needs a transferable minting role. A third-party token may have other minters, a role administrator, a proxy or an upgrade path. Those authorities must be inspected for that token individually. The demonstration controller authorizes minting on a single token. Its policy includes the chain, controller, token, recipient, amount, sequential nonce and expiry.

The operator still supplies the ECDSA half of the new policy. Its wallet alone loses the power to mint. This demonstration uses two different signing keys on the release machine. A production integration should place them under independent custody. This immutable controller has no recovery, key rotation, role handback or proxy upgrade mechanism.

## Inspect the evidence

### Robinhood mainnet

The [CUTDEMO token](https://robin.etherscan.io/address/0xbE1952466e8778A84804531D0D3e944F3A69CC71) kept the same address through all four steps. The new [mint controller](https://robin.etherscan.io/address/0x15261FCEB1ac565d0b4782f010eafa22e1507a59) holds its sole mint role.

| Confirmed transaction | Receipt status | Gas used |
| --- | --- | ---: |
| [Original wallet mints one CUTDEMO](https://robin.etherscan.io/tx/0xd5ddb890868b61d458f353c1caa6ed1b511932df8df4bb8b07782b2a64f837be) | Succeeded | 72,794 |
| [Original wallet hands off the mint role](https://robin.etherscan.io/tx/0xa2a81776606027f5c29a8bf0d24193caec0238112289b876efdd075a24064c2d) | Succeeded | 30,482 |
| [Original wallet repeats the same mint](https://robin.etherscan.io/tx/0x2d6d0539eabf87a0401acbca57e96aadbdb684bc05c113f53ea657569caa5f5b) | Reverted | 26,574 |
| [Controller mints one CUTDEMO with both signatures](https://robin.etherscan.io/tx/0xa87dd88bc1878cf06f7742496e5c025c3119b003bd6342f579adfbd59b4c6cc0) | Succeeded | 1,503,708 |

The [public viewer](https://gh0st.fyi/cutover/) and [receipt bundle](reports/mainnet-proof.json) trace the same recipient balance from zero to one, through the rejected mint, then to two CUTDEMO. The independent checker verified all eight receipts, both signatures, the role error and the supply as recorded at each block. Both contracts also matched the compiled runtime at their [deployment blocks](reports/mainnet-bytecode-verification.json).

The full run used 2,651,225 gas and paid 0.000053152081864 ETH in fees. The [refund](https://robin.etherscan.io/tx/0x290102269e33b52a0ce385debb295a0c507a377bd7d91197b10e9d28e234de43) returned 0.000074803415874 ETH to the funding wallet. The dedicated wallet retained 0.00000004889325 ETH, leaving the funding wallet with a net debit of 0.000053200975114 ETH.

The [local rehearsal](reports/local-rehearsal.json) covers 22 checks. The [mainnet gas review](reports/mainnet-gas-review.json) separates Robinhood estimates from the local gas measurement for the deliberately reverted call. That failed call still incurs a transaction fee.

With Node.js 22.12 or later, run the following from this directory. For older historical state, use an archive endpoint via `ROBINHOOD_MAINNET_RPC_URL`. The public checker reads a receipt bundle and public RPC data without signing a transaction.

```sh
npm ci --ignore-scripts
npm run check
node scripts/verify-public.mjs
```
