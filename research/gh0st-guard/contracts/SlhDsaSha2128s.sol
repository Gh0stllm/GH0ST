// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Fixed-message SLH-DSA-SHA2-128s verifier for GH0ST Guard research.
/// @notice Verifies the standard FIPS 205 pure external interface, empty context,
///         over the supplied raw 32-byte message. This is not HashSLH-DSA.
/// @dev Adapted from andreysobol/quantum-smart-wallet,
///      slhsol/src/SlhDsaSha2_128s.sol (MIT). See docs/CRYPTO_PROVENANCE.md.
///      Research code; not audited. Compatible with Shanghai (no MCOPY).
contract SlhDsaSha2128s {
    /// @param publicKey Raw PK.seed (16 bytes) || PK.root (16 bytes).
    /// @param signature Standard 7,856-byte SLH-DSA-SHA2-128s signature.
    /// @return True only if the standard pure signature verifies.
    function verify(bytes32 message, bytes calldata signature, bytes32 publicKey)
        external
        view
        returns (bool)
    {
        // FIPS 205 Algorithm 24: 0x00 || toByte(context.length, 1) || context || M.
        // The context is fixed to empty; application domain separation belongs in M.
        bytes memory framed = abi.encodePacked(hex"0000", message);
        return SlhDsaSha2128sCore.verifyInternal(
            framed, signature, bytes16(publicKey), bytes16(publicKey << 128)
        );
    }
}

