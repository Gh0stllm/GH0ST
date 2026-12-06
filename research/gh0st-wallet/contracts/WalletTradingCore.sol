// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IActionSLHVerifier {
    function verify(bytes32 message, bytes calldata signature, bytes32 publicKey) external view returns (bool);
}

interface IActionERC20 {
    function balanceOf(address holder) external view returns (uint256);
    function allowance(address holder,address spender) external view returns (uint256);
    function approve(address spender,uint256 amount) external returns (bool);
    function transfer(address recipient, uint256 amount) external returns (bool);
}

interface IRHSwapRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }
    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

/// @notice A fixed-policy Robinhood account with post-quantum payments, allowances and swaps.
/// @dev Amounts are in each asset's smallest unit. Supported tokens must debit and credit
///      the exact signed amount. An account has no admin, arbitrary-call or recovery entrypoint.
abstract contract WalletTradingCore {
    struct Approval {
        address token;
        address spender;
        uint256 expectedAllowance;
        uint256 allowance;
        uint256 nonce;
        uint256 expiry;
    }
    struct Swap {
        address router;
        address tokenIn;
        address tokenOut;
        uint24 fee;
        uint256 amountIn;
        uint256 minOut;
        uint256 expectedAllowance;
        uint256 nonce;
        uint256 expiry;
    }
    address public constant swapRouter = 0xCaf681a66D020601342297493863E78C959E5cb2;
    // Verified against the public Robinhood deployment before packaging.
    bytes32 public constant swapRouterCodeHash = 0x6f36c378e272c6324c48f045182bcb54bd8ad654cf9ebd42e8893d52c4cb25dc;
    bytes32 private constant APPROVAL_TYPE = keccak256("Approval(address token,address spender,uint256 expectedAllowance,uint256 allowance,uint256 nonce,uint256 expiry)");
    bytes32 private constant SWAP_TYPE = keccak256("Swap(address router,address tokenIn,address tokenOut,uint24 fee,uint256 amountIn,uint256 minOut,uint256 expectedAllowance,uint256 nonce,uint256 expiry)");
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
    uint256 internal locked;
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
    error InvalidAction();
    error PolicyRestrictsActions();
    error AllowanceChangedSinceReview();
    error UnexpectedTokenResult();
    event AllowanceChanged(bytes32 indexed digest,uint256 indexed nonce,address indexed token,address spender,uint256 previousAllowance,uint256 allowance);
    event Swapped(bytes32 indexed digest,uint256 indexed nonce,address indexed router,address tokenIn,address tokenOut,uint256 amountIn,uint256 amountOut);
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
        if (signature.length != 7856 || !IActionSLHVerifier(verifier).verify(digest, signature, key)) revert InvalidSignature();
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
        IActionERC20 asset = IActionERC20(token);
        uint256 beforeDebit = asset.balanceOf(address(this));
        uint256 beforeCredit = asset.balanceOf(recipient);
        (bool ok, bytes memory result) = token.call(abi.encodeCall(asset.transfer, (recipient, amount)));
        if (!ok || (result.length != 0 && (result.length != 32 || !abi.decode(result,(bool))))) revert TransferFailed();
        uint256 afterDebit = asset.balanceOf(address(this));
        uint256 afterCredit = asset.balanceOf(recipient);
        if (beforeDebit < afterDebit || beforeDebit - afterDebit != amount ||
            afterCredit < beforeCredit || afterCredit - beforeCredit != amount) revert TransferFailed();
    }
    function _actionDigest(bytes32 instruction) private view returns (bytes32) {
        bytes32 domain = keccak256(abi.encode(DOMAIN_TYPE, keccak256("GH0ST Wallet"), keccak256("2"), block.chainid, address(this)));
        return keccak256(abi.encodePacked(hex"1901",domain,instruction));
    }

    function approvalDigest(Approval calldata a) public view returns (bytes32) {
        return _actionDigest(keccak256(abi.encode(APPROVAL_TYPE,a)));
    }

    function swapDigest(Swap calldata s) public view returns (bytes32) {
        return _actionDigest(keccak256(abi.encode(SWAP_TYPE,s)));
    }

    function _beginAction(address token,uint256 nonce,uint256 expiry,bytes32 digest,bytes calldata signature) internal {
        if (block.chainid != 4663) revert WrongNetwork();
        if (locked != 0) revert Reentered();
        // A standing allowance could be drawn on another day. Preserve the account's original
        // cosigner and per-asset spending policy by excluding those assets from this interface.
        if (secondPublicKey != bytes32(0) || limits[token].perDay != 0) revert PolicyRestrictsActions();
        if (nonce != nextNonce) revert IncorrectNonce();
        if (block.timestamp > expiry) revert ExpiredPayment();
        _verify(digest,signature,pqPublicKey);
        locked = 1;
        nextNonce = nonce + 1;
    }

    function _advertisesNFT(address token, bytes4 interfaceId) private view returns (bool) {
        // ERC-721 shares ERC-20's approve selector. Exclude tokens that advertise NFT controls.
        (bool ok,bytes memory result) = token.staticcall{gas: 30_000}(abi.encodeWithSelector(bytes4(0x01ffc9a7),interfaceId));
        return ok && result.length == 32 && bytes32(result) == bytes32(uint256(1));
    }

    function _assertActionToken(address token) private view {
        if (token.code.length == 0 || _advertisesNFT(token,0x80ac58cd) || _advertisesNFT(token,0xd9b67a26)) revert InvalidAction();
    }

    function _setAllowance(address token,address spender,uint256 amount) internal {
        (bool ok, bytes memory result) = token.call(abi.encodeCall(IActionERC20.approve,(spender,amount)));
        if (!ok || (result.length != 0 && (result.length != 32 || !abi.decode(result,(bool))))) revert UnexpectedTokenResult();
        if (IActionERC20(token).allowance(address(this),spender) != amount) revert UnexpectedTokenResult();
    }

    function _replaceAllowance(address token,address spender,uint256 expected,uint256 amount) private {
        if (IActionERC20(token).allowance(address(this),spender) != expected) revert AllowanceChangedSinceReview();
        if (expected != 0 && expected != amount) _setAllowance(token,spender,0);
        if (amount != 0 && expected != amount) _setAllowance(token,spender,amount);
    }

    function executeApproval(Approval calldata a,bytes calldata signature) external {
        _assertActionToken(a.token);
        if (a.spender == address(0) || a.spender == address(this) ||
            (a.allowance == type(uint256).max && a.spender != 0x000000000022D473030F116dDEE9F6B43aC78BA3)) revert InvalidAction();
        bytes32 digest = approvalDigest(a);
        _beginAction(a.token,a.nonce,a.expiry,digest,signature);
        uint256 balance = IActionERC20(a.token).balanceOf(address(this));
        _replaceAllowance(a.token,a.spender,a.expectedAllowance,a.allowance);
        if (IActionERC20(a.token).balanceOf(address(this)) != balance) revert UnexpectedTokenResult();
        locked = 0;
        emit AllowanceChanged(digest,a.nonce,a.token,a.spender,a.expectedAllowance,a.allowance);
    }

    function executeSwap(Swap calldata s,bytes calldata signature) external {
        if (s.router != swapRouter || s.router.codehash != swapRouterCodeHash ||
            s.tokenIn == s.tokenOut ||
            s.amountIn == 0 || s.amountIn == type(uint256).max || s.minOut == 0 || s.fee >= 1_000_000) revert InvalidAction();
        _assertActionToken(s.tokenIn);
        _assertActionToken(s.tokenOut);
        bytes32 digest = swapDigest(s);
        _beginAction(s.tokenIn,s.nonce,s.expiry,digest,signature);
        uint256 inputBefore = IActionERC20(s.tokenIn).balanceOf(address(this));
        uint256 outputBefore = IActionERC20(s.tokenOut).balanceOf(address(this));
        _replaceAllowance(s.tokenIn,s.router,s.expectedAllowance,s.amountIn);
        uint256 reported = IRHSwapRouter02(s.router).exactInputSingle(
            IRHSwapRouter02.ExactInputSingleParams(s.tokenIn,s.tokenOut,s.fee,address(this),s.amountIn,s.minOut,0)
        );
        if (IActionERC20(s.tokenIn).allowance(address(this),s.router) != 0) _setAllowance(s.tokenIn,s.router,0);
        uint256 inputAfter = IActionERC20(s.tokenIn).balanceOf(address(this));
        uint256 outputAfter = IActionERC20(s.tokenOut).balanceOf(address(this));
        if (inputAfter > inputBefore || inputBefore-inputAfter != s.amountIn || outputAfter < outputBefore ||
            outputAfter-outputBefore < s.minOut || outputAfter-outputBefore != reported) revert UnexpectedTokenResult();
        locked = 0;
        emit Swapped(digest,s.nonce,s.router,s.tokenIn,s.tokenOut,s.amountIn,reported);
    }
}
