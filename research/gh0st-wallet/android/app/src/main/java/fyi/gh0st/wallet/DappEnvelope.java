package fyi.gh0st.wallet;

import java.math.BigInteger;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import org.json.JSONObject;

/** Shared validation for a dapp's original transaction before the wallet interprets the calldata. */
final class DappEnvelope {
    private static final Set<String> FIELDS=new HashSet<>(Arrays.asList("from","to","value","data","input","chainId","gas","gasLimit","gasPrice","maxFeePerGas","maxPriorityFeePerGas","type","accessList"));
    final String from,target,data,feeSettings;
    final BigInteger value,routerGasHint;

    DappEnvelope(JSONObject tx,String expected)throws Exception {
        Payment.check(tx!=null,"Expected a transaction.");
        from=Payment.address(text(tx,"from",""));
        target=Payment.address(text(tx,"to",""));
        Payment.check(from.equals(expected)&&!Payment.NATIVE.equals(from),"The requested sender differs from the connected account.");
        Payment.check(!Payment.NATIVE.equals(target),"Zero address is not a destination.");
        if(tx.has("chainId")){
            Object id=tx.get("chainId");
            Payment.check(WalletNetwork.hex().equals(id)||String.valueOf(WalletNetwork.id()).equals(id)||((id instanceof Integer||id instanceof Long)&&((Number)id).longValue()==WalletNetwork.id()),WalletNetwork.label("Switch the dapp to Robinhood Chain."));
        }
        String input=text(tx,"input","0x");
        data=text(tx,"data",input);
        Payment.check(!tx.has("input")||data.equalsIgnoreCase(input),"Conflicting transaction data.");
        for(Iterator<String> it=tx.keys();it.hasNext();){
            String key=it.next();
            if(!FIELDS.contains(key)){
                String name=key.matches("[a-zA-Z0-9_]{1,48}")?key:"unrecognized field";
                if("nonce".equals(key))throw new IllegalArgumentException("The site pinned a transaction nonce. GH0ST pays fees from a separate account and cannot preserve that nonce.");
                throw new IllegalArgumentException("GH0ST cannot sign requests with this setting: "+name+".");
            }
        }
        BigInteger gas=DappBrowserPolicy.quantity(tx,"gas"),limit=DappBrowserPolicy.quantity(tx,"gasLimit");
        Payment.check(gas==null||limit==null||gas.equals(limit),"The site supplied conflicting gas limits.");
        routerGasHint=gas!=null?gas:limit;
        BigInteger price=DappBrowserPolicy.quantity(tx,"gasPrice"),cap=DappBrowserPolicy.quantity(tx,"maxFeePerGas"),tip=DappBrowserPolicy.quantity(tx,"maxPriorityFeePerGas");
        BigInteger type=DappBrowserPolicy.quantity(tx,"type");
        Payment.check(type==null||type.compareTo(BigInteger.valueOf(2))<=0,"Unsupported transaction type.");
        if(tx.has("accessList"))Payment.check(tx.optJSONArray("accessList")!=null&&tx.getJSONArray("accessList").length()==0,"A nonempty access list cannot be applied to this account.");
        Payment.check(price==null||(cap==null&&tip==null),"The site supplied conflicting fee formats.");
        Payment.check(type==null||(type.intValue()==2?price==null:cap==null&&tip==null),"The transaction type and fee fields disagree.");
        Payment.check(cap==null||tip==null||tip.compareTo(cap)<=0,"The requested tip exceeds the fee cap.");
        StringBuilder settings=new StringBuilder();
        detail(settings,"Gas limit",routerGasHint," units");
        detail(settings,"Gas price",price," wei per gas");
        detail(settings,"Maximum fee",cap," wei per gas");
        detail(settings,"Maximum tip",tip," wei per gas");
        feeSettings=settings.toString();
        Payment.check(data.length()<=(WebsiteRoute.router(target)&&WebsiteRoute.selector(data)?2+2*WebsiteRoute.MAX_BYTES:458)&&(data.length()&1)==0&&data.matches("0x[0-9a-fA-F]*"),"Unsupported or malformed transaction data.");
        String raw=text(tx,"value","0x0");
        Payment.check(raw.matches("0x[0-9a-fA-F]{1,64}"),"Invalid transaction value.");
        value=new BigInteger(raw.substring(2),16);
    }
    private static void detail(StringBuilder text,String label,BigInteger n,String unit){
        if(n!=null){if(text.length()>0)text.append("\n");text.append(label).append("  ").append(n).append(unit);}
    }
    boolean calls(String selector){return data.regionMatches(true,0,selector,0,10);}
    void exactWords(int count){
        Payment.check(value.signum()==0&&data.length()==10+count*64,"Unexpected native value or calldata length.");
    }
    private String word(int index){return data.substring(10+64*index,74+64*index);}
    BigInteger number(int index){return new BigInteger(word(index),16);}
    String address(int index){
        String word=word(index);
        Payment.check(word.startsWith("000000000000000000000000"),"Noncanonical address in calldata.");
        // ABI words represent bytes, so mixed letter casing here is hexadecimal, not EIP-55 text.
        return "0x"+word.substring(24).toLowerCase(java.util.Locale.ROOT);
    }
    private static String text(JSONObject tx,String key,String fallback)throws Exception {
        if(!tx.has(key))return fallback;
        Object value=tx.get(key);Payment.check(value instanceof String,"Expected text for "+key+".");return (String)value;
    }
}
