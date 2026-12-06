package fyi.gh0st.wallet;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** Public history supplies candidates; token contracts supply all displayed spending limits. */
final class AllowanceDiscovery {
    static final int WINDOW=30000, RANGES_PER_SCAN=6, INDEX_PAGE=12, VISIBLE=6;
    static final int MAX_PAIRS=4096,MAX_SPANS=256,MAX_CACHE_CHARS=768*1024;
    private static final class CacheFull extends IllegalStateException{
        CacheFull(){super("Device history limit reached. This address has additional unchecked history. Use the specific-spender lookup for other grants.");}
    }
    static final String APPROVAL=Payment.hex(Payment.hashText("Approval(address,address,uint256)"));
    private static final String EXECUTE_APPROVAL=ChainCodec.selector("executeApproval((address,address,uint256,uint256,uint256,uint256),bytes)");
    interface Index {
        JSONArray page(String owner,long endBlock,int page,int count)throws Exception;
        default String creation(String owner)throws Exception{return "";}
    }
    private final RobinhoodChain.Transport transport;
    private final Index index;

    AllowanceDiscovery(){this(new RobinhoodRpc(),new Index(){
        public JSONArray page(String owner,long end,int page,int count)throws Exception{return PortfolioIndex.transactions(owner,end,page,count);}
        public String creation(String owner)throws Exception{return PortfolioIndex.creationTransaction(owner);}
    });}
    AllowanceDiscovery(RobinhoodChain.Transport rpc,Index index){this.transport=rpc;this.index=index;}
    private Object call(String method,Object... args)throws Exception {
        JSONArray params=new JSONArray();for(Object arg:args)params.put(arg);
        return transport.request(method,params);
    }
    private static String hex(long n){return "0x"+Long.toHexString(n);}
    private static long number(String q){
        Payment.check(q.matches("0x(?:0|[1-9a-fA-F][0-9a-fA-F]{0,14})"),"Invalid block number.");
        return Long.parseLong(q.substring(2),16);
    }
    private static String hash(String s){return "0x"+ChainCodec.word(s);}
    private static final class Block{
        final long number;final String hash;
        Block(JSONObject b)throws Exception{number=number(b.getString("number"));hash=hash(b.getString("hash"));}
    }
    private Block block(String tag)throws Exception {
        Object raw=call("eth_getBlockByNumber",tag,false);
        if(!(raw instanceof JSONObject))throw new IOException("Robinhood has not returned this block. Try again.");
        Block b=new Block((JSONObject)raw);
        Payment.check("latest".equals(tag)||b.number==number(tag),"Robinhood returned another block.");return b;
    }
    private Block head()throws Exception{
        Payment.check(number((String)call("eth_chainId"))==WalletNetwork.id(),"Expected Robinhood mainnet.");
        return block("latest");
    }
    static final class Pair{
        final String token,spender;final long height;
        Pair(String token,String spender,long height){this.token=Payment.address(token);this.spender=Payment.address(spender);this.height=height;}
    }
    static final class Span{
        long low,high;Span(long low,long high){this.low=low;this.high=high;}
    }
    static final class State{
        final String owner;
        long tip=-1,indexTip=-1,floor=0;
        int indexPage=1;
        boolean indexEnd,reset,creationChecked,pairLimit;
        String tipHash="",notice="";
        final List<Span> ranges=new ArrayList<>();
        final Map<String,Pair> pairs=new TreeMap<>();
        State(String owner){this.owner=Payment.address(owner);Payment.check(!this.owner.equals(Payment.NATIVE),"Enter a nonzero Robinhood address.");}
        private void add(String asset,String spender,long height){
            Pair p=new Pair(asset,spender,height);String key=p.token+p.spender;
            Pair old=pairs.get(key);
            if(old==null&&pairs.size()>=MAX_PAIRS){pairLimit=true;throw new CacheFull();}
            if(old==null||old.height<p.height)pairs.put(key,p);
        }
        private void covered(long low,long high){
            if(ranges.size()>=MAX_SPANS){
                boolean joins=false;
                for(Span span:ranges)if(low<=span.high+1&&high+1>=span.low){joins=true;break;}
                if(!joins)throw new CacheFull();
            }
            ranges.add(new Span(low,high));ranges.sort(Comparator.comparingLong(a->a.low));
            for(int i=1;i<ranges.size();){
                Span a=ranges.get(i-1),b=ranges.get(i);
                if(a.high+1>=b.low){a.high=Math.max(a.high,b.high);ranges.remove(i);}else i++;
            }
        }
        private Span gap(long top,int width){
            long end=top;
            for(int i=ranges.size()-1;i>=0;i--){
                Span r=ranges.get(i);
                if(end>r.high)return new Span(Math.max(Math.max(floor,end-width+1),r.high+1),end);
                if(end>=r.low)end=r.low-1;
                if(end<floor)return null;
            }
            return end<floor?null:new Span(Math.max(floor,end-width+1),end);
        }
        boolean complete(){return !pairLimit&&tip>=floor&&gap(tip,1)==null;}
        long coveredCount(){long n=0;for(Span r:ranges)n+=r.high-r.low+1;return n;}
        String coverage(){
            if(ranges.isEmpty())return "No event ranges checked yet.";
            Span newest=ranges.get(ranges.size()-1);
            String s="Newest range: "+newest.low+"–"+newest.high+".";
            if(ranges.size()>1)s+=" "+coveredCount()+" blocks checked across "+ranges.size()+" ranges.";
            if(complete())s+=" All blocks checked since "+(floor==0?"genesis.":"the verified account deployment.");
            else s+=" Earlier or intervening grants may still be undiscovered.";
            return s;
        }
        String encode()throws Exception{
            JSONArray p=new JSONArray(),r=new JSONArray();
            for(Pair v:pairs.values())p.put(new JSONArray().put(v.token).put(v.spender).put(v.height));
            for(Span v:ranges)r.put(new JSONArray().put(v.low).put(v.high));
            String json=new JSONObject().put("owner",owner).put("tip",tip).put("hash",tipHash).put("indexTip",indexTip)
              .put("indexPage",indexPage).put("indexEnd",indexEnd).put("creationChecked",creationChecked).put("pairLimit",pairLimit).put("floor",floor).put("pairs",p).put("ranges",r).toString();
            Payment.check(json.length()<=MAX_CACHE_CHARS,"Approval cache exceeds its storage limit.");
            return json;
        }
        static State decode(String owner,String raw)throws Exception{
            State state=new State(owner);if(raw==null||raw.isEmpty())return state;
            Payment.check(raw.length()<=MAX_CACHE_CHARS,"Saved approval cache exceeds its storage limit.");
            JSONObject j=new JSONObject(raw);Payment.check(state.owner.equals(j.getString("owner")),"Wrong saved account.");
            state.tip=j.getLong("tip");state.tipHash=hash(j.getString("hash"));state.indexTip=j.getLong("indexTip");
            state.indexPage=j.getInt("indexPage");state.indexEnd=j.getBoolean("indexEnd");state.creationChecked=j.optBoolean("creationChecked");state.pairLimit=j.optBoolean("pairLimit");state.floor=j.getLong("floor");
            JSONArray pairs=j.getJSONArray("pairs"),ranges=j.getJSONArray("ranges");
            Payment.check(pairs.length()<=MAX_PAIRS&&ranges.length()<=MAX_SPANS,"Saved approval history exceeds its record limit.");
            for(int i=0;i<pairs.length();i++){JSONArray v=pairs.getJSONArray(i);state.add(v.getString(0),v.getString(1),v.getLong(2));}
            for(int i=0;i<ranges.length();i++){JSONArray v=ranges.getJSONArray(i);state.covered(v.getLong(0),v.getLong(1));}
            return state;
        }
        List<Pair> sorted(boolean bySpender){
            List<Pair> out=new ArrayList<>(pairs.values());
            out.sort(bySpender?Comparator.comparing((Pair p)->p.spender).thenComparing(p->p.token):
                Comparator.comparing((Pair p)->p.token).thenComparing(p->p.spender));
            return out;
        }
    }

