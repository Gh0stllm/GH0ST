package fyi.gh0st.wallet;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** Public market data only. Every request binds the market to the Robinhood network and the selected token. */
final class ChartMarket {
    static final String WETH=WalletNetwork.choose("0x0bd7d308f8e1639fab988df18a8011f41eacad73","0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2");
    static final String GH0ST="0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559";
    private static final String ROOT=WalletNetwork.choose("https://api.geckoterminal.com/api/v2/networks/robinhood/","https://api.geckoterminal.com/api/v2/networks/eth/");
    enum Range {
        DAY("24H","hour",1,24,3600),WEEK("7D","hour",4,42,14400),MONTH("30D","day",1,30,86400);
        final String label,unit;final int aggregate,limit,step;
        Range(String l,String u,int a,int n,int s){label=l;unit=u;aggregate=a;limit=n;step=s;}
    }
    static final class Pool {
        final String id,side,name,token,pairedToken;final double liquidity;final long loadedAt;
        Pool(String id,String side,String name,String token,String pairedToken,double liquidity,long now){this.id=id;this.side=side;this.name=name;this.token=token;this.pairedToken=pairedToken;this.liquidity=liquidity;loadedAt=now;}
    }
    static final class Candle {
        final long time;final double open,high,low,close,volume;
        Candle(long t,double o,double h,double l,double c,double v){time=t;open=o;high=h;low=l;close=c;volume=v;}
    }
    static final class Series {
        final Pool pool;final List<Candle> bars;final Range range;final long start,end,fetchedAt;final boolean offline;
        Series(Pool p,List<Candle> b,Range r,long begin,long end,long fetchedAt,boolean offline){pool=p;bars=Collections.unmodifiableList(b);range=r;start=begin;this.end=end;this.fetchedAt=fetchedAt;this.offline=offline;}
    }
    private static final LinkedHashMap<String,Pool> pools=new LinkedHashMap<>(16,.75f,true);
    private static final LinkedHashMap<String,Series> history=new LinkedHashMap<>(16,.75f,true);
    private static String clean(String input){return input.replaceAll("[^a-zA-Z0-9 ._/%$+()-]","").trim();}
    private static boolean addressId(String id){return id!=null&&id.matches("0x(?:[0-9a-f]{40}|[0-9a-f]{64})");}
    static String asset(String selected){
        return selected==null||selected.isEmpty()||Payment.NATIVE.equals(selected)?WETH:Payment.address(selected);
    }
    static Pool select(JSONObject doc,String token,long now)throws Exception{
        token=asset(token);String expected="robinhood_"+token;
        JSONArray list=doc.getJSONArray("data");Pool best=null;
        for(int i=0;i<Math.min(100,list.length());i++){
            JSONObject candidate=list.optJSONObject(i);
            if(candidate==null||!"pool".equals(candidate.optString("type")))continue;
            JSONObject a=candidate.optJSONObject("attributes"),r=candidate.optJSONObject("relationships");
            if(a==null||r==null)continue;
            String id=a.optString("address","").toLowerCase(Locale.ROOT);
            if(!addressId(id)||!("robinhood_"+id).equals(candidate.optString("id")))continue;
            String base=related(r,"base_token"),quote=related(r,"quote_token");
            if(!base.matches("robinhood_0x[0-9a-f]{40}")||!quote.matches("robinhood_0x[0-9a-f]{40}")||base.equals(quote))continue;
            String side=expected.equals(base)?"base":expected.equals(quote)?"quote":null;
            double reserve=a.optDouble("reserve_in_usd",0);
            if(side==null||!Double.isFinite(reserve)||reserve<=0)continue;
            String name=clean(a.optString("name","Robinhood pool"));if(name.length()>60)name=name.substring(0,60);
            if(best==null||reserve>best.liquidity)best=new Pool(id,side,name,token,(side.equals("base")?quote:base).substring("robinhood_".length()),reserve,now);
        }
        if(best==null)throw new IOException("No indexed Robinhood pool with reported liquidity is available for this token.");
        return best;
    }
    private static String related(JSONObject r,String key){
        JSONObject rel=r.optJSONObject(key);JSONObject data=rel==null?null:rel.optJSONObject("data");
        return data!=null&&"token".equals(data.optString("type"))?data.optString("id","").toLowerCase(Locale.ROOT):"";
    }
    static Series parse(JSONObject doc,Pool pool,Range range,long now)throws Exception{
        // GeckoTerminal reorients candle metadata when token=quote: meta.base is the asset being priced.
        JSONObject meta=doc.getJSONObject("meta");
        if(!pool.token.equalsIgnoreCase(meta.getJSONObject("base").optString("address",""))
            || !pool.pairedToken.equalsIgnoreCase(meta.getJSONObject("quote").optString("address","")))throw new IOException("Market data returned a different token.");
        JSONArray rows=doc.getJSONObject("data").getJSONObject("attributes").getJSONArray("ohlcv_list");
        long end=now-now%range.step+range.step, start=end-(long)range.limit*range.step;
        List<Candle> bars=new ArrayList<>();
        for(int i=0;i<Math.min(rows.length(),range.limit+2);i++){
            JSONArray row=rows.getJSONArray(i);if(row.length()!=6)throw new IOException("Invalid market candle.");
            long t=row.getLong(0);double o=row.getDouble(1),h=row.getDouble(2),l=row.getDouble(3),c=row.getDouble(4),v=row.getDouble(5);
            if(t<start||t>now)continue;
            if(t%range.step!=0||!(Double.isFinite(o)&&Double.isFinite(h)&&Double.isFinite(l)&&Double.isFinite(c)&&Double.isFinite(v))
                ||l<=0||l>Math.min(o,c)||h<Math.max(o,c)||v<0)throw new IOException("Invalid market prices.");
            bars.add(new Candle(t,o,h,l,c,v));
        }
        bars.sort(Comparator.comparingLong(c->c.time));
        for(int i=1;i<bars.size();i++)if(bars.get(i-1).time>=bars.get(i).time)throw new IOException("Repeated market candle.");
        if(bars.isEmpty())throw new IOException("No reported trades in this period. Try a longer range.");
        return new Series(pool,bars,range,start,end,now,false);
    }
    static Series load(String address,Range range)throws Exception{
        String token=asset(address),key=token+"/"+range.name();long now=System.currentTimeMillis()/1000;
        Series cached;synchronized(history){cached=history.get(key);}
        if(cached!=null&&now>=cached.fetchedAt&&now-cached.fetchedAt<30)return cached;
        try{
            Series fresh=fetch(token,range,now);
            synchronized(history){history.put(key,fresh);if(history.size()>24)history.remove(history.keySet().iterator().next());}
            return fresh;
        }catch(IOException failure){
            if(cached==null||now<cached.fetchedAt||now-cached.fetchedAt>3600)throw failure;
            return new Series(cached.pool,cached.bars,range,cached.start,cached.end,cached.fetchedAt,true);
        }
    }
    private static Series fetch(String token,Range range,long now)throws Exception{
        Pool pool;
        synchronized(pools){pool=pools.get(token);}
        if(pool==null||now-pool.loadedAt>300||now<pool.loadedAt){
            pool=select(get("tokens/"+token+"/pools?page=1"),token,now);
            synchronized(pools){pools.put(token,pool);if(pools.size()>16)pools.remove(pools.keySet().iterator().next());}
        }
        String path="pools/"+pool.id+"/ohlcv/"+range.unit+"?aggregate="+range.aggregate+"&limit="+range.limit
             +"&currency=usd&token="+pool.side+"&include_empty_intervals=false";
        return parse(get(path),pool,range,now);
    }
    private static JSONObject get(String relative)throws Exception{
        HttpURLConnection c=(HttpURLConnection)new URL(ROOT+relative).openConnection();
        c.setInstanceFollowRedirects(false);c.setConnectTimeout(7000);c.setReadTimeout(11000);
        c.setRequestProperty("Accept","application/json");c.setRequestProperty("User-Agent","GH0ST-Wallet/0.4 Android");c.setUseCaches(false);
        try{
            int status=c.getResponseCode();
            if(status==429)throw new IOException("Price provider is busy. Try again in a minute.");
            if(status!=200)throw new IOException("Price service unavailable (HTTP "+status+").");
            try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buf=new byte[8192];int n;
                while((n=in.read(buf))!=-1){if(out.size()+n>512*1024)throw new IOException("Oversized market response.");out.write(buf,0,n);}
                return new JSONObject(new String(out.toByteArray(),StandardCharsets.UTF_8));
            }
        }finally{c.disconnect();}
    }
}
