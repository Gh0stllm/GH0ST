package fyi.gh0st.wallet;

import java.math.BigInteger;
import java.util.Locale;

/** The two pinned Robinhood Universal Routers. The pinned wallet decodes the original calldata. */
final class WebsiteRoute {
    static final String LEGACY=WalletNetwork.choose("0x8876789976decbfcbbbe364623c63652db8c0904","0x66a9893cc07d91d95644aedd05d03f95e1dba8af");
    static final String CURRENT=WalletNetwork.choose("0x204faca1764b154221e35c0d20abb3c525710498","0x4c82d1fbfe28c977cbb58d8c7ff8fcf9f70a2cca");
    static final String TYPE="WebsiteSwap(address router,address tokenIn,address tokenOut,uint256 amountIn,uint256 minOut,bytes32 callHash,uint256 nonce,uint256 expiry)";
    static final String TUPLE="(address,address,address,uint256,uint256,bytes32,uint256,uint256)";
    static final String EXEC=ChainCodec.selector("executeWebsiteSwap("+TUPLE+",bytes,bytes)");
    static boolean router(String address){return LEGACY.equalsIgnoreCase(address)||CURRENT.equalsIgnoreCase(address);}
    static boolean selector(String data){return data.regionMatches(true,0,"0x3593564c",0,10)||data.regionMatches(true,0,"0x24856bc3",0,10);}
    static final int MAX_BYTES=16384;
    static String checked(String data){
        Payment.check(data!=null && data.length()<=2+2*MAX_BYTES && (data.length()&1)==0 && selector(data)
            && data.matches("0x[0-9a-fA-F]+"),"Unsupported Universal Router call.");
        return data.toLowerCase(Locale.ROOT);
    }
    static String word(int n){return ChainCodec.uintWord(BigInteger.valueOf(n));}
    static String blob(String hex){
        int bytes=(hex.length()-2)/2;
        return word(bytes)+hex.substring(2)+ChainCodec.ZERO_WORD.substring(0,2*((32-bytes%32)%32));
    }
    static String inspect(String router,BigInteger value,String data){
        return ChainCodec.selector("inspectWebsite(address,uint256,bytes)")+ChainCodec.addrWord(router)
            +ChainCodec.uintWord(value)+word(96)+blob(checked(data));
    }
    final String input,output;
    final BigInteger amount,minimum,deadline;
    WebsiteRoute(String words){
        Payment.check(words.matches("0x[0-9a-fA-F]{320}"),"The account returned invalid swap terms.");
        String[] fields=new String[5];
        for(int i=0;i<5;i++)fields[i]=words.substring(2+i*64,66+i*64);
        Payment.check(fields[0].startsWith(ChainCodec.ZERO_WORD.substring(0,24))&&fields[1].startsWith(ChainCodec.ZERO_WORD.substring(0,24)),"Invalid swap token.");
        input=Payment.address("0x"+fields[0].substring(24));output=Payment.address("0x"+fields[1].substring(24));
        amount=new BigInteger(fields[2],16);minimum=new BigInteger(fields[3],16);deadline=new BigInteger(fields[4],16);
        Payment.check(!input.equals(output)&&amount.signum()>0&&minimum.signum()>0,"A positive input and output minimum are required.");
    }
}
