package fyi.gh0st.wallet;

import java.net.URI;
import java.math.BigInteger;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Provider inputs are public data. Node URL, transaction authorization and wallet keys are native-only. */
final class DappBrowserPolicy {
    static final String CHAIN=WalletNetwork.hex();
    private static final Set<String> READS=new HashSet<>(Arrays.asList(
            "eth_blockNumber","eth_gasPrice","eth_maxPriorityFeePerGas","eth_getBlockByNumber","eth_getTransactionByHash","eth_getTransactionCount","eth_call","eth_estimateGas","eth_getBalance","eth_getCode","eth_getTransactionReceipt"));
    private DappBrowserPolicy(){}
    static String origin(String raw){
        if(raw==null||raw.length()>4096||raw.indexOf('\\')>=0)return null;
        try{
            URI uri=new URI(raw);
            if(!"https".equalsIgnoreCase(uri.getScheme())||uri.getRawUserInfo()!=null||uri.getHost()==null)return null;
            String host=uri.getHost().toLowerCase(Locale.ROOT);int port=uri.getPort();
            if(!host.matches("[a-z0-9-]+(?:\\.[a-z0-9-]+)+")||host.matches("[0-9.]+")||host.endsWith(".local")||
                    host.endsWith(".localhost")||host.endsWith(".invalid")||host.endsWith(".internal")||host.equals("appassets.androidplatform.net")||
                    port==0||port>65535)return null;
            // Reject alternate DNS/authority spellings instead of interpreting them differently from WebView.
            String authority=host+(port<0?"":":"+port);
            if(!authority.equalsIgnoreCase(uri.getRawAuthority()))return null;
            return "https://"+host+(port<0||port==443?"":":"+port);
        }catch(Exception ignored){return null;}
    }
    static boolean sender(boolean main,String allowed,String reported,String current){
        return main&&allowed!=null&&allowed.equals(origin(reported))&&allowed.equals(origin(current));
    }
    static boolean read(String method){return READS.contains(method);}
    static boolean hexQuantity(String data){return data!=null&&data.matches("0x(0|[1-9a-fA-F][0-9a-fA-F]{0,63})");}
    /** Normalize both EIP-1193 hex quantities and decimal transaction-builder estimates. */
    static BigInteger quantity(JSONObject tx,String key)throws JSONException {
        if(!tx.has(key))return null;
        Object raw=tx.get(key);
        BigInteger value;
        if(raw instanceof Integer||raw instanceof Long)value=BigInteger.valueOf(((Number)raw).longValue());
        else if(raw instanceof String&&hexQuantity((String)raw))value=new BigInteger(((String)raw).substring(2),16);
        else if(raw instanceof String&&((String)raw).matches("0|[1-9][0-9]{0,77}"))value=new BigInteger((String)raw);
        else throw new IllegalArgumentException("Invalid "+key+".");
        if(value.signum()<0||value.bitLength()>256)throw new IllegalArgumentException("Invalid "+key+".");
        return value;
    }
    private static String address(Object raw){
        if(!(raw instanceof String)||!((String)raw).matches("0x[0-9a-fA-F]{40}"))throw new IllegalArgumentException("Expected an EVM address.");
        return (String)raw;
    }
    private static String block(Object raw){
        if(raw instanceof String&&("latest".equals(raw)||"safe".equals(raw)||"finalized".equals(raw)||"pending".equals(raw)||
                (((String)raw).length()<=18&&hexQuantity((String)raw))))return (String)raw;
        throw new IllegalArgumentException("Unsupported block number.");
    }
    static JSONArray readParams(String method,JSONArray params)throws JSONException{
        if(!read(method))throw new IllegalArgumentException("Unsupported read.");
        JSONArray out=new JSONArray();
        if("eth_blockNumber".equals(method)||"eth_gasPrice".equals(method)||"eth_maxPriorityFeePerGas".equals(method)){
            if(params.length()!=0)throw new IllegalArgumentException("This method takes no parameters.");
        }else if("eth_getBlockByNumber".equals(method)){
            if(params.length()!=2||!Boolean.FALSE.equals(params.get(1)))throw new IllegalArgumentException("Request a block without transaction bodies.");
            out.put(block(params.get(0))).put(false);
        }else if("eth_getTransactionReceipt".equals(method)||"eth_getTransactionByHash".equals(method)){
            if(params.length()!=1||!(params.get(0) instanceof String)||!params.getString(0).matches("0x[0-9a-fA-F]{64}"))
                throw new IllegalArgumentException("Expected a transaction hash.");
            out.put(params.get(0));
        }else{
            if(params.length()<1||params.length()>2)throw new IllegalArgumentException("Unexpected parameters.");
            if("eth_call".equals(method)||"eth_estimateGas".equals(method)){
                JSONObject tx=params.getJSONObject(0),safe=new JSONObject();
                safe.put("to",address(tx.get("to")));
                for(Iterator<String> keys=tx.keys();keys.hasNext();){
                    String key=keys.next();Object value=tx.get(key);
                    switch(key){
                        case "to":break;
                        case "from":safe.put(key,address(value));break;
                        case "data":case "input":
                            if(safe.has("data")||!(value instanceof String)||((String)value).length()>32770||(((String)value).length()&1)!=0||!((String)value).matches("0x[0-9a-fA-F]*"))
                                throw new IllegalArgumentException("Invalid call data.");
                            safe.put("data",value);break;
                        case "chainId":
                            if(!BigInteger.valueOf(WalletNetwork.id()).equals(quantity(tx,key)))throw new IllegalArgumentException("Unexpected network.");
                            break;
                        case "accessList":
                            if(!(value instanceof JSONArray)||((JSONArray)value).length()!=0)throw new IllegalArgumentException("Unsupported access list.");
                            safe.put(key,value);break;
                        case "gasPrice":case "maxFeePerGas":case "maxPriorityFeePerGas":
                        case "gasLimit":case "gas":case "value":case "type":case "nonce":
                            BigInteger n;
                            if("value".equals(key)&&value instanceof String&&((String)value).matches("0x[0-9a-fA-F]{1,64}"))
                                n=new BigInteger(((String)value).substring(2),16);
                            else n=quantity(tx,key);
                            String name="gasLimit".equals(key)?"gas":key;
                            if("gas".equals(name)&&n.compareTo(BigInteger.valueOf(5000000))>0)
                                throw new IllegalArgumentException("Call exceeds the read budget.");
                            if("type".equals(name)&&n.compareTo(BigInteger.valueOf(2))>0)throw new IllegalArgumentException("Unsupported transaction type.");
                            String hex="0x"+n.toString(16);
                            if(safe.has(name)&&!hex.equals(safe.optString(name)))throw new IllegalArgumentException("Conflicting quantities.");
                            safe.put(name,hex);break;
                        default:throw new IllegalArgumentException("Unsupported call field.");
                    }
                }
                if(!safe.has("gas"))safe.put("gas","0x4c4b40");
                out.put(safe);
            }else out.put(address(params.get(0)));
            out.put(params.length()==2?block(params.get(1)):"latest");
        }
        return out;
    }
}
