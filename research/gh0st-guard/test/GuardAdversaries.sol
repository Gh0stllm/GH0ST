// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice Local test receiver proving failed transfers roll back nonce and budget consumption.
contract RejectingReceiver {
    receive() external payable {
        revert("reject payment");
    }
}

/// @notice Local test receiver that attempts one recursive execute call and records its rejection.
contract ReentrantReceiver {
    address public guard;
    bytes public payload;
    bool public attempted;
    bool public reentrySucceeded;
    bytes4 public reentryError;

    function configure(address guard_, bytes calldata payload_) external {
        guard = guard_;
        payload = payload_;
        attempted = false;
        reentrySucceeded = false;
        reentryError = bytes4(0);
    }

    receive() external payable {
        if (!attempted) {
            attempted = true;
            (bool success, bytes memory result) = guard.call(payload);
            reentrySucceeded = success;
            if (result.length >= 4) {
                bytes4 selector;
                assembly ("memory-safe") {
                    selector := mload(add(result, 32))
                }
                reentryError = selector;
            }
        }
    }
}
