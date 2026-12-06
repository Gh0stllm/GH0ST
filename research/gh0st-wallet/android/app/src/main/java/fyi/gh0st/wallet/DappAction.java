package fyi.gh0st.wallet;

import java.math.BigInteger;
import org.json.JSONObject;

/** Requested allowance or swap terms. The live wallet adds the observed allowance, chain nonce and expiry before signing. */
final class DappAction {
    static final BigInteger MAX_UINT256=BigInteger.ONE.shiftLeft(256).subtract(BigInteger.ONE);
    private static final String MSG_SENDER="0x0000000000000000000000000000000000000001";
    final boolean swap;
    final String from,tokenIn,tokenOut,spender;
    final BigInteger amount,minOut;
    final int fee;
    final String websiteData;
    final BigInteger websiteValue,routerGasHint;
    private DappAction(boolean swap,String from,String tokenIn,String tokenOut,String spender,BigInteger amount,BigInteger minOut,int fee){
        this.routerGasHint=null;this.websiteData=null;this.websiteValue=BigInteger.ZERO;
        this.swap=swap;this.from=from;this.tokenIn=tokenIn;this.tokenOut=tokenOut;this.spender=spender;
        this.amount=amount;this.minOut=minOut;this.fee=fee;
    }
    private DappAction(DappEnvelope e){
        routerGasHint=e.routerGasHint;swap=true;from=e.from;spender=e.target;websiteData=WebsiteRoute.checked(e.data);websiteValue=e.value;
        tokenIn=null;tokenOut=null;amount=null;minOut=null;fee=0;
    }
    DappAction(String account,String input,String output,BigInteger size,BigInteger minimum,RouteQuotes.Pool pool,BigInteger deadline){
        swap=true;from=nonzero(account);spender=WebsiteRoute.CURRENT;fee=pool.fee;
        tokenIn=input;tokenOut=output;amount=size;minOut=minimum;routerGasHint=null;
        websiteValue=Payment.NATIVE.equals(input)?size:BigInteger.ZERO;
        websiteData=WebsiteRoute.checked(NativeSwap.encode(from,input,output,size,minimum,pool,deadline));
    }
    private static String nonzero(String v){
        String address=Payment.address(v);
        Payment.check(!Payment.NATIVE.equals(address),"A nonzero contract or wallet address is required.");return address;
    }
    static DappAction approve(String from,String token,String spender,BigInteger amount){
        String owner=nonzero(from),asset=nonzero(token),who=nonzero(spender);
        Payment.check(!owner.equals(asset)&&!owner.equals(who),"Choose a token and spender distinct from your wallet.");
        Payment.check(amount!=null&&amount.signum()>=0&&(amount.compareTo(MAX_UINT256)<0||amount.equals(MAX_UINT256)&&WebsitePermit.PERMIT2.equals(who)),"Unlimited approvals are disabled. Request a finite amount or zero to revoke.");
        return new DappAction(false,owner,asset,Payment.NATIVE,who,amount,BigInteger.ZERO,0);
    }
    static DappAction swap(String from,String tokenIn,String tokenOut,int fee,BigInteger amount,BigInteger minOut){
        String owner=nonzero(from),sell=nonzero(tokenIn),buy=nonzero(tokenOut);
        DexRouter.requireRoute(sell,buy,amount,fee);
        Payment.check(!owner.equals(sell)&&!owner.equals(buy),"Your wallet cannot be a swap token.");
        Payment.check(minOut!=null&&minOut.signum()>0&&minOut.bitLength()<=256,"Specify a positive minimum amount to receive.");
        return new DappAction(true,owner,sell,buy,DexRouter.ROUTER,amount,minOut,fee);
    }
    /** Null means a conventional payment, whose own decoder must still validate its complete payload. */
    static DappAction decode(JSONObject tx,String expected)throws Exception {
        return decode(new DappEnvelope(tx,expected));
    }
    static DappAction decode(DappEnvelope env){
        if(WebsiteRoute.router(env.target)&&WebsiteRoute.selector(env.data))return new DappAction(env);
        if("0x".equals(env.data)||env.calls("0xa9059cbb"))return null;
        if(env.calls("0x095ea7b3")){
            env.exactWords(2);
            return approve(env.from,env.target,env.address(0),env.number(1));
        }
        Payment.check(env.target.equals(DexRouter.ROUTER)&&env.calls(DexRouter.SWAP_SELECTOR),
                "Unsupported contract call. Use a direct Uniswap V3 single-pool swap or a standard ERC-20 approval.");
        env.exactWords(7);
        String recipient=env.address(3);
        Payment.check(recipient.equals(env.from)||MSG_SENDER.equals(recipient),"The swap must deliver its tokens to your smart account.");
        Payment.check(env.number(6).signum()==0,"This wallet cannot preserve a custom pool price limit.");
        BigInteger fee=env.number(2);Payment.check(fee.bitLength()<=24,"Invalid pool fee.");
        return swap(env.from,env.address(0),env.address(1),fee.intValue(),env.number(4),env.number(5));
    }
}
