package fyi.gh0st.wallet;

import org.json.JSONArray;
import org.json.JSONObject;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.*;

/** Address-based reads. Holdings use chain data; the explorer supplies candidate contracts and indexed activity. */
final class PortfolioData {
    static final int PAGE_SIZE=20, POSITIONS_PER_PAGE=8;
    static final String V3=WalletNetwork.choose("0x73991a25c818bf1f1128deaab1492d45638de0d3","0xc36442b4a4522e871399cd717abdd847ab11fe88"), GH0ST="0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559";
    static final String MORPHO="0xbeeff033f34c046626b8d0a041844c5d1a5409dd";
    static final String LEUSD="0x014062aaa1f4a37a9e91fdba709c62edf2afc3c9";
    enum Section{
        TOKENS("Tokens",PortfolioIndex.Listing.TOKENS),NFTS("NFTs · ERC-721",PortfolioIndex.Listing.ERC721),
        MULTI("NFTs · ERC-1155",PortfolioIndex.Listing.ERC1155),DEFI("DeFi positions",null),
        TXS("History · transactions",PortfolioIndex.Listing.TRANSACTIONS),TRANSFERS("History · tokens",PortfolioIndex.Listing.TOKENS),
        TRANSFER721("History · ERC-721",PortfolioIndex.Listing.ERC721),TRANSFER1155("History · ERC-1155",PortfolioIndex.Listing.ERC1155);
        final String title;final PortfolioIndex.Listing listing;
        Section(String title,PortfolioIndex.Listing listing){this.title=title;this.listing=listing;}
        boolean history(){return ordinal()>=TXS.ordinal();}
    }
    static final class Row{
        final String key,title,value,detail;
        Row(String key,String title,String value,String detail){this.key=key;this.title=title;this.value=value;this.detail=detail;}
    }
    static final class Page{
        final List<Row> rows=new ArrayList<>();
        final Set<String> examined=new LinkedHashSet<>();
        boolean more=false;int unavailable=0;String warning="";
    }
    final PortfolioRpc chain;
    PortfolioData(String owner)throws Exception{chain=new PortfolioRpc(owner);}
    Page read(Section section,int page,Set<String> previouslyExamined)throws Exception{
        if(page<1||(long)page*PAGE_SIZE>10000)throw new IllegalArgumentException("The explorer’s pagination limit was reached.");
        Page result=new Page();
        if(section==Section.DEFI)defi(result,page);
        else{
            JSONArray indexed;
            try{indexed=PortfolioIndex.page(section.listing,chain.owner,chain.block,page,PAGE_SIZE);}
            catch(Exception e){
                if(section!=Section.TOKENS||page!=1)throw e;
                indexed=new JSONArray();result.warning="The address index is unavailable. Only the built-in tokens could be checked.";
            }
            result.more=indexed.length()==PAGE_SIZE;
            if(section.history())history(result,section,indexed,previouslyExamined);
            else holdings(result,section,page,indexed,previouslyExamined);
        }
        chain.checkAnchor();
        return result;
    }
    static BigInteger number(String value){
        if(value==null||!value.matches("(?:0|[1-9][0-9]{0,77})"))throw new IllegalArgumentException("Invalid indexed number.");
        BigInteger n=new BigInteger(value);if(n.bitLength()>256)throw new IllegalArgumentException("Invalid indexed number.");return n;
    }
    static int boundedInt(BigInteger value){
        if(value.signum()<0||value.bitLength()>31)throw new IllegalArgumentException("Integer exceeds its supported range.");
        return value.intValue();
    }
    static long boundedLong(BigInteger value){
        if(value.signum()<0||value.bitLength()>63)throw new IllegalArgumentException("Number exceeds its supported range.");
        return value.longValue();
    }
    static String clean(String value){
        if(value==null||!value.matches("[A-Za-z0-9][A-Za-z0-9 ._+/$-]{0,30}"))return "";
        return value;
    }
    static String amount(BigInteger n,int decimals){return new BigDecimal(n,decimals).stripTrailingZeros().toPlainString();}
    static String sym(String address,String untrusted){
        if(!WalletNetwork.ethereum && address.equals(GH0ST))return "GH0ST";
        if(address.equals(DexRouter.WETH))return "WETH";
        if(address.equals(DexRouter.USDG))return WalletNetwork.choose("USDG","USDC");
        if(!WalletNetwork.ethereum && address.equals(LEUSD))return "leUSD";
        String label=clean(untrusted);
        if(label.isEmpty())return "Token";
        for(String reserved:new String[]{"ETH","GH0ST","WETH",WalletNetwork.choose("USDG","USDC"),"leUSD"})if(reserved.equalsIgnoreCase(label))return "Unverified "+label;
        return label;
    }
    static BigInteger word(String hex){
        if(hex==null||!hex.matches("0x[0-9a-fA-F]{64}"))throw new IllegalArgumentException("The contract returned an invalid balance.");
        return new BigInteger(hex.substring(2),16);
    }
    static String abiAddress(String hex){
        if(hex==null||!hex.matches("0x0{24}[0-9a-fA-F]{40}"))throw new IllegalArgumentException("Invalid contract address response.");
        return Payment.address("0x"+hex.substring(26).toLowerCase(Locale.ROOT));
    }
    private static PortfolioRpc.Query query(String token,String selector,String args){return new PortfolioRpc.Query(token,selector+args);}
    private static final class Asset{
        final String token,id,metadata;
        Asset(String token,String id,String metadata){this.token=token;this.id=id;this.metadata=metadata;}
        String key(){return token+":"+id;}
    }
    private Asset candidate(JSONObject event,Section s)throws Exception{
        String from=event.optString("from"),to=event.optString("to");
        if(!chain.owner.equalsIgnoreCase(from)&&!chain.owner.equalsIgnoreCase(to))throw new IllegalArgumentException("Unrelated transfer row.");
        if(number(event.getString("blockNumber")).compareTo(BigInteger.valueOf(chain.block))>0)throw new IllegalArgumentException("Index passed snapshot.");
        String token=Payment.address(event.optString("contractAddress").toLowerCase(Locale.ROOT));
        if(token.equals(Payment.NATIVE))throw new IllegalArgumentException("Invalid token.");
        return new Asset(token,s==Section.TOKENS?"":number(event.optString("tokenID")).toString(),event.optString("tokenSymbol"));
    }
    private void holdings(Page dst,Section s,int page,JSONArray events,Set<String> previous)throws Exception{
        Map<String,Asset> assets=new LinkedHashMap<>();
        if(s==Section.TOKENS&&page==1){
            String raw=chain.nativeBalance();
            dst.rows.add(new Row("native","Ether",amount(new BigInteger(raw),18)+" ETH",WalletNetwork.label("Robinhood native balance")));
            String[] defaults=WalletNetwork.ethereum?new String[]{DexRouter.WETH,DexRouter.USDG}:new String[]{GH0ST,DexRouter.WETH,DexRouter.USDG};
            for(String addr:defaults){Asset t=new Asset(addr,"","");assets.put(t.key(),t);}
        }
        for(int i=0;i<events.length();i++)try{
            Asset t=candidate(events.getJSONObject(i),s);
            if(!previous.contains(t.key()))assets.put(t.key(),t);
        }catch(Exception malformed){dst.unavailable++;}
        List<PortfolioRpc.Query> calls=new ArrayList<>();
        String ownerWord=ChainCodec.addrWord(chain.owner);
        for(Asset t:assets.values()){
            if(s==Section.TOKENS){
                calls.add(query(t.token,"0x70a08231",ownerWord));
                calls.add(query(t.token,"0x313ce567",""));calls.add(query(t.token,"0x95d89b41",""));
            }else if(s==Section.NFTS)calls.add(query(t.token,"0x6352211e",ChainCodec.uintWord(new BigInteger(t.id))));
            else calls.add(query(t.token,"0x00fdd58e",ownerWord+ChainCodec.uintWord(new BigInteger(t.id))));
        }
        List<String> answers=chain.calls(calls);int idx=0;
        for(Asset t:assets.values()){
            int n=idx; idx+=s==Section.TOKENS?3:1;
            try{
                if(s==Section.TOKENS){
                    BigInteger bal=word(answers.get(n));
                    if(bal.signum()>0){
                        String symbol="";
                        try{symbol=ChainCodec.symbol(answers.get(n+2));}catch(Exception absent){/* raw units remain valid */}
                        String unit=sym(t.token,symbol),quantity=bal+" base units";
                        try{int dec=boundedInt(word(answers.get(n+1)));if(dec<=77)quantity=amount(bal,dec)+" "+unit;}catch(Exception absent){/* raw units remain valid */}
                        dst.rows.add(new Row(t.key(),unit,quantity,t.token));
                    }
                }else{
                    boolean nft=s==Section.NFTS;
                    BigInteger quantity=nft?(chain.owner.equals(abiAddress(answers.get(n)))?BigInteger.ONE:BigInteger.ZERO):word(answers.get(n));
                    if(quantity.signum()>0){
                        String symbol=clean(t.metadata);
                        dst.rows.add(new Row(t.key(),symbol.isEmpty()?"NFT":symbol,"#"+t.id+(nft?"":" · "+quantity+" held"),t.token));
                    }
                }
                dst.examined.add(t.key());
            }catch(Exception unsupported){dst.unavailable++;}
        }
    }
    private void history(Page dst,Section s,JSONArray events,Set<String> previous){
        for(int i=0;i<events.length();i++)try{
            JSONObject e=events.getJSONObject(i);Row row=transfer(chain.owner,chain.block,s,e);
            if(!previous.contains(row.key)&&dst.examined.add(row.key))dst.rows.add(row);
        }catch(Exception malformed){dst.unavailable++;}
    }
    static Row transfer(String owner,long anchor,Section s,JSONObject e)throws Exception{
        boolean accountTx=s==Section.TXS;
        String hash="0x"+ChainCodec.word(e.getString("hash"));
        String from=Payment.address(e.getString("from").toLowerCase(Locale.ROOT));
        String target=e.optString("to","");
        String to=target.isEmpty()&&accountTx?"":Payment.address(target.toLowerCase(Locale.ROOT));
        if(!owner.equals(from)&&!owner.equals(to))throw new IllegalArgumentException("Unrelated history.");
        long block=boundedLong(number(e.getString("blockNumber")));
        if(block>anchor)throw new IllegalArgumentException("Index passed snapshot.");
        boolean outgoing=owner.equals(from),self=outgoing&&owner.equals(to);
        String key=hash,asset="",label=self?"Self transfer":outgoing?"Sent":"Received",quantity;
        if(accountTx){
            BigInteger value=number(e.getString("value"));quantity=amount(value,18)+" ETH";
            String status=e.optString("isError","");
            if("1".equals(status)){label="Failed transaction";quantity="Reverted";}
            else if(!"0".equals(status)){label="Transaction";quantity="Status unverified";}
            else if(to.isEmpty())label="Contract creation";
            else if(value.signum()==0)label="Contract interaction";
        }else{
            asset=Payment.address(e.getString("contractAddress").toLowerCase(Locale.ROOT));
            key=hash+":"+number(e.getString("logIndex"));
            if(s==Section.TRANSFERS){
                BigInteger value=number(e.getString("value"));int decimals=boundedInt(number(e.getString("tokenDecimal")));
                if(decimals>77)throw new IllegalArgumentException("Invalid decimals.");
                quantity=amount(value,decimals)+" "+sym(asset,e.optString("tokenSymbol",""));
            }else{
                String id=number(e.getString("tokenID")).toString();key+=":"+id;
                quantity="NFT #"+id;
                if(s==Section.TRANSFER1155)quantity+=" × "+number(e.getString("tokenValue"));
            }
        }
        String party=outgoing?to:from;
        return new Row(key,label,quantity,"Block "+block+"  ·  "+(outgoing?"To ":"From ")+(party.isEmpty()?"new contract":party)
            +(asset.isEmpty()?"":"\nToken "+asset)+"\n"+hash);
    }
    private void defi(Page dst,int page)throws Exception{
        String owner=ChainCodec.addrWord(chain.owner);
        List<PortfolioRpc.Query> balances=new ArrayList<>();
        balances.add(query(V3,"0x70a08231",owner));
        if(!WalletNetwork.ethereum)balances.add(query(MORPHO,"0x70a08231",owner));
        List<String> totals=chain.calls(balances);
        if(!WalletNetwork.ethereum && page==1){
            try{
                BigInteger shares=word(totals.get(1));
                if(shares.signum()>0){
                    List<String> meta=chain.calls(Arrays.asList(query(MORPHO,"0x38d52e0f",""),query(MORPHO,"0x313ce567",""),
                        query(DexRouter.USDG,"0x313ce567",""),query(MORPHO,"0x07a2d13a",ChainCodec.uintWord(shares))));
                    if(!abiAddress(meta.get(0)).equals(DexRouter.USDG))throw new IllegalArgumentException("Unexpected vault asset.");
                    int shareDecimals=boundedInt(word(meta.get(1))),assetDecimals=boundedInt(word(meta.get(2)));
                    if(shareDecimals>77||assetDecimals>77)throw new IllegalArgumentException("Invalid vault decimals.");
                    dst.rows.add(new Row(MORPHO,"Morpho USDG vault",amount(word(meta.get(3)),assetDecimals)+" USDG equivalent",
                        amount(shares,shareDecimals)+" shares\n"+MORPHO));
                }
            }catch(Exception unsupported){dst.unavailable++;}
        }
        BigInteger count;
        try{count=word(totals.get(0));}catch(Exception unsupported){dst.unavailable++;return;}
        BigInteger first=BigInteger.valueOf((long)(page-1)*POSITIONS_PER_PAGE);
        List<PortfolioRpc.Query> ids=new ArrayList<>();
        for(int i=0;i<POSITIONS_PER_PAGE;i++){
            BigInteger offset=first.add(BigInteger.valueOf(i));if(offset.compareTo(count)>=0)break;
            ids.add(query(V3,"0x2f745c59",owner+ChainCodec.uintWord(offset)));
        }
        dst.more=first.add(BigInteger.valueOf(ids.size())).compareTo(count)<0;
        List<String> tokens=chain.calls(ids),valid=new ArrayList<>();List<PortfolioRpc.Query> positions=new ArrayList<>();
        for(String id:tokens)try{
            String hex=ChainCodec.uintWord(word(id));valid.add(hex);positions.add(query(V3,"0x99fbab88",hex));positions.add(query(V3,"0x6352211e",hex));
        }catch(Exception malformed){dst.unavailable++;}
        List<String> result=chain.calls(positions);
        for(int i=0;i<valid.size();i++)try{
            String data=result.get(2*i);
            if(!chain.owner.equals(abiAddress(result.get(2*i+1)))||data==null||!data.matches("0x[0-9a-fA-F]{768}"))throw new IllegalArgumentException("Position data unavailable.");
            String t0=abiAddress(slot(data,2)),t1=abiAddress(slot(data,3)),id=new BigInteger(valid.get(i),16).toString();
            BigInteger fee=word(slot(data,4)),liquidity=word(slot(data,7));
            dst.rows.add(new Row(V3+":"+id,"Uniswap V3 · #"+id,new BigDecimal(fee,4).stripTrailingZeros().toPlainString()+"% pool fee",
                "Token 0 "+t0+"\nToken 1 "+t1+"\nLiquidity units "+liquidity));
        }catch(Exception malformed){dst.unavailable++;}
    }
    private static String slot(String data,int index){return "0x"+data.substring(2+64*index,66+64*index);}
}
