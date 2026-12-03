# Official NIST SLH-DSA verification inputs

`test/vectors/nist-slh-sha2-128s.json` contains 18 selected cases from the official
NIST ACVP-Server sample `SLH-DSA-sigVer-FIPS205` vector set. These are reference
test inputs, not a NIST validation or certification of GH0ST Guard.

- Repository: https://github.com/usnistgov/ACVP-Server
- Pinned commit: `c719d09ba78c58c8a2083f0967c23fafb2e088bc`
- Pinned source: https://raw.githubusercontent.com/usnistgov/ACVP-Server/c719d09ba78c58c8a2083f0967c23fafb2e088bc/gen-val/json-files/SLH-DSA-sigVer-FIPS205/internalProjection.json
- Original source size: 30,797,642 bytes.
- Original source SHA-256: `fc63f0985992bad1e68d24a74b3eec2b82199b4a94b06ba7195b61c44ec092d0`.
- Extract SHA-256: `36c16feff794ea96a3cee8621389fb4f1bdb1230c066c905b05804d07ec73807`.

Group metadata, messages, contexts, public keys, signatures and expected results
are copied without modification. The extract omits the public reference secret
keys and signing randomness, which verification does not require. Hexadecimal
fields use the source format, without a `0x` prefix.

## Selected cases

| Group | Interface | Cases | Valid / invalid |
| --- | --- | --- | --- |
| 19 | external, pure | 253, 254, 255, 256, 258, 259, 260, 261, 263, 266 | 2 / 8 |
| 31 | internal, none | 421, 422, 425, 427, 428, 431, 432, 433 | 2 / 6 |

The selection covers valid signatures; modifications to the randomizer `R`,
FORS signature, hypertree signature or message; and signatures one byte shorter
or longer than the required 7,856 bytes. External case 261 has a 255-byte context;
case 266 has an empty context. Both are expected failures in the original data.
The two valid external cases have nonempty contexts. Production's empty-context,
32-byte-message path therefore also needs independently generated positive tests.

## Framing and scope

All cases use `SLH-DSA-SHA2-128s`, without changing parameters or replacing its
hash function. Group 20's HashSLH-DSA/prehash interface is deliberately excluded.

For group 19, the test-only `VectorVerifier.verifyExternal` passes
`0x00 || one-byte context length || context || message` to the internal verifier,
as specified by FIPS 205 Algorithm 24. It rejects contexts above 255 bytes.

For group 31, `VectorVerifier.verifyInternal` passes the vector's exact raw
message to Algorithm 20, without adding external framing. Testing only one
interface with the other interface's framing would be incorrect.

`VectorVerifier.sol` is a test adapter, not an application deployment component.
The production verifier retains its fixed 32-byte message and empty context.
