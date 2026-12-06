package fyi.gh0st.wallet;

import org.json.JSONArray;
import org.json.JSONObject;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.List;

/** Quotes share a verified Robinhood block. Native ETH routes use the trading account’s verified Universal Router policy. */
final class RouteQuotes {
    static final int[] FEES={100,500,3000,10000};
    static final String V2_ROUTER=WalletNetwork.choose("0x89e5db8b5aa49aa85ac63f691524311aeb649eba","0x7a250d5630b4cf539739df2c5dacb4c659f2488d");
    static final String V2_ROUTER_HASH=WalletNetwork.choose("0xbd55ea26b2f8d42a8ff151511cef92a326a9817686899fe96a8a8f81ee7fc55e","0xa324bc7db3d091b6f1a2d526e48a9c7039e03b3cc35f7d44b15ac7a1544c11d2");
    private static final BigInteger ETH=BigInteger.TEN.pow(18), SAMPLE=BigInteger.TEN.pow(15);
    static final class Pool {
        final int fee,spacing;
        final String hook;
        final BigInteger out,gas;
        BigInteger gasWei,net;
        Pool(int fee,BigInteger out,BigInteger gas){this(fee,0,null,out,gas);}
        Pool(int fee,int spacing,String hook,BigInteger out,BigInteger gas){
            this.fee=fee;this.spacing=spacing;this.hook=hook;this.out=out;this.gas=gas;
        }
        boolean v4(){return hook!=null;}
        int requiredVersion(boolean nativePair){return nativePair?(v4()?4:5):2;}
    }
    static final class Reference {
        final boolean viaWeth;final BigInteger out;
        Reference(boolean viaWeth,BigInteger out){this.viaWeth=viaWeth;this.out=out;}
    }
    final List<Pool> pools=new ArrayList<>();
    final List<Reference> references=new ArrayList<>();
    final BigInteger block,gasPrice;
    final String blockHash;
    BigInteger quoteTime;
    boolean hasConversion,v2Checked;
    int referenceCount;
    RouteQuotes(BigInteger block,String hash,BigInteger gasPrice){this.block=block;blockHash=hash;this.gasPrice=gasPrice;}

