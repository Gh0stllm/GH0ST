package fyi.gh0st.wallet;

import java.math.BigInteger;
import java.util.Locale;

/** Exact-input Robinhood Universal Router requests for trades that pay or receive native ETH. */
final class NativeSwap {
    static final String QUOTER=WalletNetwork.choose("0x8dc178efb8111bb0973dd9d722ebeff267c98f94","0x99bd42b2b22e531f283b7f8a86dff631eb16a9d1");
    static final String QUOTER_HASH=WalletNetwork.choose("0xd707b1da8cb165e5ea35a3b4450d971eb562ec171e23492aa117036b78a868f6","0x6ea0b89e6ad804a982d971baa5dfbeaad9ecc5ecd5f45371bb88180111eccc5b");
    static final String ROUTER_HASH=WalletNetwork.choose("0x76b92a5bba2dd32019a64eb421f1750e78c6ba044dbfa6840b722eb5ac63d296","0x70c9ea2b275087aea3d57ae48e2d30e272a07ff5b6c7974bd47c21478b37face");
    static final String GH0ST="0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559";
    static final String GH0ST_HOOK="0xe5e702641ea86f4ae6cc3cdaed2b886f976be044";
    static boolean pair(String in,String out){return Payment.NATIVE.equals(in)^Payment.NATIVE.equals(out);}
    private static String w(int n){return WebsiteRoute.word(n);}
    private static String number(BigInteger n){return ChainCodec.uintWord(n);}
    private static String addr(String a){return ChainCodec.addrWord(a);}
    private static String blob(String digits){return WebsiteRoute.blob("0x"+digits);}
    // The offsets in bytes[] are relative to the first offset word after its length.
    private static String inputs(String... items){
        int offset=32*items.length;
        StringBuilder head=new StringBuilder(w(items.length)),body=new StringBuilder();
        for(String item:items){head.append(w(offset));String packed=blob(item);body.append(packed);offset+=packed.length()/2;}
        return head.append(body).toString();
    }
    private static String key(String token,int fee,int spacing,String hook){
        return addr(Payment.NATIVE)+addr(token)+w(fee)+w(spacing)+addr(hook);
    }
    static String quoteV4(String token,boolean buy,int fee,int spacing,String hook,BigInteger size){
        return ChainCodec.selector("quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes))")
            +w(32)+key(token,fee,spacing,hook)+w(buy?1:0)+number(size)+w(256)+w(0);
    }
    static String encode(String account,String in,String out,BigInteger size,BigInteger floor,RouteQuotes.Pool pool,BigInteger deadline){
        Payment.check(pair(in,out)&&!Payment.NATIVE.equals(Payment.address(account)),"Choose an ETH pair and a receiving account.");
        Payment.check(size.signum()>0&&size.bitLength()<=128&&floor.signum()>0&&floor.bitLength()<=128,"Swap amount or minimum exceeds the supported range.");
        boolean buy=Payment.NATIVE.equals(in);
        String token=buy?out:in;
        String commands,arguments;
        if(pool.v4()){
            String single=w(32)+key(token,pool.fee,pool.spacing,pool.hook)+w(buy?1:0)+number(size)+number(floor)+w(0)+w(320)+w(0);
            String settle=addr(in)+number(size)+w(1),take=addr(out)+addr(account)+w(0);
            String actions=blob("0b060e");
            String batch=w(64)+w(64+actions.length()/2)+actions+inputs(settle,single,take);
            commands=blob("10");arguments=inputs(batch);
        }else{
            String from=buy?DexRouter.WETH:token,to=buy?token:DexRouter.WETH;
            String path=blob(from.substring(2)+String.format(Locale.ROOT,"%06x",pool.fee)+to.substring(2));
            String recipient=buy?addr(account):w(2);
            String swap=recipient+number(size)+number(floor)+w(192)+w(buy?0:1)+w(192+path.length()/2)+path+w(0);
            commands=blob(buy?"0b00":"000c");
            arguments=buy?inputs(w(2)+number(size),swap):inputs(swap,addr(account)+number(floor));
        }
        return "0x3593564c"+w(96)+w(96+commands.length()/2)+number(deadline)+commands+arguments;
    }
    private NativeSwap(){}
}
