package fyi.gh0st.wallet;

import java.math.BigInteger;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import org.json.JSONArray;
import org.json.JSONObject;

/** Decode only Uniswap's PermitSingle for the pinned Robinhood Permit2 and Universal Routers. */
final class WebsitePermit {
    static final String PERMIT2="0x000000000022d473030f116ddee9f6b43ac78ba3";
    static final String DOMAIN="EIP712Domain(string name,uint256 chainId,address verifyingContract)";
    static final String DETAILS="PermitDetails(address token,uint160 amount,uint48 expiration,uint48 nonce)";
    static final String SINGLE="PermitSingle(PermitDetails details,address spender,uint256 sigDeadline)"+DETAILS;
    final String owner,token,spender;
    final BigInteger amount,expiration,nonce,deadline;
    private static void keys(JSONObject j,String... names){
        HashSet<String> allowed=new HashSet<>(Arrays.asList(names));
        for(Iterator<String> it=j.keys();it.hasNext();)Payment.check(allowed.remove(it.next()),"Unexpected Permit2 field.");
        Payment.check(allowed.isEmpty(),"Missing Permit2 field.");
    }
    private static void fields(JSONObject types,String name,String... pairs)throws Exception{
        JSONArray a=types.getJSONArray(name);
        Payment.check(a.length()==pairs.length,"Unexpected "+name+" schema.");
        for(int i=0;i<a.length();i++){
            JSONObject item=a.getJSONObject(i);keys(item,"name","type");
            Payment.check(pairs[i].equals(item.getString("type")+" "+item.getString("name")),"Unexpected "+name+" field.");
        }
    }
    private static BigInteger number(Object raw,int bits){
        Payment.check(raw instanceof String||raw instanceof Integer||raw instanceof Long,"Expected an exact integer.");
        String s=raw.toString();
        Payment.check(s.matches("0|[1-9][0-9]{0,77}|0x[0-9a-fA-F]{1,64}"),"Malformed Permit2 integer.");
        BigInteger n=s.startsWith("0x")?new BigInteger(s.substring(2),16):new BigInteger(s);
        Payment.check(n.bitLength()<=bits,"Permit2 value too large.");return n;
    }
    WebsitePermit(String account,JSONObject j)throws Exception{
        owner=Payment.address(account);keys(j,"types","domain","primaryType","message");
        Payment.check("PermitSingle".equals(j.getString("primaryType")),"Only a single-token Uniswap Permit2 request can be signed.");
        JSONObject types=j.getJSONObject("types"),dom=j.getJSONObject("domain");
        if(types.has("EIP712Domain")){
            keys(types,"PermitSingle","PermitDetails","EIP712Domain");
            fields(types,"EIP712Domain","string name","uint256 chainId","address verifyingContract");
        }else keys(types,"PermitSingle","PermitDetails");
        fields(types,"PermitSingle","PermitDetails details","address spender","uint256 sigDeadline");
        fields(types,"PermitDetails","address token","uint160 amount","uint48 expiration","uint48 nonce");
        keys(dom,"name","chainId","verifyingContract");
        Payment.check("Permit2".equals(dom.getString("name"))&&number(dom.get("chainId"),256).equals(BigInteger.valueOf(WalletNetwork.id()))
            &&PERMIT2.equals(Payment.address(dom.getString("verifyingContract"))),"Permit2 network or contract mismatch.");
        JSONObject p=j.getJSONObject("message"),details=p.getJSONObject("details");
        keys(p,"details","spender","sigDeadline");keys(details,"token","amount","expiration","nonce");
        token=Payment.address(details.getString("token"));spender=Payment.address(p.getString("spender"));
        Payment.check(!Payment.NATIVE.equals(token)&&!token.equals(owner)&&WebsiteRoute.router(spender),"Unrecognized Permit2 token or spender.");
        amount=number(details.get("amount"),160);expiration=number(details.get("expiration"),48);nonce=number(details.get("nonce"),48);
        deadline=number(p.get("sigDeadline"),256);
    }
    String tuple(){
        return ChainCodec.addrWord(token)+ChainCodec.uintWord(amount)+ChainCodec.uintWord(expiration)
            +ChainCodec.uintWord(nonce)+ChainCodec.addrWord(spender)+ChainCodec.uintWord(deadline);
    }
    byte[] digest(){
        byte[] domain=Payment.keccak(Payment.hashText(DOMAIN),Payment.hashText("Permit2"),Payment.word(String.valueOf(WalletNetwork.id())),Payment.wordAddr(PERMIT2));
        byte[] details=Payment.keccak(Payment.hashText(DETAILS),ChainCodec.bytes("0x"+tuple().substring(0,256)));
        byte[] single=Payment.keccak(Payment.hashText(SINGLE),details,Payment.wordAddr(spender),Payment.word(deadline.toString()));
        return Payment.keccak(new byte[]{0x19,1},domain,single);
    }
    byte[] witness(){return Payment.keccak(Payment.hashText("GH0ST Wallet V4 Permit2"),Payment.word(String.valueOf(WalletNetwork.id())),Payment.wordAddr(owner),digest());}
    String envelope(byte[] signature){
        Payment.check(signature.length==7856,"Invalid device signature.");
        return "0x"+tuple()+WebsiteRoute.word(224)+WebsiteRoute.blob(Payment.hex(signature));
    }
    String validation(String envelope){
        return ChainCodec.selector("isValidSignature(bytes32,bytes)")+Payment.hex(digest()).substring(2)
                +WebsiteRoute.word(64)+WebsiteRoute.blob(envelope);
    }
}
