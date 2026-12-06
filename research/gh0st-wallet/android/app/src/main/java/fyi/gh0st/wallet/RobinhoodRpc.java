package fyi.gh0st.wallet;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

final class RobinhoodRpc implements RobinhoodChain.Transport {
    static final String ENDPOINT="https://rpc.mainnet.chain.robinhood.com";
    static final String ETHEREUM="https://ethereum-rpc.publicnode.com";
    private final AtomicInteger nextId=new AtomicInteger();
    private final String endpoint;
    RobinhoodRpc(){this(WalletNetwork.ethereum?ETHEREUM:ENDPOINT);}
    // Production uses the fixed public HTTPS endpoint. Loopback is available only to local tests.
    RobinhoodRpc(String endpoint) {
        Payment.check(endpoint.equals(ENDPOINT) || endpoint.equals(ETHEREUM) || endpoint.matches("http://127\\.0\\.0\\.1:[0-9]{1,5}"),"Invalid Robinhood endpoint.");
        this.endpoint=endpoint;
    }
    @Override public Object request(String method,JSONArray params) throws Exception {
        if(!WalletNetwork.ethereum && ETHEREUM.equals(endpoint) && !("eth_chainId".equals(method)||"eth_getBlockByNumber".equals(method)||"eth_getBalance".equals(method)))throw new IOException("Ethereum watch mode only supports balance lookups.");
        int id=nextId.incrementAndGet();
        JSONObject query=new JSONObject().put("jsonrpc","2.0").put("method",method).put("params",params).put("id",id);
        JSONObject reply=new JSONObject(exchange(query));
        if(!"2.0".equals(reply.opt("jsonrpc")) || !(reply.opt("id") instanceof Number) || reply.getLong("id")!=id)
            throw new IOException("RPC returned a mismatched response.");
        if(reply.has("error")&&("eth_estimateGas".equals(method)||"eth_call".equals(method))){
            JSONObject error=reply.optJSONObject("error");
            if(error!=null && (error.optInt("code")==3||error.optString("message").toLowerCase(java.util.Locale.ROOT).contains("revert")))
                throw new CallReverted(error.optString("data",""));
        }
        if(reply.has("error")) throw new IOException("RPC rejected "+method+". Check the balance, payment and network, then retry your review.");
        if(!reply.has("result"))throw new IOException("RPC returned an incomplete response.");
        return reply.get("result");
    }

    static final class CallReverted extends IOException {
        final String data;
        CallReverted(String data){
            super("The simulated contract call reverted on Robinhood.");
            this.data=data.length()<=2050 && data.matches("0x(?:[0-9a-fA-F]{2})*")?data:null;
        }
    }

    /** Batch read-only quotes at one block. A reverting pool has no quote; transport errors stop comparison. */
    String[] quoteCalls(String[] targets,String[] data,String block)throws Exception {
        Payment.check(targets.length>0&&targets.length<=12&&targets.length==data.length,"Invalid quote batch.");
        JSONArray queries=new JSONArray();
        int base=nextId.getAndAdd(data.length)+1;
        for(int i=0;i<data.length;i++){
            JSONObject call=new JSONObject().put("to",targets[i]).put("data",data[i]);
            queries.put(new JSONObject().put("jsonrpc","2.0").put("id",base+i).put("method","eth_call")
                    .put("params",new JSONArray().put(call).put(block)));
        }
        return decodeQuotes(new JSONArray(exchange(queries)),base,data.length);
    }
    static String[] decodeQuotes(JSONArray replies,int base,int count)throws Exception {
        String[] out=new String[count];boolean[] seen=new boolean[count];
        if(replies.length()!=count)throw new IOException("Incomplete quote batch.");
        for(int i=0;i<replies.length();i++){
            JSONObject reply=replies.getJSONObject(i);
            Object id=reply.opt("id");int index=reply.optInt("id")-base;
            if(!"2.0".equals(reply.opt("jsonrpc"))||!(id instanceof Number)||index<0||index>=count
                    ||!id.toString().equals(Integer.toString(base+index))||seen[index])throw new IOException("Mismatched quote batch.");
            seen[index]=true;
            if(reply.has("error")){
                if(reply.has("result"))throw new IOException("Ambiguous Robinhood quote response.");
                JSONObject error=reply.getJSONObject("error");
                String msg=error.optString("message","").toLowerCase(java.util.Locale.ROOT);
                if(error.optInt("code")!=3 && !msg.contains("revert"))throw new IOException("Robinhood could not price the routes. Try again.");
            }else{
                Object result=reply.get("result");
                if(!(result instanceof String))throw new IOException("Invalid quote response.");
                out[index]=(String)result;
            }
        }
        return out;
    }

    private String exchange(Object query)throws Exception {
        HttpURLConnection c=(HttpURLConnection)new URL(endpoint).openConnection();
        c.setRequestMethod("POST"); c.setInstanceFollowRedirects(false); c.setUseCaches(false);
        c.setConnectTimeout(8000); c.setReadTimeout(20000); c.setDoOutput(true);
        c.setRequestProperty("Content-Type","application/json"); c.setRequestProperty("Accept","application/json");
        byte[] body=query.toString().getBytes(StandardCharsets.UTF_8);
        c.setFixedLengthStreamingMode(body.length);
        try {
            try(OutputStream out=c.getOutputStream()){out.write(body);}
            int status=c.getResponseCode();
            if(status!=200) throw new IOException("RPC returned HTTP "+status+".");
            byte[] chunk=new byte[8192];
            ByteArrayOutputStream buf=new ByteArrayOutputStream();
            try(InputStream in=c.getInputStream()){
                int n;
                while((n=in.read(chunk))!=-1){
                    if(buf.size()+n>2097152)throw new IOException("RPC response too large.");
                    buf.write(chunk,0,n);
                }
            }
            return new String(buf.toByteArray(),StandardCharsets.UTF_8);
        } finally {c.disconnect();}
    }
}
