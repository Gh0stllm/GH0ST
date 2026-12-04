// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IWalletSLHVerifier {
    function verify(bytes32 message, bytes calldata signature, bytes32 publicKey) external view returns (bool);
}

interface IWalletERC20 {
    function balanceOf(address holder) external view returns (uint256);
    function transfer(address recipient, uint256 amount) external returns (bool);
}

/// @notice A fixed-policy payment account. Any relayer can submit the exact signed payment.
/// @dev Amounts are in each asset's smallest unit. Supported tokens must debit and credit
///      the exact signed amount. An account has no admin, arbitrary-call or recovery entrypoint.
contract GhostWallet {
    struct Payment {
        address token;
        address recipient;
        uint256 amount;
        uint256 nonce;
        uint256 expiry;
    }
    struct AssetPolicy {
        address token;
        uint256 perPayment;
        uint256 perDay;
    }
    struct Limits {
        uint256 perPayment;
        uint256 perDay;
    }

    bytes32 public constant verifierCodeHash = 0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700;
    bytes32 private constant DOMAIN_TYPE = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant PAYMENT_TYPE = keccak256("Payment(address token,address recipient,uint256 amount,uint256 nonce,uint256 expiry)");
    address public immutable verifier;
    bytes32 public immutable pqPublicKey;
    bytes32 public immutable secondPublicKey;
    uint256 public immutable nativeCosignThreshold;

    uint256 public nextNonce;
    uint256 private locked;
    mapping(address => Limits) public limits;
    mapping(address => mapping(uint256 => uint256)) public spent;

    error InvalidConfiguration();
    error WrongNetwork();
    error InvalidPayment();
    error IncorrectNonce();
    error ExpiredPayment();
    error InvalidSignature();
    error SecondSignatureRequired();
    error UnexpectedSecondSignature();
    error VerifierCodeChanged();
    error SpendingLimitExceeded();
    error TransferFailed();
    error Reentered();
    event Deposited(address indexed sender, uint256 amount);
    event AssetLimits(address indexed asset, uint256 perPayment, uint256 perDay);
    event Paid(bytes32 indexed digest, uint256 indexed nonce, address indexed token, address recipient, uint256 amount);

    constructor(address verifier_, bytes32 primary_, bytes32 second_, uint256 nativeCosignThreshold_, AssetPolicy[] memory policies) {
        if (block.chainid != 4663) revert WrongNetwork();
        if (verifier_.codehash != verifierCodeHash || primary_ == bytes32(0) || second_ == primary_ ||
            ((second_ == bytes32(0)) != (nativeCosignThreshold_ == 0))) revert InvalidConfiguration();
        verifier = verifier_;
        pqPublicKey = primary_;
        secondPublicKey = second_;
        nativeCosignThreshold = nativeCosignThreshold_;
        for (uint256 i = 0; i < policies.length; ++i) {
            AssetPolicy memory policy = policies[i];
            if (policy.perPayment == 0 || policy.perDay < policy.perPayment || limits[policy.token].perDay != 0)
                revert InvalidConfiguration();
            limits[policy.token] = Limits(policy.perPayment, policy.perDay);
            emit AssetLimits(policy.token, policy.perPayment, policy.perDay);
        }
    }

    receive() external payable { emit Deposited(msg.sender, msg.value); }

    function paymentDigest(Payment calldata p) public view returns (bytes32) {
        bytes32 domain = keccak256(abi.encode(DOMAIN_TYPE, keccak256("GH0ST Wallet"), keccak256("1"), block.chainid, address(this)));
        bytes32 instruction = keccak256(abi.encode(PAYMENT_TYPE, p.token, p.recipient, p.amount, p.nonce, p.expiry));
        return keccak256(abi.encodePacked(hex"1901", domain, instruction));
    }

    /// @notice With a second key configured, all token sends and native sends at/above the threshold require it.
    function requiresSecondKey(address asset, uint256 amount) public view returns (bool) {
        return secondPublicKey != bytes32(0) && (asset != address(0) || amount >= nativeCosignThreshold);
    }

    function executePayment(Payment calldata p, bytes calldata signature) external {
        if (requiresSecondKey(p.token, p.amount)) revert SecondSignatureRequired();
        _execute(p, signature);
    }

    function executeCoSignedPayment(Payment calldata p, bytes calldata primarySignature, bytes calldata secondSignature) external {
        if (!requiresSecondKey(p.token, p.amount)) revert UnexpectedSecondSignature();
        _verify(paymentDigest(p), secondSignature, secondPublicKey);
        _execute(p, primarySignature);
    }

    function _verify(bytes32 digest, bytes calldata signature, bytes32 key) private view {
        if (verifier.codehash != verifierCodeHash) revert VerifierCodeChanged();
        if (signature.length != 7856 || !IWalletSLHVerifier(verifier).verify(digest, signature, key)) revert InvalidSignature();
    }

    function _execute(Payment calldata p, bytes calldata signature) private {
        if (block.chainid != 4663) revert WrongNetwork();
        if (locked != 0) revert Reentered();
        if (p.recipient == address(0) || p.recipient == address(this) || p.amount == 0) revert InvalidPayment();
        if (p.nonce != nextNonce) revert IncorrectNonce();
        if (block.timestamp > p.expiry) revert ExpiredPayment();
        Limits memory cap = limits[p.token];
        uint256 day = block.timestamp / 1 days;
        if (cap.perDay != 0 && (p.amount > cap.perPayment || p.amount > cap.perDay - spent[p.token][day])) revert SpendingLimitExceeded();
        bytes32 digest = paymentDigest(p);
        _verify(digest, signature, pqPublicKey);

        locked = 1;
        nextNonce = p.nonce + 1;
        if (cap.perDay != 0) spent[p.token][day] += p.amount;
        if (p.token == address(0)) {
            (bool ok,) = p.recipient.call{value: p.amount}("");
            if (!ok) revert TransferFailed();
        } else {
            _transferExact(p.token, p.recipient, p.amount);
        }
        locked = 0;
        emit Paid(digest, p.nonce, p.token, p.recipient, p.amount);
    }

    function _transferExact(address token, address recipient, uint256 amount) private {
        IWalletERC20 asset = IWalletERC20(token);
        uint256 beforeDebit = asset.balanceOf(address(this));
        uint256 beforeCredit = asset.balanceOf(recipient);
        (bool ok, bytes memory result) = token.call(abi.encodeCall(asset.transfer, (recipient, amount)));
        if (!ok || (result.length != 0 && (result.length != 32 || !abi.decode(result,(bool))))) revert TransferFailed();
        uint256 afterDebit = asset.balanceOf(address(this));
        uint256 afterCredit = asset.balanceOf(recipient);
        if (beforeDebit < afterDebit || beforeDebit - afterDebit != amount ||
            afterCredit < beforeCredit || afterCredit - beforeCredit != amount) revert TransferFailed();
    }
}
