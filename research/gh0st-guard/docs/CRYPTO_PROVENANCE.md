# Cryptographic verifier provenance and scope

`contracts/SlhDsaSha2128s.sol` adapts the standalone verifier from:

- Repository: https://github.com/andreysobol/quantum-smart-wallet
- Pinned upstream commit: `868d1d11b8c24f7b787bc9db4b10bfb44743e9e6` (read on 2026-12-03).
- Source: https://github.com/andreysobol/quantum-smart-wallet/blob/868d1d11b8c24f7b787bc9db4b10bfb44743e9e6/slhsol/src/SlhDsaSha2_128s.sol
- Exact upstream source retained in `docs/upstream/SlhDsaSha2_128s.sol`; SHA-256 `c9d99fa61b97738a7eefb34894f7edda819d7325ca86b8c5bd14b0d0e9c0ba6c`.
- Upstream license: MIT, Copyright (c) 2026 Andrey Sobol. Full notice retained in `docs/upstream/quantum-smart-wallet.LICENSE`; SHA-256 `6e4cd56cb0928fbc7961c6762aa306361478091aff2cf500c61351c5129556c1`.
- The source is research/educational code and is not audited. Preserve upstream attribution and the full license when redistributing. The adapted local file is identified separately by its SHA-256 hash in the test report.

## Exact scheme

The verifier targets **SLH-DSA-SHA2-128s**, NIST FIPS 205, pure external verification with an empty context. The signed message is exactly the 32 bytes passed to the public API. The FIPS 205 external wrapper constructs `0x00 || 0x00 || message` before internal verification. This is not the separate HashSLH-DSA prehash interface.

Parameters: n=16, h=63, d=7, h'=9, a=12, k=14, w=16, WOTS len=35; public key 32 bytes; signature 7,856 bytes. Hashing uses SHA-256 at the normal EVM precompile 0x02. There is no custom PQ precompile or off-chain verification attestation.

The parameter set is not SLH-DSA-SHA2-128-24, SPHINCS- C-series, leanSPHINCS, a Keccak replacement, or a reduced signature-budget variant.

Standard: https://csrc.nist.gov/pubs/fips/205/final

## Adaptations

- A narrow `verify(bytes32 message, bytes signature, bytes32 publicKey)` API replaces the generic public-key/message/context byte arrays. The key splits into the first 16 bytes `PK.seed` and final 16 bytes `PK.root`.
- Empty-context pure-mode framing is fixed by the wrapper.
- The verifier body retains the upstream standard FORS/WOTS+/XMSS/hypertree procedure. Identifiers and explanatory comments are adapted.
- SHA-256 helper calls additionally require exactly 32 bytes of return data, so an unexpected empty or malformed precompile result cannot be interpreted as a digest.
- Assembly explicitly masks the unused low 128 bits of the Solidity `bytes16` seed/root values instead of depending on compiler cleanup of narrow stack types.
- MCOPY is replaced by three word stores. The final store copies only the remaining 22 prefix bytes and preserves the following 10 payload bytes; this gives the same 86-byte prefix copy without a Cancun-only opcode. Compile and execute against Shanghai or later. An independent compatibility decision is required before deployment to a live chain.

## Required evidence and limitations

Before treating this as a working prototype, cross-check real signatures from an independent implementation, standard test vectors, negative cases and signature/key/message mutations. Report full transaction and deployment costs separately from inner verification gas. Passing those checks is not an audit, formal verification, a FIPS implementation validation, or evidence that the chain, parent chain, bridge, transaction envelope or recovery system is post-quantum secure.

The application must bind the complete action and domain into the 32-byte message. Signatures authorize bytes; they do not establish that an AI proposal is safe or true. Hybrid authorization must use an AND rule, and alternate recovery or upgrade paths must not bypass it.
