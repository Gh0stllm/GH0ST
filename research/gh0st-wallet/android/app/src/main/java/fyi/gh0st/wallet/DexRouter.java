package fyi.gh0st.wallet;

import java.math.BigInteger;

/** Addresses from Uniswap's Robinhood deployment registry. Both runtimes are pinned on each quote. */
final class DexRouter {
    static final String ROUTER=WalletNetwork.choose("0xcaf681a66d020601342297493863e78c959e5cb2","0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45");
    static final String ROUTER_HASH=WalletNetwork.choose("0x6f36c378e272c6324c48f045182bcb54bd8ad654cf9ebd42e8893d52c4cb25dc","0x6ec798e80f3a19de650826338677604e54d6664f44a33b53a20b22b1939f402e");
    static final String QUOTER=WalletNetwork.choose("0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7","0x61ffe014ba17989e743c5f6cb21bf9697530b21e");
    static final String QUOTER_HASH=WalletNetwork.choose("0x3db0868d945e9304c9bc6a8b2181948109ea617647142f3c4083e14393496a28","0x06148f47d0f41a68d3bc970030a7150e5d608cfbc28d372440a2e41ce543d92b");
    static final String WETH=WalletNetwork.choose("0x0bd7d308f8e1639fab988df18a8011f41eacad73","0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2");
    static final String USDG=WalletNetwork.choose("0x5fc5360d0400a0fd4f2af552add042d716f1d168","0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48");
    static final int DEFAULT_FEE=100;
    static final String SWAP_SELECTOR="0x04e45aaf", QUOTE_SELECTOR="0xc6a5026a";

    static void requireRoute(String tokenIn,String tokenOut,BigInteger amountIn,int fee){
        Payment.check(!tokenIn.equals(tokenOut)&&!Payment.NATIVE.equals(tokenIn)&&!Payment.NATIVE.equals(tokenOut),
                "Choose two different ERC-20 tokens. Use WETH for wrapped Ether.");
        Payment.check(amountIn!=null&&amountIn.signum()>0&&amountIn.bitLength()<=255,"Enter a positive exact input below 2^255 base units.");
        Payment.check(fee==100||fee==500||fee==3000||fee==10000,"Supported Uniswap fees are 0.01%, 0.05%, 0.30% and 1%.");
    }
    static BigInteger quote(RobinhoodChain chain,String tokenIn,String tokenOut,BigInteger amountIn,int fee)throws Exception {
        tokenIn=Payment.address(tokenIn);tokenOut=Payment.address(tokenOut);
        requireRoute(tokenIn,tokenOut,amountIn,fee);
        return decodeV3(chain.pinnedDexCall(quoteData(tokenIn,tokenOut,amountIn,fee)))[0];
    }
    static String quoteData(String tokenIn,String tokenOut,BigInteger amountIn,int fee) {
        return QUOTE_SELECTOR+ChainCodec.addrWord(tokenIn)+ChainCodec.addrWord(tokenOut)+
                ChainCodec.uintWord(amountIn)+ChainCodec.uintWord(BigInteger.valueOf(fee))+ChainCodec.ZERO_WORD;
    }
    static BigInteger[] decodeV3(String output) {
        Payment.check(output!=null&&output.length()==258&&output.matches("0x[0-9a-fA-F]{256}"),"Robinhood returned no valid quote for this pair and fee.");
        BigInteger received=new BigInteger(output.substring(2,66),16);
        BigInteger sqrtAfter=new BigInteger(output.substring(66,130),16);
        BigInteger crossed=new BigInteger(output.substring(130,194),16);
        BigInteger gas=new BigInteger(output.substring(194),16);
        Payment.check(received.signum()>0&&sqrtAfter.signum()>0&&sqrtAfter.bitLength()<=160&&crossed.bitLength()<=32&&gas.signum()>0,
                "Robinhood returned an unusable pool quote.");
        return new BigInteger[]{received,gas};
    }
    private DexRouter(){}
}