    /** Use an app's known creation receipt only after verifying its address and canonical block. */
    private void deployment(State s,String creationHash)throws Exception{
        if(s.floor!=0||s.creationChecked)return;
        if(creationHash==null||creationHash.isEmpty()){
            String code=(String)call("eth_getCode",s.owner,hex(s.tip));
            if("0x".equals(code)){s.creationChecked=true;return;}
            // Only immutable GH0ST accounts use their deployment as a starting point.
            try{ChainCodec.decodeWallet(code);}catch(IllegalArgumentException foreign){s.creationChecked=true;return;}
            if(index==null)return;
            creationHash=index.creation(s.owner);
            if(creationHash==null||creationHash.isEmpty())return;
        }
        Object raw=call("eth_getTransactionReceipt",hash(creationHash));
        if(!(raw instanceof JSONObject))return;
        JSONObject tx=(JSONObject)raw;
        if(!s.owner.equalsIgnoreCase(tx.optString("contractAddress"))||!"0x1".equals(tx.optString("status"))||
           !creationHash.equalsIgnoreCase(tx.optString("transactionHash")))return;
        Block b=block(tx.getString("blockNumber"));
        if(b.number<=s.tip&&b.hash.equalsIgnoreCase(tx.optString("blockHash"))){
            s.floor=b.number;s.creationChecked=true;
            for(int i=s.ranges.size()-1;i>=0;i--){
                Span range=s.ranges.get(i);
                if(range.high<s.floor)s.ranges.remove(i);else range.low=Math.max(range.low,s.floor);
            }
        }
    }
    private void readLog(State s,JSONObject log,long low,long high)throws Exception{
        if(log.optBoolean("removed"))throw new IOException("A block changed during the scan.");
        JSONArray topics=log.getJSONArray("topics");
        // ERC-721 Approval indexes tokenId in a fourth topic. It is never an ERC-20 spending limit.
        if(topics.length()!=3||!APPROVAL.equalsIgnoreCase(topics.getString(0))||
            !("0x"+ChainCodec.addrWord(s.owner)).equalsIgnoreCase(topics.getString(1)))return;
        String topic=topics.getString(2),data=log.getString("data");
        if(!topic.matches("0x0{24}[a-fA-F0-9]{40}")||!data.matches("0x[a-fA-F0-9]{64}"))return;
        long h=number(log.getString("blockNumber"));
        Payment.check(h>=low&&h<=high,"Robinhood returned an event outside the requested range.");
        String token=Payment.address(log.getString("address")),spender="0x"+topic.substring(26);
        if(!token.equals(Payment.NATIVE)&&!spender.equals(Payment.NATIVE))s.add(token,spender,h);
    }
    private void indexed(State s,long at)throws Exception{
        if(index==null||s.indexEnd||s.indexPage>10000/INDEX_PAGE)return;
        if(s.indexTip<0)s.indexTip=at;
        JSONArray txs=index.page(s.owner,s.indexTip,s.indexPage,INDEX_PAGE);
        for(int i=0;i<txs.length();i++){
            JSONObject tx=txs.getJSONObject(i);
            if(!s.owner.equalsIgnoreCase(tx.optString("from"))&&!s.owner.equalsIgnoreCase(tx.optString("to")))continue;
            String data=tx.optString("input","");
            String method=data.length()>=10?data.substring(0,10):tx.optString("methodId");
            if(!"0x095ea7b3".equalsIgnoreCase(method)&&!EXECUTE_APPROVAL.equalsIgnoreCase(method))continue;
            String txHash=hash(tx.getString("hash"));
            Object raw=call("eth_getTransactionReceipt",txHash);
            if(!(raw instanceof JSONObject))throw new IOException("Receipt unavailable.");
            JSONObject receipt=(JSONObject)raw;
            if(!txHash.equalsIgnoreCase(receipt.getString("transactionHash")))throw new IOException("Receipt hash mismatch.");
            if(!"0x1".equals(receipt.optString("status")))continue;
            Block b=block(receipt.getString("blockNumber"));
            if(b.number>s.indexTip||!b.hash.equalsIgnoreCase(receipt.getString("blockHash")))throw new IOException("Indexed block changed.");
            JSONArray logs=receipt.getJSONArray("logs");
            for(int n=0;n<logs.length();n++)readLog(s,logs.getJSONObject(n),b.number,b.number);
        }
        s.indexPage++;s.indexEnd=txs.length()<INDEX_PAGE;
    }

