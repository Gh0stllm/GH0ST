package fyi.gh0st.wallet;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Only eth_call is accepted by this bounded batch reader. It has no signing or write capability. */
final class PortfolioRpc {
    final RobinhoodRpc rpc=new RobinhoodRpc();
    final String owner,tag,hash;
    final long block;
    PortfolioRpc(String owner)throws Exception{
        this.owner=Payment.address(owner);
        if(!WalletNetwork.hex().equals(rpc.request("eth_chainId",new JSONArray())))throw new IOException("Portfolio requires Robinhood mainnet.");
        JSONObject anchor=(JSONObject)rpc.request("eth_getBlockByNumber",new JSONArray().put("latest").put(false));
        block=Long.parseLong(anchor.getString("number").substring(2),16);
        if(block<1)throw new IOException("Invalid Robinhood block height.");
        hash="0x"+ChainCodec.word(anchor.getString("hash"));tag="0x"+Long.toHexString(block);
    }
    void checkAnchor()throws Exception{
        Object answer=rpc.request("eth_getBlockByNumber",new JSONArray().put(tag).put(false));
        if(!(answer instanceof JSONObject)||!hash.equalsIgnoreCase(((JSONObject)answer).optString("hash")))throw new IOException("Robinhood changed this block. Refresh the portfolio.");
    }
    String nativeBalance()throws Exception{
        String raw=(String)rpc.request("eth_getBalance",new JSONArray().put(owner).put(tag));
        if(!raw.matches("0x[0-9a-fA-F]{1,64}"))throw new IOException("Invalid native balance.");
        return new java.math.BigInteger(raw.substring(2),16).toString();
    }
    static final class Query{
        final String token,data;
        Query(String token,String data){this.token=Payment.address(token);this.data=data;}
    }
    List<String> calls(List<Query> queries)throws Exception{
        ArrayList<String> results=new ArrayList<>(queries.size());
        for(int start=0;start<queries.size();start+=12){
            List<Query> part=queries.subList(start,Math.min(start+12,queries.size()));
            JSONArray req=new JSONArray();
            for(int i=0;i<part.size();i++){
                Query q=part.get(i);
                JSONObject call=new JSONObject().put("to",q.token).put("data",q.data).put("gas","0x7a120");
                req.put(new JSONObject().put("jsonrpc","2.0").put("id",i+1).put("method","eth_call").put("params",new JSONArray().put(call).put(tag)));
            }
            results.addAll(decode(post(req),part.size()));
        }
        return results;
    }
    static List<String> decode(JSONArray reply,int n)throws Exception{
        if(reply.length()!=n)throw new IOException("Incomplete portfolio RPC results.");
        String[] values=new String[n]; boolean[] seen=new boolean[n];
        for(int i=0;i<n;i++){
            JSONObject v=reply.getJSONObject(i);
            int id=v.getInt("id")-1;
            if(!(v.get("id") instanceof Number)||id<0||id>=n||seen[id]||!"2.0".equals(v.optString("jsonrpc")))throw new IOException("Mismatched portfolio RPC results.");
            seen[id]=true;
            if(v.has("error"))continue;
            String raw=v.getString("result");
            if(raw.length()<=4098&&raw.matches("0x(?:[0-9a-fA-F]{2})*"))values[id]=raw;
        }
        return java.util.Arrays.asList(values);
    }
    private static JSONArray post(JSONArray req)throws Exception{
        HttpURLConnection c=(HttpURLConnection)new URL((WalletNetwork.ethereum?RobinhoodRpc.ETHEREUM:RobinhoodRpc.ENDPOINT)).openConnection();
        c.setRequestMethod("POST");c.setConnectTimeout(6000);c.setReadTimeout(12000);c.setUseCaches(false);c.setInstanceFollowRedirects(false);
        c.setRequestProperty("Content-Type","application/json");c.setRequestProperty("Accept","application/json");c.setDoOutput(true);
        byte[] body=req.toString().getBytes(StandardCharsets.UTF_8);c.setFixedLengthStreamingMode(body.length);
        try{
            try(OutputStream out=c.getOutputStream()){out.write(body);}
            if(c.getResponseCode()!=200)throw new IOException("Robinhood could not read wallet assets.");
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();byte[] buf=new byte[4096];
            try(InputStream in=c.getInputStream()){for(int n;(n=in.read(buf))!=-1;){
                if(bytes.size()+n>262144)throw new IOException("Portfolio RPC reply too large.");bytes.write(buf,0,n);
            }}
            return new JSONArray(new String(bytes.toByteArray(),StandardCharsets.UTF_8));
        }finally{c.disconnect();}
    }
}
