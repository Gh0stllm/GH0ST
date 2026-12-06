package fyi.gh0st.wallet;

import java.math.BigInteger;
import java.util.Arrays;
import org.json.JSONObject;
import org.json.JSONArray;

/** The two typed authorizations recognized by the immutable v2 account. */
final class WalletAction {
    private static final String APPROVAL_TYPE="Approval(address token,address spender,uint256 expectedAllowance,uint256 allowance,uint256 nonce,uint256 expiry)";
    private static final String SWAP_TYPE="Swap(address router,address tokenIn,address tokenOut,uint24 fee,uint256 amountIn,uint256 minOut,uint256 expectedAllowance,uint256 nonce,uint256 expiry)";
    private static final String APPROVAL_TUPLE="(address,address,uint256,uint256,uint256,uint256)";
    private static final String SWAP_TUPLE="(address,address,address,uint24,uint256,uint256,uint256,uint256,uint256)";
    private static final BigInteger UINT_MAX=BigInteger.ONE.shiftLeft(256).subtract(BigInteger.ONE);
    private static final int SIGNATURE_BYTES=7856;
    final String account,tokenIn,tokenOut,spender,amount,minOut,expectedAllowance,nonce,expiry;
    final int fee;
    final String websiteData;
    private final boolean approval;

    static WalletAction approval(String account,String token,String spender,String expectedAllowance,String allowance,String nonce,String expiry) {
        return new WalletAction(true,account,token,Payment.NATIVE,spender,0,allowance,"0",expectedAllowance,nonce,expiry,null);
    }
    static WalletAction swap(String account,String router,String tokenIn,String tokenOut,int fee,String amountIn,String minOut,
                             String expectedAllowance,String nonce,String expiry) {
        return new WalletAction(false,account,tokenIn,tokenOut,router,fee,amountIn,minOut,expectedAllowance,nonce,expiry,null);
    }
    private static String nonzero(String s){
        String addr=Payment.address(s);Payment.check(!addr.equals(Payment.NATIVE),"A nonzero address is required.");return addr;
    }
    private WalletAction(boolean approval,String account,String tokenIn,String tokenOut,String spender,int fee,String amount,String minOut,
                         String expectedAllowance,String nonce,String expiry,String websiteData) {
        this.websiteData=websiteData;
        this.approval=approval;this.account=nonzero(account);this.tokenIn=websiteData==null?nonzero(tokenIn):Payment.address(tokenIn);this.tokenOut=Payment.address(tokenOut);this.spender=nonzero(spender);
        this.amount=Payment.uint256(amount);this.minOut=Payment.uint256(minOut);this.expectedAllowance=Payment.uint256(expectedAllowance);
        this.nonce=Payment.uint256(nonce);this.expiry=Payment.uint256(expiry);this.fee=fee;
        Payment.check(!this.spender.equals(this.account)&&!this.tokenIn.equals(this.account)&&!this.expiry.equals("0"),"Invalid action target or expiry.");
        if(approval){
            Payment.check((new BigInteger(amount).compareTo(UINT_MAX)<0||WebsitePermit.PERMIT2.equals(this.spender)),"Unlimited ERC-20 allowances are unsupported.");
        } else if(websiteData!=null){
            Payment.check(WebsiteRoute.router(this.spender)&&!this.tokenIn.equals(this.tokenOut)&&!this.tokenOut.equals(this.account)
                &&new BigInteger(this.amount).bitLength()<=128 && !this.amount.equals("0")&&!this.minOut.equals("0"),"Invalid website swap terms.");
        } else {
            Payment.check(this.spender.equals(Payment.address(DexRouter.ROUTER)),WalletNetwork.label("Unrecognized Robinhood swap router."));
            Payment.check(!this.tokenOut.equals(Payment.NATIVE)&&!this.tokenIn.equals(this.tokenOut)&&!this.tokenOut.equals(this.account)
                &&!this.amount.equals("0")&&new BigInteger(amount).compareTo(UINT_MAX)<0&&!this.minOut.equals("0")&&fee>0&&fee<1000000,"Invalid swap assets, amount, fee or minimum received.");
        }
    }
    static WalletAction website(String account,String router,String input,String output,String amount,String minimum,String nonce,String expiry,String data){
        return new WalletAction(false,account,input,output,router,0,amount,minimum,"0",nonce,expiry,WebsiteRoute.checked(data));
    }
    boolean isApproval(){return approval;}
    private static String uint(String s){return ChainCodec.uintWord(new BigInteger(s));}
    private String tuple(){
        if(websiteData!=null)return ChainCodec.addrWord(spender)+ChainCodec.addrWord(tokenIn)+ChainCodec.addrWord(tokenOut)
            +uint(amount)+uint(minOut)+ChainCodec.hash(websiteData).substring(2)+uint(nonce)+uint(expiry);
        if(approval)return ChainCodec.addrWord(tokenIn)+ChainCodec.addrWord(spender)+uint(expectedAllowance)+uint(amount)+uint(nonce)+uint(expiry);
        return ChainCodec.addrWord(spender)+ChainCodec.addrWord(tokenIn)+ChainCodec.addrWord(tokenOut)+ChainCodec.uintWord(BigInteger.valueOf(fee))
                +uint(amount)+uint(minOut)+uint(expectedAllowance)+uint(nonce)+uint(expiry);
    }
    byte[] digest(){
        byte[] domain=Payment.keccak(Payment.hashText("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                Payment.hashText("GH0ST Wallet"),Payment.hashText(websiteData!=null?"4":"2"),Payment.word(String.valueOf(WalletNetwork.id())),Payment.wordAddr(account));
        byte[] body=Payment.keccak(Payment.hashText(websiteData!=null?WebsiteRoute.TYPE:approval?APPROVAL_TYPE:SWAP_TYPE),ChainCodec.bytes("0x"+tuple()));
        return Payment.keccak(new byte[]{0x19,0x01},domain,body);
    }
    String digestCall(){return ChainCodec.selector(websiteData!=null?"websiteDigest("+WebsiteRoute.TUPLE+")":approval?"approvalDigest("+APPROVAL_TUPLE+")":"swapDigest("+SWAP_TUPLE+")")+tuple();}
    private static String selector(boolean approval){return ChainCodec.selector(approval?"executeApproval("+APPROVAL_TUPLE+",bytes)":"executeSwap("+SWAP_TUPLE+",bytes)");}
    JSONArray topics(){
        String topic=approval?"AllowanceChanged(bytes32,uint256,address,address,uint256,uint256)":"Swapped(bytes32,uint256,address,address,address,uint256,uint256)";
        return new JSONArray().put(Payment.hex(Payment.hashText(topic))).put(Payment.hex(digest())).put("0x"+uint(nonce))
                .put("0x"+ChainCodec.addrWord(approval?tokenIn:spender));
    }
    BigInteger eventResult(JSONObject log)throws Exception{
        if(log.optBoolean("removed")||!account.equalsIgnoreCase(log.getString("address")))return null;
        JSONArray actual=log.getJSONArray("topics"),expected=topics();
        if(actual.length()!=expected.length())return null;
        for(int i=0;i<expected.length();i++)if(!expected.getString(i).equalsIgnoreCase(actual.getString(i)))return null;
        String data=log.getString("data");
        if(approval)return data.equalsIgnoreCase("0x"+ChainCodec.addrWord(spender)+uint(expectedAllowance)+uint(amount))?new BigInteger(amount):null;
        String prefix="0x"+ChainCodec.addrWord(tokenIn)+ChainCodec.addrWord(tokenOut)+uint(amount);
        if(data.length()!=prefix.length()+64||!data.regionMatches(true,0,prefix,0,prefix.length()))return null;
        BigInteger out=new BigInteger(ChainCodec.word("0x"+data.substring(prefix.length())),16);
        return out.compareTo(new BigInteger(minOut))>=0?out:null;
    }
    String encode(String signature){
        byte[] sig=Payment.unhex(signature,SIGNATURE_BYTES);
        if(websiteData!=null){
            String payload=WebsiteRoute.blob(websiteData);
            return WebsiteRoute.EXEC+tuple()+WebsiteRoute.word(320)+WebsiteRoute.word(320+payload.length()/2)+payload+WebsiteRoute.blob(Payment.hex(sig));
        }
        return selector(approval)+tuple()+ChainCodec.uintWord(BigInteger.valueOf((approval?7:10)*32))
                +ChainCodec.uintWord(BigInteger.valueOf(sig.length))+Payment.hex(Arrays.copyOf(sig,(sig.length+31)/32*32)).substring(2);
    }
    JSONObject json() throws Exception{
        return new JSONObject().put("schema","gh0st-wallet/action-v2").put("network",WalletNetwork.id()).put("kind",websiteData!=null?"website":approval?"approval":"swap")
                .put("account",account).put("tokenIn",tokenIn).put("tokenOut",tokenOut).put("spender",spender).put("fee",fee)
                .put("websiteData",websiteData).put("amount",amount).put("minOut",minOut).put("expectedAllowance",expectedAllowance).put("nonce",nonce).put("expiry",expiry);
    }
    static WalletAction fromJson(JSONObject j)throws Exception{
        Payment.check("gh0st-wallet/action-v2".equals(j.getString("schema"))&&j.getInt("network")==WalletNetwork.id(),"Unsupported action record.");
        String k=j.getString("kind");
        if(k.equals("website"))return website(j.getString("account"),j.getString("spender"),j.getString("tokenIn"),j.getString("tokenOut"),
            j.getString("amount"),j.getString("minOut"),j.getString("nonce"),j.getString("expiry"),j.getString("websiteData"));
        Payment.check(k.equals("approval")||k.equals("swap"),"Invalid action kind.");
        if(k.equals("approval")){
            Payment.check(Payment.NATIVE.equals(j.getString("tokenOut"))&&j.getInt("fee")==0&&"0".equals(j.getString("minOut")),"Invalid approval record.");
            return approval(j.getString("account"),j.getString("tokenIn"),j.getString("spender"),j.getString("expectedAllowance"),j.getString("amount"),j.getString("nonce"),j.getString("expiry"));
        }
        return swap(j.getString("account"),j.getString("spender"),j.getString("tokenIn"),j.getString("tokenOut"),j.getInt("fee"),
                j.getString("amount"),j.getString("minOut"),j.getString("expectedAllowance"),j.getString("nonce"),j.getString("expiry"));
    }
    private static String address(String words,int i){return "0x"+words.substring(i*64+24,(i+1)*64);}
    private static BigInteger num(String words,int i){return new BigInteger(words.substring(i*64,(i+1)*64),16);}
    static boolean checkCall(String account,String key,byte[] data){
        if(data==null||data.length<4)return false;
        String prefix=Payment.hex(Arrays.copyOf(data,4));boolean approval=prefix.equals(selector(true));
        if(prefix.equals(WebsiteRoute.EXEC)){
            Payment.check(data.length>=4+12*32+SIGNATURE_BYTES&&data.length<4+14*32+SIGNATURE_BYTES+WebsiteRoute.MAX_BYTES,"Invalid website envelope.");
            String h=Payment.hex(Arrays.copyOfRange(data,4,4+11*32)).substring(2);
            int length=num(h,10).intValueExact();
            Payment.check(length>=4&&length<=WebsiteRoute.MAX_BYTES,"Invalid router request size.");
            int start=4+11*32,sigStart=start+32*((length+31)/32)+32;
            Payment.check(data.length==sigStart+32*((SIGNATURE_BYTES+31)/32),"Invalid website signature length.");
            String call=Payment.hex(Arrays.copyOfRange(data,start,start+length));
            WalletAction op=website(account,address(h,0),address(h,1),address(h,2),num(h,3).toString(),num(h,4).toString(),num(h,6).toString(),num(h,7).toString(),call);
            byte[] sig=Arrays.copyOfRange(data,sigStart,sigStart+SIGNATURE_BYTES);
            Payment.check(Arrays.equals(data,ChainCodec.bytes(op.encode(Payment.hex(sig))))&&Payment.verify(Payment.unhex(key,32),op.digest(),sig),"Website swap differs from the signed review.");
            return true;
        }
        if(!approval&&!prefix.equals(selector(false)))return false;
        int words=approval?6:9,sigStart=4+(words+2)*32;
        Payment.check(data.length==sigStart+(SIGNATURE_BYTES+31)/32*32,"Invalid action envelope length.");
        String fields=Payment.hex(Arrays.copyOfRange(data,4,4+words*32)).substring(2);
        BigInteger poolFee=approval?BigInteger.ZERO:num(fields,3);
        Payment.check(poolFee.bitLength()<=24,"Swap pool fee exceeds uint24.");
        WalletAction a=approval?approval(account,address(fields,0),address(fields,1),num(fields,2).toString(),num(fields,3).toString(),num(fields,4).toString(),num(fields,5).toString())
              :swap(account,address(fields,0),address(fields,1),address(fields,2),poolFee.intValue(),num(fields,4).toString(),num(fields,5).toString(),num(fields,6).toString(),num(fields,7).toString(),num(fields,8).toString());
        byte[] sig=Arrays.copyOfRange(data,sigStart,sigStart+SIGNATURE_BYTES);
        Payment.check(Arrays.equals(data,ChainCodec.bytes(a.encode(Payment.hex(sig)))),"Action calldata differs from canonical encoding.");
        Payment.check(Payment.verify(Payment.unhex(key,32),a.digest(),sig),"Missing post-quantum authorization for this action.");
        return true;
    }
}
