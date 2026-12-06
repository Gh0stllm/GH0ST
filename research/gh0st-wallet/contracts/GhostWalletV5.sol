// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "./WalletTradingCore.sol";

interface IWebsitePermit2 {
    function approve(address token,address spender,uint160 amount,uint48 expiration) external;
}

/// @notice A Robinhood trading account for reviewed Universal Router exact-input swaps.
/// @dev Legacy deployments stay immutable. The fee payer signs only the outer envelope.
contract GhostWalletV5 is WalletTradingCore {
    address constant OLD = 0x8876789976dEcBfCbBbe364623C63652db8C0904;
    address constant NEW = 0x204FAca1764B154221e35c0d20aBb3c525710498;
    address constant PERMIT = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    bytes32 constant TYPEHASH=keccak256("WebsiteSwap(address router,address tokenIn,address tokenOut,uint256 amountIn,uint256 minOut,bytes32 callHash,uint256 nonce,uint256 expiry)");
    struct WebsiteSwap { address router; address tokenIn; address tokenOut; uint256 amountIn; uint256 minOut; bytes32 callHash; uint256 nonce; uint256 expiry; }
    struct Hop { address next; uint24 fee; int24 spacing; address hook; bytes hookData; }
    struct ModernRoute { address input; Hop[] path; uint256[] prices; uint128 amount; uint128 minimum; }
    struct Key { address a; address b; uint24 fee; int24 spacing; address hook; }
    struct ModernSingle { Key key; bool forward; uint128 amount; uint128 minimum; uint256 price; bytes hookData; }
    struct Terms { address input; address output; uint256 amount; uint256 minimum; uint256 deadline; }
    error UnsupportedWebsiteRoute();
    struct Details { address token; uint160 amount; uint48 expiration; uint48 nonce; }
    struct PermitSingle { Details details; address spender; uint256 sigDeadline; }
    bytes32 constant DETAIL_TYPE=keccak256("PermitDetails(address token,uint160 amount,uint48 expiration,uint48 nonce)");
    bytes32 constant PERMIT_TYPE=keccak256("PermitSingle(PermitDetails details,address spender,uint256 sigDeadline)PermitDetails(address token,uint160 amount,uint48 expiration,uint48 nonce)");

    function permitHash(PermitSingle memory p) public view returns(bytes32){
        bytes32 domain=keccak256(abi.encode(keccak256("EIP712Domain(string name,uint256 chainId,address verifyingContract)"),
            keccak256("Permit2"),block.chainid,PERMIT));
        bytes32 content=keccak256(abi.encode(PERMIT_TYPE,keccak256(abi.encode(DETAIL_TYPE,p.details)),p.spender,p.sigDeadline));
        return keccak256(abi.encodePacked(hex"1901",domain,content));
    }
    function permitWitness(bytes32 digest) public view returns(bytes32){
        return keccak256(abi.encode(keccak256("GH0ST Wallet V4 Permit2"),block.chainid,address(this),digest));
    }
    // Permit2 omits the owner from its typed data. The device signs an additional account-bound digest.
    function isValidSignature(bytes32 digest,bytes calldata envelope) external view returns(bytes4){
        if(block.chainid!=4663 || envelope.length!=8128 || verifier.codehash!=verifierCodeHash)return 0xffffffff;
        (PermitSingle memory p,bytes memory sig)=abi.decode(envelope,(PermitSingle,bytes));
        if((p.spender!=OLD && p.spender!=NEW) || p.details.token==address(0) ||
            p.sigDeadline<block.timestamp || p.details.expiration<block.timestamp || permitHash(p)!=digest ||
            sig.length!=7856 || !IActionSLHVerifier(verifier).verify(permitWitness(digest),sig,pqPublicKey))return 0xffffffff;
        return 0x1626ba7e;
    }


    constructor(address verifier_,bytes32 primary_,bytes32 second_,uint256 threshold_,AssetPolicy[] memory policies)
        WalletTradingCore(verifier_,primary_,second_,threshold_,policies) {
        if(second_!=0 || threshold_!=0 || policies.length!=0) revert InvalidConfiguration();
    }

    function websiteDigest(WebsiteSwap calldata s) public view returns(bytes32) {
        bytes32 domain=keccak256(abi.encode(keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256("GH0ST Wallet"),keccak256("4"),block.chainid,address(this)));
        return keccak256(abi.encodePacked(hex"1901",domain,keccak256(abi.encode(TYPEHASH,s))));
    }

    function _same(bytes memory actual,bytes memory canonical) private pure {
        if(keccak256(actual)!=keccak256(canonical)) revert UnsupportedWebsiteRoute();
    }

    function _websiteInput(bytes calldata original,bytes memory canonical) private pure {
        uint256 n=canonical.length;
        if(original.length!=n){
            // Uniswap appends a 22-byte "unix" attribution tag after the ABI arguments.
            if(original.length!=n+22 || bytes4(original[n:n+4])!=0x756e6978 ||
               bytes2(original[n+20:n+22])!=0x0100) revert UnsupportedWebsiteRoute();
        }
        if(keccak256(original[:n])!=keccak256(canonical))revert UnsupportedWebsiteRoute();
    }

    function _route(bytes1 op,bytes memory arg) private pure returns(Terms memory t) {
        if(op==0x06){
            Key memory k; bool forward; bytes memory hookData;
            { ModernSingle memory x=abi.decode(arg,(ModernSingle)); _same(arg,abi.encode(x)); k=x.key; forward=x.forward; t.amount=x.amount; t.minimum=x.minimum; hookData=x.hookData; }
            if(k.a>=k.b || hookData.length!=0) revert UnsupportedWebsiteRoute();
            (t.input,t.output)=forward?(k.a,k.b):(k.b,k.a);
        }else if(op==0x07){
            Hop[] memory path;
            { ModernRoute memory x=abi.decode(arg,(ModernRoute)); _same(arg,abi.encode(x)); t.input=x.input; t.amount=x.amount; t.minimum=x.minimum; path=x.path; }
            if(path.length!=1 || path[0].hookData.length!=0) revert UnsupportedWebsiteRoute();
            t.output=path[0].next;
        }else revert UnsupportedWebsiteRoute();
        if(t.input==t.output) revert UnsupportedWebsiteRoute();
    }

    address private constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;

    function _asset(bytes memory path,uint256 offset) private pure returns(address asset){
        assembly ("memory-safe") { asset := shr(96,mload(add(add(path,32),offset))) }
    }
    function _v3Website(address router, bytes memory commands,bytes[] memory inputs,uint256 start,uint256 value)
        private view returns(Terms memory t) {
        bool wrap=commands[start]==0x0b;
        uint256 swap=start+(wrap?1:0);
        if(swap>=commands.length || commands[swap]!=0x00 || commands.length>swap+2) revert UnsupportedWebsiteRoute();
        uint256 wrapped;
        if(wrap){
            (address to,uint256 n)=abi.decode(inputs[start],(address,uint256));
            _same(inputs[start],abi.encode(to,n));
            if((to!=address(2)&&to!=router)||value==0||(n!=value&&n!=1<<255))revert UnsupportedWebsiteRoute();
            wrapped=value;
        }
        address recipient; bytes memory path; bool payer;
        bytes memory arg=inputs[swap];
        uint256 pathOffset;
        if(arg.length<192) revert UnsupportedWebsiteRoute();
        assembly ("memory-safe"){pathOffset:=mload(add(arg,128))}
        if(pathOffset==192){
            uint256[] memory prices;
            (recipient,t.amount,t.minimum,path,payer,prices)=abi.decode(arg,(address,uint256,uint256,bytes,bool,uint256[]));
            _same(arg,abi.encode(recipient,t.amount,t.minimum,path,payer,prices));
            if(prices.length>0 && path.length!=20+23*prices.length)revert UnsupportedWebsiteRoute();
        }else{
            (recipient,t.amount,t.minimum,path,payer)=abi.decode(arg,(address,uint256,uint256,bytes,bool));
            _same(arg,abi.encode(recipient,t.amount,t.minimum,path,payer));
        }
        if(path.length<43||path.length>112||(path.length-20)%23!=0||payer==wrap)revert UnsupportedWebsiteRoute();
        t.input=_asset(path,0);t.output=_asset(path,path.length-20);
        if(t.input==address(0)||t.output==address(0)||t.input==t.output)revert UnsupportedWebsiteRoute();
        if(wrap){
            if(t.input!=WETH||(t.amount!=wrapped&&t.amount!=1<<255))revert UnsupportedWebsiteRoute();
            t.input=address(0);t.amount=wrapped;
        }
        if(commands.length==swap+2){
            if(recipient!=address(2)&&recipient!=router)revert UnsupportedWebsiteRoute();
            address to; uint256 minimum;
            if(commands[swap+1]==0x0c){
                if(t.output!=WETH)revert UnsupportedWebsiteRoute();
                (to,minimum)=abi.decode(inputs[swap+1],(address,uint256));_same(inputs[swap+1],abi.encode(to,minimum));
                t.output=address(0);
            }else if(commands[swap+1]==0x04){
                address token;
                (token,to,minimum)=abi.decode(inputs[swap+1],(address,address,uint256));_same(inputs[swap+1],abi.encode(token,to,minimum));
                if(token!=t.output)revert UnsupportedWebsiteRoute();
            }else revert UnsupportedWebsiteRoute();
            if(minimum>t.minimum)t.minimum=minimum;
            recipient=to;
        }
        if((recipient!=address(1)&&recipient!=address(this))||t.input==t.output)revert UnsupportedWebsiteRoute();
    }

    function inspectWebsite(address router,uint256 value,bytes calldata data) public view returns(Terms memory t) {
        if(!((router==OLD && router.codehash==0x2ce6aaaf9f4151f5e1cbf774668772f17f532ae11b15e9284fd0a072a8b0fbde) ||
             (router==NEW && router.codehash==0x76b92a5bba2dd32019a64eb421f1750e78c6ba044dbfa6840b722eb5ac63d296))) revert UnsupportedWebsiteRoute();
        if(data.length<4 || data.length>16384) revert UnsupportedWebsiteRoute();
        bytes memory commands; bytes[] memory inputs; uint256 deadline=type(uint256).max;
        if(bytes4(data[:4])==0x3593564c) { (commands,inputs,deadline)=abi.decode(data[4:],(bytes,bytes[],uint256)); _websiteInput(data[4:],abi.encode(commands,inputs,deadline)); }
        else if(bytes4(data[:4])==0x24856bc3) { (commands,inputs)=abi.decode(data[4:],(bytes,bytes[])); _websiteInput(data[4:],abi.encode(commands,inputs)); }
        else revert UnsupportedWebsiteRoute();
        if(commands.length!=inputs.length || commands.length==0 || commands.length>4) revert UnsupportedWebsiteRoute();
        // Some native-input quotes end with SWEEP(ETH, owner, 0) to refund unused ETH.
        // Validate that command independently. Execution still forwards every original byte.
        uint256 last=commands.length-1;
        if(value!=0 && last>0 && commands[last]==0x04){
            (address asset,address to,uint256 minimum)=abi.decode(inputs[last],(address,address,uint256));
            if(asset==address(0)){
                _same(inputs[last],abi.encode(asset,to,minimum));
                if((to!=address(this)&&to!=address(1))||minimum!=0)revert UnsupportedWebsiteRoute();
                assembly ("memory-safe"){mstore(commands,last) mstore(inputs,last)}
            }
        }
        uint256 start=commands[0]==0x0a?1:0;
        if(start>=commands.length)revert UnsupportedWebsiteRoute();
        if(commands[start]!=0x10){
            t=_v3Website(router,commands,inputs,start,value);t.deadline=deadline;
        }else{
            if(commands.length-start>2) revert UnsupportedWebsiteRoute();
            (bytes memory actions,bytes[] memory args)=abi.decode(inputs[start],(bytes,bytes[]));
            _same(inputs[start],abi.encode(actions,args));
            if(actions.length!=3 || args.length!=3) revert UnsupportedWebsiteRoute();
            uint256 swapIndex=(actions[0]==0x0b||actions[0]==0x0c)?1:0;
            t=_route(actions[swapIndex],args[swapIndex]); t.deadline=deadline;
            uint256 settle=1-swapIndex;
            if(actions[settle]==0x0b){
                (address currency,uint256 amount,bool payer)=abi.decode(args[settle],(address,uint256,bool));
                _same(args[settle],abi.encode(currency,amount,payer));
                if(swapIndex==1 && t.amount==0)t.amount=amount;
                if(currency!=t.input || (amount!=0 && amount!=t.amount) || (!payer && currency!=address(0))) revert UnsupportedWebsiteRoute();
            }else if(actions[settle]==0x0c){
                (address currency,uint256 maximum)=abi.decode(args[settle],(address,uint256));
                _same(args[settle],abi.encode(currency,maximum));
                if(currency!=t.input || maximum!=t.amount) revert UnsupportedWebsiteRoute();
            }else revert UnsupportedWebsiteRoute();
            if(actions[2]==0x0e){
                (address currency,address recipient,uint256 amount)=abi.decode(args[2],(address,address,uint256));
                _same(args[2],abi.encode(currency,recipient,amount));
                if(currency!=t.output || amount!=0) revert UnsupportedWebsiteRoute();
                if(commands.length==start+2){
                    if(commands[start+1]!=0x04 || (recipient!=address(2) && recipient!=router)) revert UnsupportedWebsiteRoute();
                    (address asset,address to,uint256 minimum)=abi.decode(inputs[start+1],(address,address,uint256));
                    _same(inputs[start+1],abi.encode(asset,to,minimum));
                    if(asset!=t.output || (to!=address(this) && to!=address(1))) revert UnsupportedWebsiteRoute();
                    if(minimum>t.minimum)t.minimum=minimum;
                }else if(recipient!=address(this) && recipient!=address(1)) revert UnsupportedWebsiteRoute();
            }else if(actions[2]==0x0f && commands.length==start+1){
                (address currency,uint256 minimum)=abi.decode(args[2],(address,uint256));
                _same(args[2],abi.encode(currency,minimum));
                if(currency!=t.output) revert UnsupportedWebsiteRoute();
                if(minimum>t.minimum)t.minimum=minimum;
            }else revert UnsupportedWebsiteRoute();
        }
        if(start!=0){
            (PermitSingle memory p,bytes memory envelope)=abi.decode(inputs[0],(PermitSingle,bytes));
            _same(inputs[0],abi.encode(p,envelope));
            // Permit2 itself verifies the EIP-1271 signature and nonce when the exact website call executes.
            if(p.spender!=router || t.input==address(0) || p.details.token!=t.input || p.details.amount<t.amount ||
                p.sigDeadline<block.timestamp || p.details.expiration<block.timestamp || envelope.length!=8128) revert UnsupportedWebsiteRoute();
        }
        if(t.amount==0 || t.amount>type(uint128).max || value!=(t.input==address(0)?t.amount:0) || t.minimum==0 || deadline<block.timestamp) revert UnsupportedWebsiteRoute();
    }
    function _funds(address token) private view returns(uint256){
        return token==address(0)?address(this).balance:IActionERC20(token).balanceOf(address(this));
    }
    function executeWebsiteSwap(WebsiteSwap calldata s,bytes calldata data,bytes calldata signature) external returns(uint256 received) {
        uint256 value=s.tokenIn==address(0)?s.amountIn:0;
        Terms memory t=inspectWebsite(s.router,value,data);
        if(t.input!=s.tokenIn || t.output!=s.tokenOut || t.amount!=s.amountIn || t.minimum!=s.minOut ||
           s.expiry>t.deadline || keccak256(data)!=s.callHash) revert InvalidAction();
        bytes32 digest=websiteDigest(s);
        _beginAction(t.input,s.nonce,s.expiry,digest,signature);
        uint256 beforeIn=_funds(t.input); uint256 beforeOut=_funds(t.output);
        uint256 prior;
        if(t.input!=address(0)){
            prior=IActionERC20(t.input).allowance(address(this),PERMIT);
            if(PERMIT.codehash!=0x5208783f52488f7d3493e5e38311ab707c1d75457fe472a19b0b4d57d66a7fca) revert InvalidAction();
            if(prior<t.amount){if(prior!=0)_setAllowance(t.input,PERMIT,0); _setAllowance(t.input,PERMIT,t.amount);}
            IWebsitePermit2(PERMIT).approve(t.input,s.router,uint160(t.amount),uint48(block.timestamp));
        }
        (bool ok,bytes memory reason)=s.router.call{value:value}(data);
        if(!ok)assembly("memory-safe"){revert(add(reason,32),mload(reason))}
        if(t.input!=address(0)){
            if(prior<t.amount){
                if(IActionERC20(t.input).allowance(address(this),PERMIT)!=0)_setAllowance(t.input,PERMIT,0);
                if(prior!=0)_setAllowance(t.input,PERMIT,prior);
            }
            IWebsitePermit2(PERMIT).approve(t.input,s.router,0,0);
        }
        uint256 afterIn=_funds(t.input);
        if(afterIn>beforeIn || beforeIn-afterIn!=t.amount) revert UnexpectedTokenResult();
        received=_funds(t.output)-beforeOut;
        if(received<t.minimum) revert UnexpectedTokenResult();
        locked=0;
        emit Swapped(digest,s.nonce,s.router,t.input,t.output,t.amount,received);
    }
}
