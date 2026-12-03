// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IPolicyTarget {
    function upgradeToAndCall(address implementation,bytes calldata initialization) external;
    function setMintRole(address account,bool enabled) external;
    function setFee(uint16 bps,address recipient) external;
    function pauseEpoch() external view returns (uint256);
    function reopen() external;
}

interface IControlsSlhVerifier {
    function verify(bytes32 digest,bytes calldata signature,bytes32 publicKey) external view returns (bool);
}

contract ControlsController {
    IPolicyTarget public immutable target;
    address public immutable ownerECDSA;
    bytes32 public immutable pqPublicKey;
    IControlsSlhVerifier public immutable verifier;
    bytes32 public constant verifierCodeHash=0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700;
    bytes32 public constant MINTER_ROLE=keccak256("MINTER_ROLE");
    uint16 public constant MAX_FEE_BPS=100;
    uint256 public nextNonce;
    uint256 private constant HALF_ORDER=0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;
    bytes32 private constant DOMAIN_TYPE=keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant UPGRADE_TYPE=keccak256("Upgrade(address target,address implementation,bytes32 codeHash,bytes32 initHash,uint256 nonce,uint256 expiry)");
    bytes32 private constant ROLE_TYPE=keccak256("MintRole(address target,bytes32 role,address account,bool enabled,uint256 nonce,uint256 expiry)");
    bytes32 private constant FEE_TYPE=keccak256("Fee(address target,uint16 feeBps,address recipient,uint256 nonce,uint256 expiry)");
    bytes32 private constant REOPEN_TYPE=keccak256("Reopen(address target,uint256 pauseEpoch,uint256 nonce,uint256 expiry)");

    error InvalidConfiguration();
    error IncorrectNonce();
    error Expired();
    error InvalidECDSASignature();
    error InvalidPQSignature();
    error VerifierCodeChanged();
    error CodeHashMismatch();
    error InvalidAddress();
    error FeeOutOfRange();
    error WrongPauseEpoch();
    event Authorized(bytes32 indexed digest,uint8 indexed action,uint256 indexed nonce);

    constructor(address target_,address ownerECDSA_,bytes32 pqPublicKey_,address verifier_) {
        if (target_.code.length==0 || ownerECDSA_==address(0) || pqPublicKey_==bytes32(0) ||
            verifier_.codehash!=verifierCodeHash) revert InvalidConfiguration();
        target=IPolicyTarget(target_);
        ownerECDSA=ownerECDSA_;
        pqPublicKey=pqPublicKey_;
        verifier=IControlsSlhVerifier(verifier_);
    }
    function domainSeparator() public view returns (bytes32) {
        return keccak256(abi.encode(DOMAIN_TYPE,keccak256("GH0ST Cutover Controls"),keccak256("1"),block.chainid,address(this)));
    }

    function executeUpgrade(address implementation,bytes32 codeHash,bytes calldata init,uint256 nonce,uint256 expiry,bytes calldata ecdsa,bytes calldata pq) external {
        if (implementation.code.length==0 || implementation.codehash!=codeHash || implementation==address(target)) revert CodeHashMismatch();
        bytes32 fields=keccak256(abi.encode(UPGRADE_TYPE,target,implementation,codeHash,keccak256(init),nonce,expiry));
        _authorize(fields,0,nonce,expiry,ecdsa,pq);
        target.upgradeToAndCall(implementation,init);
    }

    function executeMintRole(address account,bool enabled,uint256 nonce,uint256 expiry,bytes calldata ecdsa,bytes calldata pq) external {
        if (account==address(0)) revert InvalidAddress();
        bytes32 fields=keccak256(abi.encode(ROLE_TYPE,target,MINTER_ROLE,account,enabled,nonce,expiry));
        _authorize(fields,1,nonce,expiry,ecdsa,pq);
        target.setMintRole(account,enabled);
    }

    function executeFee(uint16 feeBps,address recipient,uint256 nonce,uint256 expiry,bytes calldata ecdsa,bytes calldata pq) external {
        if (feeBps>MAX_FEE_BPS) revert FeeOutOfRange();
        if (recipient==address(0)) revert InvalidAddress();
        bytes32 fields=keccak256(abi.encode(FEE_TYPE,target,feeBps,recipient,nonce,expiry));
        _authorize(fields,2,nonce,expiry,ecdsa,pq);
        target.setFee(feeBps,recipient);
    }

    function executeReopen(uint256 pauseEpoch,uint256 nonce,uint256 expiry,bytes calldata ecdsa,bytes calldata pq) external {
        if (pauseEpoch==0 || target.pauseEpoch()!=pauseEpoch) revert WrongPauseEpoch();
        bytes32 fields=keccak256(abi.encode(REOPEN_TYPE,target,pauseEpoch,nonce,expiry));
        _authorize(fields,3,nonce,expiry,ecdsa,pq);
        target.reopen();
    }

    function _authorize(bytes32 fields,uint8 action,uint256 nonce,uint256 expiry,bytes calldata ecdsa,bytes calldata pq) private {
        if (nonce!=nextNonce) revert IncorrectNonce();
        if (block.timestamp>expiry) revert Expired();
        if (address(verifier).codehash!=verifierCodeHash) revert VerifierCodeChanged();
        bytes32 digest=keccak256(abi.encodePacked(hex"1901",domainSeparator(),fields));
        if (ecdsa.length!=65) revert InvalidECDSASignature();
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r:=calldataload(ecdsa.offset)
            s:=calldataload(add(ecdsa.offset,32))
            v:=byte(0,calldataload(add(ecdsa.offset,64)))
        }
        if (uint256(s)==0 || uint256(s)>HALF_ORDER || (v!=27 && v!=28) ||
            ecrecover(digest,v,r,s)!=ownerECDSA) revert InvalidECDSASignature();
        if (!verifier.verify(digest,pq,pqPublicKey)) revert InvalidPQSignature();
        nextNonce=nonce+1;
        emit Authorized(digest,action,nonce);
    }
}