/// @dev NIST FIPS 205 parameters: n=16, h=63, d=7, h'=9, a=12, k=14,
///      w=16, len=35. No reduced signature-budget or alternative-hash variant.
library SlhDsaSha2128sCore {
    uint256 internal constant SIG_BYTES = 7856;

    /// @dev FIPS 205 Algorithm 20. The caller supplies the Algorithm 24 framing.
    function verifyInternal(bytes memory m, bytes calldata sig, bytes16 pkSeed, bytes16 pkRoot)
        internal
        view
        returns (bool ok)
    {
        if (sig.length != SIG_BYTES) return false;
        // H_msg: MGF1-SHA256(R || PK.seed || SHA256(R || PK.seed || PK.root || M), 30).
        // Only the first 30 bytes are used, so MGF1 requires the counter-zero block.
        bytes16 r = bytes16(sig[0:16]);
        bytes32 inner = sha256(abi.encodePacked(r, pkSeed, pkRoot, m));
        uint256 digest = uint256(sha256(abi.encodePacked(r, pkSeed, inner, uint32(0))));
        return _forsAndHypertree(sig, pkSeed, pkRoot, digest);
    }

    function _forsAndHypertree(bytes calldata sig, bytes16 pkSeed, bytes16 pkRoot, uint256 digest)
        private
        view
        returns (bool ok)
    {
        assembly ("memory-safe") {
            // The scratch prefix is PK.seed || zero[48] || ADRSc[22].
            // ADRSc offsets: layer 64; tree 65..72; type 73; keypair 74..77;
            // chain/height 78..81; hash/index 82..85; payload starts at 86.
            function th(b, len) -> v {
                if iszero(staticcall(gas(), 0x02, b, len, 0x00, 0x20)) { revert(0, 0) }
                if iszero(eq(returndatasize(), 0x20)) { revert(0, 0) }
                v := and(mload(0x00), shl(128, not(0)))
            }
            function blk(p) -> v { v := and(calldataload(p), shl(128, not(0))) }
            function set32(p, x) {
                mstore8(p, shr(24, x))
                mstore8(add(p, 1), shr(16, x))
                mstore8(add(p, 2), shr(8, x))
                mstore8(add(p, 3), x)
            }
            function setTree(b, t) {
                for { let k := 0 } lt(k, 8) { k := add(k, 1) } {
                    mstore8(add(b, add(65, k)), shr(mul(8, sub(7, k)), t))
                }
            }
            function setTypeClear(b, ty) {
                mstore8(add(b, 73), ty)
                set32(add(b, 74), 0)
                set32(add(b, 78), 0)
                set32(add(b, 82), 0)
            }
            function node2(b, bit, cur, sib) -> v {
                switch bit
                case 0 {
                    mstore(add(b, 86), cur)
                    mstore(add(b, 102), sib)
                }
                default {
                    mstore(add(b, 86), sib)
                    mstore(add(b, 102), cur)
                }
                v := th(b, 118)
            }
            // Copy exactly the 86-byte hash prefix without MCOPY (Cancun).
            // Preserve the following 10 payload bytes in the last destination word.
            function copyPrefix(dst, src) {
                mstore(dst, mload(src))
                mstore(add(dst, 32), mload(add(src, 32)))
                let tailMask := sub(shl(80, 1), 1)
                mstore(
                    add(dst, 64),
                    or(and(mload(add(src, 64)), not(tailMask)), and(mload(add(dst, 64)), tailMask))
                )
            }

            // FIPS 205 Algorithm 17: fors_pkFromSig.
            function forsPk(b, big, off, md_, leaf_) -> pk {
                setTypeClear(b, 3) // FORS_TREE
                set32(add(b, 74), leaf_)
                for { let i := 0 } lt(i, 14) { i := add(i, 1) } {
                    // base_2b consumes the message digest in big-endian bit order.
                    let idx := and(shr(sub(156, mul(12, i)), md_), 0xfff)
                    let o := add(off, mul(i, 208)) // (a + 1) * n
                    set32(add(b, 78), 0)
                    set32(add(b, 82), add(shl(12, i), idx))
                    mstore(add(b, 86), blk(o))
                    let node := th(b, 102)
                    for { let j := 0 } lt(j, 12) { j := add(j, 1) } {
                        let j1 := add(j, 1)
                        set32(add(b, 78), j1)
                        set32(add(b, 82), add(shl(sub(11, j), i), shr(j1, idx)))
                        node := node2(b, and(shr(j, idx), 1), node, blk(add(o, mul(j1, 16))))
                    }
                    mstore(add(big, add(86, mul(i, 16))), node)
                }
                setTypeClear(b, 4) // FORS_ROOTS
                set32(add(b, 74), leaf_)
                copyPrefix(big, b)
                pk := th(big, 310) // 86 + k * n
            }

            // FIPS 205 Algorithms 8 and 11: wots_pkFromSig, xmss_pkFromSig.
            function xmssPk(b, big, off, leaf_, msg) -> node {
                setTypeClear(b, 0) // WOTS_HASH
                set32(add(b, 74), leaf_)
                let csum := 0
                for { let i := 0 } lt(i, 35) { i := add(i, 1) } {
                    let dgt
                    switch lt(i, 32)
                    case 1 {
                        dgt := and(shr(sub(252, mul(4, i)), msg), 15)
                        csum := add(csum, sub(15, dgt))
                    }
                    default {
                        dgt := and(shr(sub(12, mul(4, sub(i, 32))), shl(4, csum)), 15)
                    }
                    set32(add(b, 78), i)
                    let v := blk(add(off, mul(i, 16)))
                    for { let j := dgt } lt(j, 15) { j := add(j, 1) } {
                        set32(add(b, 82), j)
                        mstore(add(b, 86), v)
                        v := th(b, 102)
                    }
                    mstore(add(big, add(86, mul(i, 16))), v)
                }
                setTypeClear(b, 1) // WOTS_PK
                set32(add(b, 74), leaf_)
                copyPrefix(big, b)
                node := th(big, 646) // 86 + len * n
                setTypeClear(b, 2) // TREE
                for { let j := 0 } lt(j, 9) { j := add(j, 1) } {
                    let j1 := add(j, 1)
                    set32(add(b, 78), j1)
                    set32(add(b, 82), shr(j1, leaf_))
                    node := node2(b, and(shr(j, leaf_), 1), node, blk(add(off, mul(add(35, j), 16))))
                }
            }

            // FIPS 205 Algorithm 20 digest split: 21 + 7 + 2 = 30 bytes.
            let md := shr(88, digest)
            let tree := and(shr(32, digest), sub(shl(54, 1), 1))
            let leaf := and(shr(16, digest), 511)
            let b := mload(0x40)
            let big := add(b, 160)
            mstore(0x40, add(big, 672))
            // Do not rely on the unused low bits of Solidity bytes16 stack values.
            mstore(b, and(pkSeed, shl(128, not(0))))
            mstore(add(b, 32), 0)
            mstore(add(b, 64), 0)
            mstore8(add(b, 64), 0)
            setTree(b, tree)
            let node := forsPk(b, big, add(sig.offset, 16), md, leaf)

            // FIPS 205 Algorithm 13: ht_verify, seven height-nine XMSS layers.
            let off := add(sig.offset, 2928) // n + k * (a + 1) * n
            for { let layer := 0 } lt(layer, 7) { layer := add(layer, 1) } {
                if layer {
                    leaf := and(tree, 511)
                    tree := shr(9, tree)
                }
                mstore8(add(b, 64), layer)
                setTree(b, tree)
                node := xmssPk(b, big, off, leaf, node)
                off := add(off, 704) // (len + h') * n
            }
            ok := eq(node, and(pkRoot, shl(128, not(0))))
        }
    }
}