    State scan(State prior,Long target,String creationHash)throws Exception{
        return scan(prior,target,creationHash,WINDOW,RANGES_PER_SCAN);
    }
    State scan(State prior,Long target,String creationHash,int width,int budget)throws Exception {
        Block anchor=head();
        Payment.check(prior.tip<=anchor.number,"Robinhood is behind the saved scan. Try again.");
        State s=prior.tip<0?new State(prior.owner):State.decode(prior.owner,prior.encode());
        if(s.tip>=0&&!block(hex(s.tip)).hash.equals(s.tipHash)){
            s=new State(prior.owner);s.reset=true;
        }
        s.tip=anchor.number;s.tipHash=anchor.hash;
        try{deployment(s,creationHash);}catch(Exception ignored){/* Scanning from genesis is safe when no receipt is available. */}
        if(target!=null)Payment.check(target>=s.floor&&target<=s.tip,"Choose a block between "+s.floor+" and "+s.tip+".");
        int done=0,tries=0;long end=target==null?s.tip:target;
        while(done<budget&&tries++<budget+5){
            Span gap=s.gap(end,width);if(gap==null)break;
            JSONObject filter=new JSONObject().put("fromBlock",hex(gap.low)).put("toBlock",hex(gap.high))
                .put("topics",new JSONArray().put(APPROVAL).put("0x"+ChainCodec.addrWord(s.owner)));
            JSONArray logs;
            try{
                Object raw=call("eth_getLogs",filter);
                if(!(raw instanceof JSONArray))throw new IOException("Invalid event response.");
                logs=(JSONArray)raw;
                if(logs.length()>=1000)throw new IOException("Event window is too dense.");
            }catch(Exception e){
                if(gap.high>gap.low && width>1){width=(int)Math.max(1,(gap.high-gap.low+1)/2);continue;}
                s.notice="The RPC could not finish this range. Continue to retry.";break;
            }
            try{
                for(int i=0;i<logs.length();i++)readLog(s,logs.getJSONObject(i),gap.low,gap.high);
                s.covered(gap.low,gap.high);done++;
            }catch(CacheFull full){s.notice=full.getMessage();break;}
        }
        if(!s.complete()&&tries>budget+5)s.notice="The RPC could not finish the next range. Try again.";
        try{if(!s.pairLimit)indexed(s,anchor.number);}catch(CacheFull full){s.notice=full.getMessage();}catch(Exception unavailable){s.notice+=(s.notice.isEmpty()?"":" ")+"Address index unavailable. Event scanning still works.";}
        if(s.pairLimit&&s.notice.isEmpty())s.notice=new CacheFull().getMessage();
        Payment.check(block(hex(anchor.number)).hash.equals(anchor.hash),"Robinhood changed blocks during this scan. Try again.");
        return s;
    }

