// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {GhostGuard} from "./GhostGuard.sol";
import {SlhDsaSha2128s} from "./SlhDsaSha2128s.sol";

/// @notice Creates independent native ETH vaults that all verify post-quantum signatures
///         with the same direct, immutable verifier. The creator is the vault's ECDSA signer.
contract GhostGuardFactory {
    SlhDsaSha2128s public immutable verifier;
    mapping(address => bool) public isVault;

    event VaultCreated(address indexed owner, address indexed vault, bytes32 indexed pqPublicKey);

    constructor() {
        verifier = new SlhDsaSha2128s();
    }

    function createVault(
        bytes32 pqPublicKey,
        address[] calldata recipients,
        uint256 perTransactionCap,
        uint256 dailyCap
    ) external returns (address vault) {
        vault = address(new GhostGuard(
            msg.sender, pqPublicKey, address(verifier), recipients, perTransactionCap, dailyCap
        ));
        isVault[vault] = true;
        emit VaultCreated(msg.sender, vault, pqPublicKey);
    }
}
