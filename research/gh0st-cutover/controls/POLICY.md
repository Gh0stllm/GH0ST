# Four Cutover controls

One controller accepts four kinds of approval for one immutable target. Anyone may relay a completed approval. For every action the controller verifies an EIP-712 wallet signature and an SLH-DSA-SHA2-128s signature over the same 32-byte digest. It checks the verifier's deployed bytecode hash on every call.

| Action | What the signers approve | What the target does |
| --- | --- | --- |
| Upgrade | Target, new implementation address, deployed code hash and hash of the initialization bytes | Changes the proxy implementation and runs the approved initializer atomically. |
| Mint role | Fixed role identifier, account and grant or revoke choice | Updates mint permission for exactly that account. |
| Fee | Rate in basis points and the fee recipient | Sets a transfer fee of 0–100 bps. The demo rounds each transfer's fee down to whole base units. |
| Reopen | Current incident number | Resumes transfers and minting after a pause. The fixed responder can pause immediately. |

Every approval includes a sequential nonce shared across the four actions and an expiry in Unix seconds. Execution requires the current nonce and a transaction timestamp no later than expiry. The EIP-712 domain binds the chain ID and controller address. A failed target action rolls back nonce consumption. The controller exposes neither a generic execution method nor a key-recovery method. Each new pause increments the incident number. Existing allowances remain recorded during a pause. Approvals may be changed while paused, but transfers, delegated transfers and minting cannot execute until reopening.

## ABI and integration

`typed.mjs` defines the canonical off-chain type names and field order. The domain name is `GH0ST Cutover Controls` and the version is `1`. For an upgrade, read the proposed implementation's full runtime bytecode and hash those bytes with Keccak-256. Hash the raw initializer calldata the same way, including the empty byte string when there is no initializer.

A compatible target must enforce the following entrypoints for its controller. Existing projects with different ABIs need a reviewed adapter or an integration into their own authority architecture.

| Target entrypoint | Requirement |
| --- | --- |
| `upgradeToAndCall(address,bytes)` | Restrict to the controller and preserve atomic execution of the implementation change and initialization. |
| `setMintRole(address,bool)` | Restrict to the controller. Grant or revoke only mint permission. |
| `setFee(uint16,address)` | Restrict to the controller and enforce the protocol's fee rules. |
| `pauseEpoch()`, `reopen()` | Expose the current pause incident and restrict reopening to the controller. |
| `pause()` | Restrict emergency pausing to the application's selected responder. |

The demo proxy starts with the deployer as its sole administrative authority, the chosen responder, 1,000 CUTCTRL issued to the initial holder, and no granted minters. Its bootstrap administrator calls `handoff(controller)` once. Afterward the proxy delegates ERC-20 operations to the selected implementation and exposes governance calls on the proxy itself. Both exact implementation addresses, reviewed initialization, storage layout and a snapshot of existing balances and allowances matter when approving an upgrade.

The EIP-1967 admin and implementation slots identify the demo deployment on Robinhood. Its application permission remains subject to the chain's governance and upgrade rules. A project adopting these controls must also account for other minters, separate grant authorities, external supply managers and alternative upgrade routes. Any future authorized implementation runs with the proxy's storage privileges. Both signers must review the replacement code itself, which could change how fees, roles or pause rules work. A responder can interrupt service by pausing repeatedly. The controller's signer pair, verifier and target are immutable; loss of a signing key can permanently lock governed actions.

## Reproduce

From the Cutover package, run:

```sh
node controls/compile.mjs
node controls/test.mjs
```

The isolated rehearsal uses disposable signing keys and the same hash-pinned verifier runtime as the Robinhood Guard deployment. It tests a real upgrade with preserved balances and allowance, successful grant and revocation with actual mint checks, a fee-charging transfer, an emergency pause and a two-signature reopening, alongside missing and tampered approvals. [Local results](reports/local.json)

`runtime-pins.json` records the compiler-generated code sizes, exact immutable reference locations and the full template hash for each deployed program. To check a deployment with immutable values, verify the code length, decode and cross-check its expected immutable values, zero exactly the listed fields, and compare the full Keccak-256 hash. A template match alone does not identify which keys or target the instance uses.
