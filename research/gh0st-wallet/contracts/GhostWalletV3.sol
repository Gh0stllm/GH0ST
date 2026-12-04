// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IActionERC20, IRHSwapRouter02, IActionSLHVerifier} from "./GhostWalletV2.sol";

interface IWalletEntry07 {
    function withdrawTo(address payable to, uint256 amount) external;
}

struct WalletOp07 {
    address sender;
    uint256 nonce;
    bytes initCode;
    bytes callData;
    bytes32 accountGasLimits;
    uint256 preVerificationGas;
    bytes32 gasFees;
    bytes paymasterAndData;
    bytes signature;
}

/// Single-signer Robinhood account. EntryPoint v0.7 owns nonce handling, fee accounting and replay checks.
contract GhostWalletV3 {
    address public constant entryPoint = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    address public constant verifier = 0x891B273174f1F29653841Ff209111227cc3b7d72;
    address public constant router = 0xCaf681a66D020601342297493863E78C959E5cb2;
    bytes32 public immutable pqPublicKey;
    bytes32 constant EP_HASH = 0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    bytes32 constant SLH_HASH = 0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700;
    bytes32 constant ROUTER_HASH = 0x6f36c378e272c6324c48f045182bcb54bd8ad654cf9ebd42e8893d52c4cb25dc;

    constructor(bytes32 key) {
        require(block.chainid == 4663 && entryPoint.codehash == EP_HASH && verifier.codehash == SLH_HASH && key != 0);
        pqPublicKey = key;
    }
    modifier fromEntry() {
        require(block.chainid == 4663 && msg.sender == entryPoint && entryPoint.codehash == EP_HASH);
        _;
    }
    receive() external payable {}

    function validateUserOp(WalletOp07 calldata op, bytes32 digest, uint256 missing) external fromEntry returns (uint256) {
        if (op.sender != address(this) || op.paymasterAndData.length != 0 || op.signature.length != 7856 || op.callData.length < 36) return 1;
        bytes4 selector = bytes4(op.callData[:4]);
        bool payment = selector == this.pay.selector && op.callData.length == 132;
        bool approval = selector == this.setAllowance.selector && op.callData.length == 164;
        bool trade = selector == this.swap.selector && op.callData.length == 228;
        if (!(payment || approval || trade)) return 1;
        uint256 expiry = uint256(bytes32(op.callData[op.callData.length-32:]));
        if (expiry == 0 || expiry > type(uint48).max || verifier.codehash != SLH_HASH) return 1;
        if (!IActionSLHVerifier(verifier).verify(digest, op.signature, pqPublicKey)) return 1;
        if (missing != 0) { (bool ok,) = payable(entryPoint).call{value:missing}(""); require(ok); }
        return expiry << 160;
    }

    function pay(address token,address payable to,uint256 amount,uint48 expiry) external fromEntry {
        require(block.timestamp <= expiry && to != address(0) && to != address(this) && amount > 0);
        if (token == address(0)) {
            if (address(this).balance < amount)
                IWalletEntry07(entryPoint).withdrawTo(payable(address(this)), amount-address(this).balance);
            (bool paid,) = to.call{value:amount}(""); require(paid);
        } else {
            checkToken(token);
            IActionERC20 t = IActionERC20(token);
            uint256 mine = t.balanceOf(address(this));
            uint256 theirs = t.balanceOf(to);
            tokenCall(token, abi.encodeCall(t.transfer,(to,amount)));
            require(t.balanceOf(address(this))+amount == mine && t.balanceOf(to) == theirs+amount);
        }
    }
    function setAllowance(address token,address spender,uint256 previous,uint256 amount,uint48 expiry) external fromEntry {
        require(block.timestamp <= expiry && spender != address(0) && spender != address(this) && amount != type(uint256).max);
        checkToken(token);
        uint256 balance = IActionERC20(token).balanceOf(address(this));
        replaceAllowance(token,spender,previous,amount);
        require(IActionERC20(token).balanceOf(address(this)) == balance);
    }
    function swap(address sell,address buy,uint24 fee,uint256 input,uint256 minimum,uint256 previous,uint48 expiry) external fromEntry {
        require(block.timestamp <= expiry && router.codehash == ROUTER_HASH && sell != buy && fee > 0 && fee < 1000000);
        require(input > 0 && input != type(uint256).max && minimum > 0);
        checkToken(sell); checkToken(buy);
        uint256 original = IActionERC20(sell).balanceOf(address(this));
        uint256 beforeOut = IActionERC20(buy).balanceOf(address(this));
        replaceAllowance(sell,router,previous,input);
        uint256 received = IRHSwapRouter02(router).exactInputSingle(IRHSwapRouter02.ExactInputSingleParams(
            sell,buy,fee,address(this),input,minimum,0));
        uint256 allowance = IActionERC20(sell).allowance(address(this),router);
        if (allowance != 0) replaceAllowance(sell,router,allowance,0);
        require(IActionERC20(sell).balanceOf(address(this))+input == original && received >= minimum &&
            IActionERC20(buy).balanceOf(address(this)) == beforeOut+received);
    }
    function replaceAllowance(address token,address spender,uint256 previous,uint256 amount) private {
        IActionERC20 t = IActionERC20(token);
        require(t.allowance(address(this),spender) == previous);
        if (previous != amount) {
            if (previous != 0) { tokenCall(token,abi.encodeCall(t.approve,(spender,0))); require(t.allowance(address(this),spender)==0); }
            if (amount != 0) tokenCall(token,abi.encodeCall(t.approve,(spender,amount)));
        }
        require(t.allowance(address(this),spender)==amount);
    }
    function tokenCall(address token,bytes memory input) private {
        (bool ok,bytes memory out) = token.call(input);
        require(ok && (out.length==0 || (out.length==32 && abi.decode(out,(bool)))));
    }
    function checkToken(address token) private view {
        require(token.code.length>0 && token!=address(this) && !supportsId(token,0x80ac58cd) && !supportsId(token,0xd9b67a26));
    }
    function supportsId(address token,bytes4 id) private view returns(bool) {
        (bool ok,bytes memory result)=token.staticcall{gas:30000}(abi.encodeWithSelector(bytes4(0x01ffc9a7),id));
        return ok && result.length==32 && bytes32(result)==bytes32(uint256(1));
    }
}
