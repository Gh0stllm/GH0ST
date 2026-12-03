# GH0ST Guard research threat model

## Protected operation

A native-currency payment out of this particular vault. An untrusted proposer or relayer may choose calldata, copy public signatures, submit late or repeatedly, and control an allowlisted receiving contract. The vault assumes the execution chain runs its bytecode correctly. It does not confer special trust on an agent, relayer, sponsor or model output.

The intended checks are recipient allowlisting, amount limits, available balance, current sequential nonce, inclusive expiry, current chain/vault binding, canonical ECDSA authorisation, and standard SLH-DSA-SHA2-128s authorisation of the identical digest. The verifier is pinned by address and deployment-time runtime code hash. The actual reviewed verifier must be chosen correctly at construction.

## Security properties exercised locally

1. Conventional authorisation alone is insufficient; PQ authorisation alone is insufficient.
2. Altered messages, signature components, public keys, domains and signature lengths are rejected in the covered test cases.
3. A request cannot execute twice. Failed transactions preserve the next nonce, vault/recipient balances and budget.
4. Successful payments consume the correct nonce and daily budget, transfer the exact amount and identify the sponsor in the event.
5. Disallowed recipients, zero payments, over-cap payments, expired requests and insufficient vault balances fail.
6. Receiving contracts cannot reenter `execute`; a rejected transfer rolls back all state changes.
7. There is no secondary owner-withdrawal, upgrade, recovery, arbitrary-call or policy-change entry point.

These are tested properties, **not formally proved properties**. The current tests cover selected NIST reference cases and independent-generated keys/messages; they are not exhaustive cryptanalysis, an audit or a certification. An external security review and more systematic stateful fuzzing are deployment gates.

## Remaining assumptions and exclusions

- SLH-DSA and its SHA-256 primitive, the EIP-712 digest's Keccak-256 hashing, both implementations, compiler and EVM precompiles behave as expected.
- The two signing keys are not both compromised. If both sign a malicious payment, the fixed policy is the remaining application-level limit. Shared-device compromise can defeat the practical independence of keys. The local helper handles both keys in one process; separate production custody is not implemented.
- The verifier must be the exact direct reviewed implementation. A matching proxy runtime hash would not freeze its implementation or storage-dependent behaviour; the constructor's code-hash pin is not sufficient evidence by itself.
- Agent instructions, intent classification and real-world payment correctness are not proven by a signature. A valid recipient can forward or misuse money after receipt.
- Immutable key loss can strand funds. The prototype has no recovery or emergency withdrawal. Constructor errors are permanent; public deployment needs independently reviewed parameters.
- The UTC-day budget is not a rolling window. Up to two daily allowances may execute around a midnight boundary. The chain supplies timestamps and transaction ordering.
- A sponsor can withhold service; copied requests can be front-run by another sponsor but still pay only the signed recipient/amount. The application does not promise censorship resistance, liveness, finality or private transaction contents.
- Relayer accounts, recipient EOAs, RPCs, operating systems and key custody are outside this vault's PQ authorisation boundary.
- Conventional transaction signatures, parent-chain consensus, bridge controls, chain administrators and upgrade systems remain separate. A quantum adversary able to compromise those layers can undermine application execution or settled assets.
- Native funds forcibly sent to the vault do not create a bypass: outgoing value still uses `execute`. Tokens sent to it have no supported withdrawal path and can be trapped.
- Both the copied public-key material and signature are public. This is authorisation, not encryption or confidentiality.
- The SHA-256 verifier is an unaudited research implementation. Passing official vector samples does not make it FIPS validated. No "AI-proof" or whole-chain quantum-security claim is justified.

## Remaining review work

The Robinhood release adds a public factory that creates the exact verifier in its constructor, shares it across vaults, and binds each new vault to its creator. The public mainnet RPC has simulated a complete signed payment with temporary vault state. Independent review of the verifier, payment invariants and production signing environment remains outstanding. There is no key recovery.
