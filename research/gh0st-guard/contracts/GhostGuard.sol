// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface ISlhDsaVerifier {
    function verify(bytes32 message, bytes calldata signature, bytes32 publicKey)
        external
        view
        returns (bool);
}

/// @notice Experimental, native-currency-only vault requiring classical AND SLH-DSA authorization.
/// @dev No upgrade, recovery, arbitrary execution, token approval, or key/policy update path exists.
///      This contract does not change the security assumptions of its execution/settlement chain.
///      A verifier address is a constructor trust input: deploy the reviewed verifier and compare its
///      runtime code hash before using the vault. The recorded hash detects subsequent code changes;
///      it does not prove the verifier's implementation is correct. Use test funds only.
contract GhostGuard {
    struct Payment {
        address recipient;
        uint256 amount;
        uint256 nonce;
        uint256 expiry;
    }

    bytes32 public constant PAYMENT_TYPEHASH =
        keccak256("Payment(address recipient,uint256 amount,uint256 nonce,uint256 expiry)");
    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant NAME_HASH = keccak256("GH0ST Guard");
    bytes32 private constant VERSION_HASH = keccak256("1");
    uint256 private constant SECP256K1_HALF_ORDER =
        0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    address public immutable ownerECDSA;
    bytes32 public immutable pqPublicKey;
    ISlhDsaVerifier public immutable verifier;
    bytes32 public immutable verifierCodeHash;
    uint256 public immutable perTransactionCap;
    uint256 public immutable dailyCap;

    mapping(address => bool) public allowedRecipient;
    mapping(uint256 => uint256) public dailySpent;
    uint256 public nextNonce;
    uint256 private entered = 1;

    error InvalidConfiguration();
    error InvalidRecipient();
    error InvalidAmount();
    error IncorrectNonce();
    error ExpiredPayment();
    error TransactionCapExceeded();
    error DailyCapExceeded();
    error InsufficientBalance();
    error InvalidECDSASignature();
    error InvalidPQSignature();
    error VerifierCodeChanged();
    error TransferFailed();
    error Reentrancy();

    event Deposit(address indexed sender, uint256 amount);
    event PaymentExecuted(
        bytes32 indexed digest,
        uint256 indexed nonce,
        address indexed recipient,
        uint256 amount,
        address sponsor,
        uint256 day
    );

    constructor(
        address ownerECDSA_,
        bytes32 pqPublicKey_,
        address verifier_,
        address[] memory recipients_,
        uint256 perTransactionCap_,
        uint256 dailyCap_
    ) {
        if (
            ownerECDSA_ == address(0) || pqPublicKey_ == bytes32(0) || verifier_.code.length == 0
                || recipients_.length == 0 || perTransactionCap_ == 0 || dailyCap_ < perTransactionCap_
        ) revert InvalidConfiguration();

        ownerECDSA = ownerECDSA_;
        pqPublicKey = pqPublicKey_;
        verifier = ISlhDsaVerifier(verifier_);
        verifierCodeHash = verifier_.codehash;
        perTransactionCap = perTransactionCap_;
        dailyCap = dailyCap_;

        for (uint256 i; i < recipients_.length; ++i) {
            address recipient = recipients_[i];
            if (recipient == address(0) || recipient == address(this) || allowedRecipient[recipient]) {
                revert InvalidRecipient();
            }
            allowedRecipient[recipient] = true;
        }
    }

    receive() external payable {
        emit Deposit(msg.sender, msg.value);
    }

    /// @notice Recomputes the domain so authorization is bound to the current chain and this vault.
    function domainSeparator() public view returns (bytes32) {
        return keccak256(abi.encode(DOMAIN_TYPEHASH, NAME_HASH, VERSION_HASH, block.chainid, address(this)));
    }

    /// @notice Both signing implementations authorize exactly these 32 bytes.
    /// @dev ECDSA uses normal EIP-712. SLH-DSA uses its pure external API, empty context,
    ///      with this digest as its 32-byte message. Do not EIP-191-prefix the ECDSA digest.
    function actionDigest(Payment calldata payment) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(PAYMENT_TYPEHASH, payment.recipient, payment.amount, payment.nonce, payment.expiry)
        );
        return keccak256(abi.encodePacked(hex"1901", domainSeparator(), structHash));
    }

    /// @notice Anyone may sponsor execution. Authorization never depends on the transaction sender.
    function execute(Payment calldata payment, bytes calldata ecdsaSignature, bytes calldata pqSignature)
        external
    {
        if (entered != 1) revert Reentrancy();
        entered = 2;

        if (!allowedRecipient[payment.recipient]) revert InvalidRecipient();
        if (payment.amount == 0) revert InvalidAmount();
        if (payment.nonce != nextNonce) revert IncorrectNonce();
        if (block.timestamp > payment.expiry) revert ExpiredPayment();
        if (payment.amount > perTransactionCap) revert TransactionCapExceeded();
        uint256 day = block.timestamp / 1 days;
        // Subtraction avoids overflow before comparing an adversarial amount with the fixed cap.
        if (payment.amount > dailyCap - dailySpent[day]) revert DailyCapExceeded();
        if (payment.amount > address(this).balance) revert InsufficientBalance();
        if (address(verifier).codehash != verifierCodeHash) revert VerifierCodeChanged();

        bytes32 digest = actionDigest(payment);
        if (_recover(digest, ecdsaSignature) != ownerECDSA) revert InvalidECDSASignature();
        if (!verifier.verify(digest, pqSignature, pqPublicKey)) revert InvalidPQSignature();

        // Effects precede interaction. Any failed transfer reverts nonce, budget and lock together.
        nextNonce = payment.nonce + 1;
        dailySpent[day] += payment.amount;
        (bool sent,) = payment.recipient.call{value: payment.amount}("");
        if (!sent) revert TransferFailed();

        emit PaymentExecuted(digest, payment.nonce, payment.recipient, payment.amount, msg.sender, day);
        entered = 1;
    }

    function _recover(bytes32 digest, bytes calldata signature) private pure returns (address signer) {
        if (signature.length != 65) revert InvalidECDSASignature();
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly ("memory-safe") {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }
        if (uint256(s) == 0 || uint256(s) > SECP256K1_HALF_ORDER || (v != 27 && v != 28)) {
            revert InvalidECDSASignature();
        }
        signer = ecrecover(digest, v, r, s);
        if (signer == address(0)) revert InvalidECDSASignature();
    }
}
