// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IMintToken {
    function mint(address recipient, uint256 amount) external;
}

interface ISlhDsaVerifier {
    function verify(bytes32 digest, bytes calldata signature, bytes32 publicKey) external view returns (bool);
}

/// @notice A single immutable authority to mint on a single token. Anyone may relay a signed mint.
contract CutoverMintController {
    struct Mint {
        address recipient;
        uint256 amount;
        uint256 nonce;
        uint256 expiry;
    }

    IMintToken public immutable token;
    address public immutable ownerECDSA;
    bytes32 public immutable pqPublicKey;
    ISlhDsaVerifier public immutable verifier;
    // Runtime keccak256 of the directly deployed Robinhood Guard SLH-DSA-SHA2-128s verifier.
    bytes32 public constant verifierCodeHash = 0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700;
    uint256 public nextNonce;
    bytes32 private constant MINT_TYPE = keccak256("Mint(address token,address recipient,uint256 amount,uint256 nonce,uint256 expiry)");
    bytes32 private constant DOMAIN_TYPE = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    uint256 private constant SECP256K1_HALF_ORDER = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    error InvalidConfiguration();
    error InvalidMint();
    error ExpiredMint();
    error IncorrectNonce();
    error InvalidECDSASignature();
    error InvalidPQSignature();
    error VerifierCodeChanged();
    event MintAuthorized(bytes32 indexed digest, address indexed recipient, uint256 amount, uint256 nonce, address indexed submitter);

    constructor(address token_, address ownerECDSA_, bytes32 pqPublicKey_, address verifier_) {
        if (token_.code.length == 0 || ownerECDSA_ == address(0) || pqPublicKey_ == bytes32(0)
            || verifier_.codehash != verifierCodeHash) revert InvalidConfiguration();
        token = IMintToken(token_);
        ownerECDSA = ownerECDSA_;
        pqPublicKey = pqPublicKey_;
        verifier = ISlhDsaVerifier(verifier_);
    }

    function mintDigest(Mint calldata m) public view returns (bytes32) {
        bytes32 domain = keccak256(abi.encode(DOMAIN_TYPE, keccak256("GH0ST Cutover"),
            keccak256("1"), block.chainid, address(this)));
        bytes32 body = keccak256(abi.encode(MINT_TYPE, address(token), m.recipient, m.amount, m.nonce, m.expiry));
        return keccak256(abi.encodePacked(hex"1901", domain, body));
    }

    function executeMint(Mint calldata m, bytes calldata ecdsaSignature, bytes calldata pqSignature) external {
        if (m.recipient == address(0) || m.amount == 0) revert InvalidMint();
        if (m.nonce != nextNonce) revert IncorrectNonce();
        if (block.timestamp > m.expiry) revert ExpiredMint();
        if (address(verifier).codehash != verifierCodeHash) revert VerifierCodeChanged();
        bytes32 digest = mintDigest(m);
        if (ecdsaSignature.length != 65) revert InvalidECDSASignature();
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly ("memory-safe") {
            r := calldataload(ecdsaSignature.offset)
            s := calldataload(add(ecdsaSignature.offset, 32))
            v := byte(0, calldataload(add(ecdsaSignature.offset, 64)))
        }
        if (uint256(s) == 0 || uint256(s) > SECP256K1_HALF_ORDER || (v != 27 && v != 28)
            || ecrecover(digest, v, r, s) != ownerECDSA) revert InvalidECDSASignature();
        if (!verifier.verify(digest, pqSignature, pqPublicKey)) revert InvalidPQSignature();

        nextNonce = m.nonce + 1;
        token.mint(m.recipient, m.amount);
        emit MintAuthorized(digest, m.recipient, m.amount, m.nonce, msg.sender);
    }
}
