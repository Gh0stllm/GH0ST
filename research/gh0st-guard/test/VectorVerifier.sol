// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SlhDsaSha2128sCore} from "../contracts/SlhDsaSha2128s.sol";

/// @dev TEST ONLY: exposes the generic core for official NIST ACVP vectors.
///      GH0ST Guard uses the narrower, fixed-message production verifier.
contract VectorVerifier {
    /// @notice FIPS 205 Algorithm 24, pure external signature interface.
    function verifyExternal(
        bytes calldata message,
        bytes calldata context,
        bytes calldata signature,
        bytes32 publicKey
    ) external view returns (bool) {
        if (context.length > 255) return false;
        bytes memory framed = abi.encodePacked(bytes1(0), bytes1(uint8(context.length)), context, message);
        return SlhDsaSha2128sCore.verifyInternal(
            framed, signature, bytes16(publicKey), bytes16(publicKey << 128)
        );
    }

    /// @notice FIPS 205 Algorithm 20; message is already the exact internal M.
    function verifyInternal(bytes calldata message, bytes calldata signature, bytes32 publicKey)
        external
        view
        returns (bool)
    {
        return SlhDsaSha2128sCore.verifyInternal(
            message, signature, bytes16(publicKey), bytes16(publicKey << 128)
        );
    }
}