    static final class Grant{
        final Pair pair;final String symbol;final int decimals;final BigInteger limit,balance;
        Grant(Pair p,String symbol,int decimals,BigInteger limit,BigInteger balance){
            this.pair=p;this.symbol=symbol;this.decimals=decimals;this.limit=limit;this.balance=balance;
        }
        String amount(BigInteger value){
            return decimals<0?value+" base units":new BigDecimal(value,decimals).stripTrailingZeros().toPlainString()+" "+symbol;
        }
        String allowance(){
            return limit.equals(BigInteger.ONE.shiftLeft(256).subtract(BigInteger.ONE))?"Unlimited":amount(limit);
        }
    }
    static final class Page{
        final List<Grant> rows=new ArrayList<>();int unavailable;long block;
    }
    private String tokenCall(String token,String data,String tag)throws Exception{
        return (String)call("eth_call",new JSONObject().put("to",token).put("data",data),tag);
    }
    private BigInteger wordCall(String token,String data,String tag)throws Exception{
        return new BigInteger(ChainCodec.word(tokenCall(token,data,tag)),16);
    }
    Page verify(State s,boolean bySpender,int start)throws Exception{
        Block anchor=head();
        Payment.check(s.tip<=anchor.number,"Robinhood is behind the saved approvals. Try again.");
        if(s.tip>=0){
            String savedTipHash=s.tip==anchor.number?anchor.hash:block(hex(s.tip)).hash;
            Payment.check(savedTipHash.equals(s.tipHash),"Approval history changed on Robinhood. Run discovery again.");
        }
        String tag=hex(anchor.number);Page result=new Page();result.block=anchor.number;
        List<Pair> pairs=s.sorted(bySpender);
        Map<String,Grant> tokens=new LinkedHashMap<>();
        for(int i=start;i<Math.min(start+VISIBLE,pairs.size());i++){
            Pair p=pairs.get(i);
            try{
                Grant cached=tokens.get(p.token);
                if(cached==null){
                    BigInteger balance=wordCall(p.token,ChainCodec.selector("balanceOf(address)")+ChainCodec.addrWord(s.owner),tag);
                    int decimals=-1;String symbol="Token";
                    try{BigInteger n=wordCall(p.token,ChainCodec.selector("decimals()"),tag);if(n.compareTo(BigInteger.valueOf(77))<=0)decimals=n.intValue();}catch(Exception ignored){}
                    try{symbol=ChainCodec.symbol(tokenCall(p.token,ChainCodec.selector("symbol()"),tag));}catch(Exception ignored){}
                    cached=new Grant(p,PortfolioData.sym(p.token,symbol),decimals,null,balance);tokens.put(p.token,cached);
                }
                BigInteger limit=wordCall(p.token,ChainCodec.selector("allowance(address,address)")+ChainCodec.addrWord(s.owner)+ChainCodec.addrWord(p.spender),tag);
                result.rows.add(new Grant(p,cached.symbol,cached.decimals,limit,cached.balance));
            }catch(Exception unavailable){result.unavailable++;result.rows.add(new Grant(p,"",0,null,null));}
        }
        Payment.check(block(tag).hash.equals(anchor.hash),"Robinhood changed blocks while reading limits. Refresh.");
        return result;
    }
}