    // Pools are already ranked by the available execution price.
    Pool preferred(int version,boolean nativePair){
        for(Pool pool:pools)if(version>=pool.requiredVersion(nativePair))return pool;
        return pools.isEmpty()?null:pools.get(0);
    }
    int lowestVersion(boolean nativePair){
        int version=5;
        for(Pool pool:pools)version=Math.min(version,pool.requiredVersion(nativePair));
        return version;
    }
    static RouteQuotes compare(String in,String out,BigInteger amount)throws Exception {
        return load(new RobinhoodRpc(),in,out,amount,"latest");
    }
    private static Object rpc(RobinhoodRpc rpc,String method,Object... params)throws Exception{
        JSONArray p=new JSONArray();for(Object item:params)p.put(item);
        return rpc.request(method,p);
    }
    private static BigInteger qty(Object value){
        Payment.check(value instanceof String&&((String)value).matches("0x(?:0|[1-9a-fA-F][0-9a-fA-F]{0,63})"),"Invalid Robinhood quantity.");
        return new BigInteger(((String)value).substring(2),16);
    }
    private static boolean pinned(RobinhoodRpc rpc,String address,String expected,String tag)throws Exception{
        return expected.equals(ChainCodec.hash((String)rpc(rpc,"eth_getCode",address,tag)));
    }
    static RouteQuotes load(RobinhoodRpc rpc,String input,String output,BigInteger amount,String tag)throws Exception{
        String in=Payment.address(input),out=Payment.address(output);
        boolean nativePair=NativeSwap.pair(in,out);
        if(nativePair)Payment.check(amount!=null&&amount.signum()>0&&amount.bitLength()<=128,"Enter a positive ETH swap amount below 2^128 base units.");
        else DexRouter.requireRoute(in,out,amount,DexRouter.DEFAULT_FEE);
        Payment.check(qty(rpc(rpc,"eth_chainId")).equals(BigInteger.valueOf(Payment.ROBINHOOD)),"Wrong quote network.");
        JSONObject anchor=(JSONObject)rpc(rpc,"eth_getBlockByNumber",tag,false);
        String pinned=anchor.getString("number"),hash="0x"+ChainCodec.word(anchor.getString("hash"));
        BigInteger price=qty(rpc(rpc,"eth_gasPrice"));
        Payment.check(price.signum()>0,"No Robinhood gas price available.");
        RouteQuotes result=new RouteQuotes(qty(pinned),hash,price);
        result.quoteTime=qty(anchor.get("timestamp"));
        if(nativePair){
            result.nativePools(rpc,in,out,amount,pinned);
            result.checkBlock(rpc,pinned);
            return result;
        }
        Payment.check(pinned(rpc,DexRouter.ROUTER,DexRouter.ROUTER_HASH,pinned)&&pinned(rpc,DexRouter.QUOTER,DexRouter.QUOTER_HASH,pinned),
                "Robinhood swap contracts differ from the verified versions.");
        result.v2Checked=pinned(rpc,V2_ROUTER,V2_ROUTER_HASH,pinned);
        List<String> targets=new ArrayList<>(),data=new ArrayList<>();
        for(int fee:FEES){
            targets.add(DexRouter.QUOTER);data.add(DexRouter.quoteData(in,out,amount,fee));
        }
        boolean via=!in.equals(DexRouter.WETH)&&!out.equals(DexRouter.WETH);
        if(result.v2Checked){
            targets.add(V2_ROUTER);data.add(v2Data(amount,in,out));result.referenceCount++;
            if(via){targets.add(V2_ROUTER);data.add(v2Data(amount,in,DexRouter.WETH,out));result.referenceCount++;}
        }
        // Price the variable execution gas for every route using the same small WETH quote.
        // When output is WETH it already uses the same units as the ETH gas payer.
        int conversionStart=data.size();
        if(!out.equals(DexRouter.WETH)){
            for(int fee:new int[]{100,500}){
                targets.add(DexRouter.QUOTER);
                data.add(DexRouter.quoteData(DexRouter.WETH,out,SAMPLE,fee));
            }
        }
        String[] replies=rpc.quoteCalls(targets.toArray(new String[0]),data.toArray(new String[0]),pinned);
        for(int i=0;i<FEES.length;i++){
            if(replies[i]==null)continue;
            BigInteger[] parsed=DexRouter.decodeV3(replies[i]);
            result.pools.add(new Pool(FEES[i],parsed[0],parsed[1]));
        }
        for(int i=0;i<result.referenceCount;i++){
            String reply=replies[FEES.length+i];
            if(reply!=null){
                BigInteger quoted=v2Out(reply,amount,i+2);
                if(quoted.signum()>0)result.references.add(new Reference(i==1,quoted));
            }
        }
        BigInteger outputPerEth=out.equals(DexRouter.WETH)?ETH:null;
        for(int i=conversionStart;i<replies.length;i++){
            if(replies[i]!=null){outputPerEth=DexRouter.decodeV3(replies[i])[0].multiply(ETH).divide(SAMPLE);break;}
        }
        result.rank(outputPerEth);
        result.checkBlock(rpc,pinned);
        return result;
    }
    private void checkBlock(RobinhoodRpc rpc,String pinned)throws Exception{
        JSONObject again=(JSONObject)rpc(rpc,"eth_getBlockByNumber",pinned,false);
        Payment.check(pinned.equals(again.getString("number"))&&blockHash.equalsIgnoreCase(again.getString("hash")),"Quote block changed. Compare again.");
    }
    private void nativePools(RobinhoodRpc rpc,String in,String out,BigInteger amount,String tag)throws Exception{
        boolean buy=Payment.NATIVE.equals(in);
        String token=buy?out:in;
        Payment.check(pinned(rpc,WebsiteRoute.CURRENT,NativeSwap.ROUTER_HASH,tag)
                &&pinned(rpc,NativeSwap.QUOTER,NativeSwap.QUOTER_HASH,tag)
                &&pinned(rpc,DexRouter.QUOTER,DexRouter.QUOTER_HASH,tag),"Robinhood swap contracts differ from the verified versions.");
        List<String> targets=new ArrayList<>(),calls=new ArrayList<>();
        List<Pool> candidates=new ArrayList<>();
        int[] spacing={1,10,60,200};
        for(int i=0;i<FEES.length;i++){
            if(!DexRouter.WETH.equals(token)){
                targets.add(DexRouter.QUOTER);calls.add(DexRouter.quoteData(buy?DexRouter.WETH:in,buy?out:DexRouter.WETH,amount,FEES[i]));
                candidates.add(new Pool(FEES[i],null,null));
            }
            targets.add(NativeSwap.QUOTER);calls.add(NativeSwap.quoteV4(token,buy,FEES[i],spacing[i],Payment.NATIVE,amount));
            candidates.add(new Pool(FEES[i],spacing[i],Payment.NATIVE,null,null));
        }
        if(NativeSwap.GH0ST.equals(token)){
            targets.add(NativeSwap.QUOTER);calls.add(NativeSwap.quoteV4(token,buy,0,200,NativeSwap.GH0ST_HOOK,amount));
            candidates.add(new Pool(0,200,NativeSwap.GH0ST_HOOK,null,null));
        }
        String[] quotes=rpc.quoteCalls(targets.toArray(new String[0]),calls.toArray(new String[0]),tag);
        for(int i=0;i<quotes.length;i++){
            if(quotes[i]==null)continue;
            Pool route=candidates.get(i);
            if(route.v4()){
                String q=quotes[i];Payment.check(q.matches("0x[0-9a-fA-F]{128}"),"Invalid V4 quote from Robinhood.");
                BigInteger received=new BigInteger(q.substring(2,66),16),gas=new BigInteger(q.substring(66),16);
                if(received.signum()>0&&received.bitLength()<=128&&gas.signum()>0)pools.add(new Pool(route.fee,route.spacing,route.hook,received,gas));
            }else{
                BigInteger[] q=DexRouter.decodeV3(quotes[i]);
                if(q[0].bitLength()<=128)pools.add(new Pool(route.fee,q[0],q[1]));
            }
        }
        rank(buy?null:ETH);
    }
    void rank(BigInteger outputPerEth) {
        hasConversion=outputPerEth!=null&&outputPerEth.signum()>0;
        for(Pool pool:pools){
            pool.gasWei=pool.gas.multiply(gasPrice);
            pool.net=hasConversion?pool.out.subtract(pool.gasWei.multiply(outputPerEth).add(ETH.subtract(BigInteger.ONE)).divide(ETH)):null;
        }
        pools.sort((a,b)->{
            int price=(hasConversion?b.net:b.out).compareTo(hasConversion?a.net:a.out);
            if(price!=0)return price;
            int gas=a.gas.compareTo(b.gas);return gas!=0?gas:Integer.compare(a.fee,b.fee);
        });
        references.sort((a,b)->b.out.compareTo(a.out));
    }
    static String v2Data(BigInteger amount,String... path){
        StringBuilder s=new StringBuilder("0xd06ca61f").append(ChainCodec.uintWord(amount))
                .append(ChainCodec.uintWord(BigInteger.valueOf(64))).append(ChainCodec.uintWord(BigInteger.valueOf(path.length)));
        for(String token:path)s.append(ChainCodec.addrWord(token));
        return s.toString();
    }
    static BigInteger v2Out(String s,BigInteger input,int pathLength){
        Payment.check(s!=null&&s.length()==2+64*(2+pathLength)&&s.matches("0x[0-9a-fA-F]+")
                &&new BigInteger(s.substring(2,66),16).equals(BigInteger.valueOf(32))
                &&new BigInteger(s.substring(66,130),16).equals(BigInteger.valueOf(pathLength))
                &&new BigInteger(s.substring(130,194),16).equals(input),"Malformed Uniswap V2 quote.");
        BigInteger result=new BigInteger(s.substring(s.length()-64),16);
        return result;
    }
}
