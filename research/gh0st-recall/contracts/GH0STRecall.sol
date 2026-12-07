// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Issues four synthetic payments under one rule and holds enough native currency to settle an appeal.
/// @dev The deployer supplies the fixture. All amounts use native currency in wei.
contract GH0STRecall {
    uint8 private constant RECEIPT_COUNT = 4;
    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant NAME_HASH = keccak256("GH0ST Recall");
    bytes32 private constant VERSION_HASH = keccak256("1");
    bytes32 private constant APPEAL_TYPEHASH = keccak256("Appeal(uint8 receiptIndex)");
    uint256 private constant MAX_SIGNATURE_S =
        0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    address[4] public wallets;
    uint256[4] public units;
    uint256[4] public originallyPaid;
    uint256 public immutable agreedRate;
    uint256 public immutable totalRestitution;

    uint256[4] public corrected;
    bool public settled;

    event OriginalPaid(uint8 indexed receiptIndex, address indexed wallet, uint256 amount);
    event AppealAccepted(uint8 indexed receiptIndex, address indexed appellant);
    event RestitutionPaid(uint8 indexed receiptIndex, address indexed wallet, uint256 amount);
    event RecallSettled(uint256 total);

    error InvalidWallet();
    error InvalidFixture();
    error IncorrectFunding(uint256 required, uint256 supplied);
    error InvalidReceipt();
    error InvalidSignature();
    error NoShortfall();
    error AlreadySettled();
    error PaymentFailed(uint8 receiptIndex);

    constructor(
        address[4] memory wallets_,
        uint256[4] memory units_,
        uint256[4] memory originallyPaid_,
        uint256 agreedRate_
    ) payable {
        if (agreedRate_ == 0) revert InvalidFixture();

        uint256 totalEarned;
        uint256 totalShortfall;
        uint8 affected;
        for (uint8 i; i < RECEIPT_COUNT; ++i) {
            address wallet = wallets_[i];
            if (wallet == address(0) || wallet == address(this)) revert InvalidWallet();
            for (uint8 j; j < i; ++j) {
                if (wallet == wallets_[j]) revert InvalidWallet();
            }

            uint256 earned = units_[i] * agreedRate_;
            if (earned == 0 || originallyPaid_[i] > earned) revert InvalidFixture();
            uint256 difference = earned - originallyPaid_[i];
            if (difference > 0) ++affected;
            totalEarned += earned;
            totalShortfall += difference;
        }
        if (affected != 3) revert InvalidFixture();
        if (msg.value != totalEarned) revert IncorrectFunding(totalEarned, msg.value);

        wallets = wallets_;
        units = units_;
        originallyPaid = originallyPaid_;
        agreedRate = agreedRate_;
        totalRestitution = totalShortfall;

        for (uint8 i; i < RECEIPT_COUNT; ++i) {
            _pay(i, wallets_[i], originallyPaid_[i]);
            emit OriginalPaid(i, wallets_[i], originallyPaid_[i]);
        }
    }

    /// @notice Historical payment discrepancy. This value is preserved after settlement.
    function shortfall(uint8 receiptIndex) public view returns (uint256) {
        if (receiptIndex >= RECEIPT_COUNT) revert InvalidReceipt();
        return units[receiptIndex] * agreedRate - originallyPaid[receiptIndex];
    }

    /// @notice EIP-712 digest signed by the wallet associated with the selected receipt.
    function appealDigest(uint8 receiptIndex) public view returns (bytes32) {
        if (receiptIndex >= RECEIPT_COUNT) revert InvalidReceipt();
        bytes32 domain = keccak256(abi.encode(DOMAIN_TYPEHASH, NAME_HASH, VERSION_HASH, block.chainid, address(this)));
        bytes32 appealHash = keccak256(abi.encode(APPEAL_TYPEHASH, receiptIndex));
        return keccak256(abi.encodePacked(hex"1901", domain, appealHash));
    }

    /// @notice Any relayer can submit the owner's signature and pay gas for settlement of the whole cohort.
    function appeal(uint8 receiptIndex, bytes calldata signature) external {
        if (settled) revert AlreadySettled();
        bytes32 digest = appealDigest(receiptIndex);
        address appellant = wallets[receiptIndex];
        if (signature.length != 65) revert InvalidSignature();
        bytes32 r = bytes32(signature[:32]);
        bytes32 s = bytes32(signature[32:64]);
        uint8 v = uint8(signature[64]);
        if ((v != 27 && v != 28) || uint256(s) > MAX_SIGNATURE_S || ecrecover(digest, v, r, s) != appellant) {
            revert InvalidSignature();
        }
        if (shortfall(receiptIndex) == 0) revert NoShortfall();

        settled = true;
        for (uint8 i; i < RECEIPT_COUNT; ++i) {
            uint256 amount = shortfall(i);
            if (amount != 0) corrected[i] = amount;
        }

        emit AppealAccepted(receiptIndex, appellant);
        for (uint8 i; i < RECEIPT_COUNT; ++i) {
            uint256 amount = corrected[i];
            if (amount == 0) continue;
            address wallet = wallets[i];
            _pay(i, wallet, amount);
            emit RestitutionPaid(i, wallet, amount);
        }
        emit RecallSettled(totalRestitution);
    }

    function _pay(uint8 receiptIndex, address wallet, uint256 amount) private {
        (bool sent, ) = payable(wallet).call{value: amount}("");
        if (!sent) revert PaymentFailed(receiptIndex);
    }
}
