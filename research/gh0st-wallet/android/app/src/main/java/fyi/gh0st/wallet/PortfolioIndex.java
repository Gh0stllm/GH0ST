package fyi.gh0st.wallet;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Credential-free, address-scoped discovery. Explorer data is never a signing input. */
final class PortfolioIndex {
    static final String ENDPOINT=WalletNetwork.choose("https://robinscanner.com/v2/api","https://eth.blockscout.com/api");
    enum Listing {
        TRANSACTIONS("txlist"), TOKENS("tokentx"), ERC721("tokennfttx"), ERC1155("token1155tx");
        final String action;
        Listing(String action){this.action=action;}
    }
    static JSONArray transactions(String owner,long endBlock,int page,int count)throws Exception {
        return page(Listing.TRANSACTIONS,owner,endBlock,page,count);
    }
    static JSONArray page(Listing listing,String owner,long endBlock,int page,int count)throws Exception{
        String address=Payment.address(owner);
        if(endBlock<0||page<1||count<1||count>50||(long)page*count>10000)throw new IOException("Explorer page is out of range.");
        String query="?chainid="+WalletNetwork.id()+"&module=account&action="+listing.action+"&address="+address+"&startblock=0&endblock="+endBlock+
            "&page="+page+"&offset="+count+"&sort=desc";
        return parse(get(query),count);
    }
    static String creationTransaction(String owner)throws Exception{
        String address=Payment.address(owner);
        JSONObject json=get("?chainid="+WalletNetwork.id()+"&module=contract&action=getcontractcreation&contractaddresses="+address);
        JSONArray rows=json.optJSONArray("result");
        if(!"1".equals(json.optString("status"))||rows==null||rows.length()!=1)return "";
        JSONObject first=rows.getJSONObject(0);
        String tx=first.optString("txHash","");
        return address.equalsIgnoreCase(first.optString("contractAddress",""))&&tx.matches("0x[0-9a-fA-F]{64}")?tx:"";
    }
    private static JSONObject get(String query)throws Exception{
        HttpURLConnection c=(HttpURLConnection)new URL(ENDPOINT+query).openConnection();
        c.setConnectTimeout(6000);c.setReadTimeout(10000);c.setInstanceFollowRedirects(false);c.setUseCaches(false);
        c.setRequestProperty("Accept","application/json");
        try{
            if(c.getResponseCode()!=200)throw new IOException("The Robinhood address index is unavailable.");
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            byte[] buf=new byte[4096];
            try(InputStream in=c.getInputStream()){
                for(int n;(n=in.read(buf))!=-1;){if(bytes.size()+n>1572864)throw new IOException("Explorer reply exceeded its limit.");bytes.write(buf,0,n);}
            }
            return new JSONObject(new String(bytes.toByteArray(),StandardCharsets.UTF_8));
        }finally{c.disconnect();}
    }
    static JSONArray parse(JSONObject response,int count)throws Exception {
        JSONArray rows=response.optJSONArray("result");
        if("0".equals(response.optString("status"))&&"No transactions found".equalsIgnoreCase(response.optString("message"))&&rows!=null&&rows.length()==0)return rows;
        if(!"1".equals(response.optString("status"))||rows==null||rows.length()>count)throw new IOException("The Robinhood address index did not return a complete page.");
        return rows;
    }
    private PortfolioIndex(){}
}
