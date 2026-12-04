// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IDevBurnToken {
    function allowance(address owner, address spender) external view returns (uint256);
    function balanceOf(address account) external view returns (uint256);
    function totalSupply() external view returns (uint256);
    function burnFrom(address owner, uint256 amount) external;
}
interface IDevBurnVerifier {
    function verify(bytes32 digest, bytes calldata signature, bytes32 publicKey) external view returns (bool);
}

/// @notice One expiring authorization for one native GH0ST supply burn from the dev wallet.
contract GhostDevBurn {
    address public constant owner = 0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6;
    address public constant token = 0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559;
    address public constant verifier = 0x891B273174f1F29653841Ff209111227cc3b7d72;
    bytes32 constant tokenHash = 0x7c38fa1b069b5e677034bab6219dd2f519f219f7637910131d9a0f58a05ae164;
    bytes32 constant verifierHash = 0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700;
    bytes32 constant purpose = keccak256("GH0ST exact supply burn v1");
    uint256 public amount;
    uint256 public expiry;
    bytes32 public publicKey;
    bool public burned;
    event SupplyBurned(bytes32 indexed digest, address indexed source, uint256 amount);

    constructor(address expected, uint256 qty, uint256 until, bytes32 key) {
        require(block.chainid == 4663 && msg.sender == owner && address(this) == expected, "wrong installation");
        require(qty > 0 && key != 0 && block.timestamp < until && until <= block.timestamp + 1 days, "invalid intent");
        checkCode();
        amount = qty;
        expiry = until;
        publicKey = key;
    }

    function checkCode() private view {
        require(token.codehash == tokenHash && verifier.codehash == verifierHash, "dependency changed");
    }

    function digest() public view returns (bytes32) {
        return keccak256(abi.encode(purpose, block.chainid, address(this), owner, token, verifier, amount, expiry, publicKey));
    }

    function burn(bytes calldata signature) external {
        require(block.chainid == 4663 && msg.sender == owner && !burned && block.timestamp <= expiry, "not executable");
        checkCode();
        bytes32 intent = digest();
        require(signature.length == 7856 && IDevBurnVerifier(verifier).verify(intent, signature, publicKey), "invalid PQ signature");
        IDevBurnToken asset = IDevBurnToken(token);
        require(asset.allowance(owner,address(this)) == amount, "exact allowance required");
        uint256 beforeBalance = asset.balanceOf(owner);
        uint256 beforeSupply = asset.totalSupply();
        burned = true;
        asset.burnFrom(owner, amount);
        require(asset.balanceOf(owner) == beforeBalance - amount && asset.totalSupply() == beforeSupply - amount &&
                asset.allowance(owner,address(this)) == 0, "burn accounting failed");
        emit SupplyBurned(intent, owner, amount);
    }
}
