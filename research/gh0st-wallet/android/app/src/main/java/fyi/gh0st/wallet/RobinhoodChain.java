package fyi.gh0st.wallet;

import org.json.JSONArray;
import org.json.JSONObject;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Blocking calls: invoke only on a worker. All network numbers are exact integers in base units. */
final class RobinhoodChain {
    interface Transport { Object request(String method,JSONArray params) throws Exception; }
    static final BigInteger PAYMENT_GAS_BUDGET=BigInteger.valueOf(6500000);
    static final BigInteger ACTION_GAS_BUDGET=BigInteger.valueOf(8000000);
    private static final BigInteger ZERO=BigInteger.ZERO, ONE=BigInteger.ONE;
    private final Transport rpc;
    private HomeScan homeScan;
    RobinhoodChain() {this(new RobinhoodRpc());}
    RobinhoodChain(Transport client) {rpc=client;}

    private Object rpc(String method,Object... params) throws Exception {
        JSONArray arr=new JSONArray();
        for(Object p:params)arr.put(p);
        return rpc.request(method,arr);
    }
    private static void check(boolean ok,String message) {Payment.check(ok,message);}
    private static String nonzero(String a) {String normalized=Payment.address(a);check(!normalized.equals(Payment.NATIVE),"A nonzero address is required.");return normalized;}
    static BigInteger swapFeeCap(BigInteger market){return ACTION_GAS_BUDGET.multiply(actionGasPrice(market));}
    private static BigInteger actionGasPrice(BigInteger market){return plusPercent(market,10);}
    private static boolean present(String s) {return s!=null && !s.isEmpty();}
    private static String str(Object x) {check(x instanceof String,"Invalid network response.");return (String)x;}
    private static JSONObject obj(Object x) {check(x instanceof JSONObject,"The network has no matching record.");return (JSONObject)x;}
    private static String normalizedHash(Object raw) {return "0x"+ChainCodec.word(str(raw));}
    private static BigInteger quantity(Object value) {
        String raw=str(value);
        check(raw.matches("0x(?:0|[1-9a-fA-F][0-9a-fA-F]{0,63})"),"Invalid network quantity.");
        return new BigInteger(raw.substring(2),16);
    }
    private static BigInteger integerWord(Object raw) {return new BigInteger(ChainCodec.word(str(raw)),16);}
    private static BigInteger plusPercent(BigInteger n,int percent) {return n.multiply(BigInteger.valueOf(100L+percent)).add(BigInteger.valueOf(99)).divide(BigInteger.valueOf(100));}
    private static final class Anchor {
        final String tag,hash;
        final BigInteger number,time;
        Anchor(JSONObject b) throws Exception {
            tag=b.getString("number");number=quantity(tag);hash=normalizedHash(b.get("hash"));time=quantity(b.get("timestamp"));
        }
    }
    private void network() throws Exception {
        check(quantity(rpc("eth_chainId")).equals(BigInteger.valueOf(Payment.ROBINHOOD)),WalletNetwork.label("RPC is not Robinhood mainnet (4663)."));
    }
    private Anchor head() throws Exception {
        network();
        return new Anchor(obj(rpc("eth_getBlockByNumber","latest",false)));
    }
    private void canonical(String tag,String hash) throws Exception {
        JSONObject b=obj(rpc("eth_getBlockByNumber",tag,false));
        check(tag.equals(b.opt("number")) && hash.equals(normalizedHash(b.get("hash"))),"Block changed. Refresh the transaction review.");
    }
    private String call(String to,String data,String tag) throws Exception {return str(rpc("eth_call",new JSONObject().put("to",to).put("data",data),tag));}
    private BigInteger balance(String address,String tag) throws Exception {return quantity(rpc("eth_getBalance",address,tag));}
    String spenderDescription(String spender,BigInteger reviewedBlock) {
        try{
            String runtime=code(nonzero(spender),"0x"+reviewedBlock.toString(16));
            if(runtime.equals("0x"))return "No contract code at review. This address can use the allowance directly.";
            if(DexRouter.ROUTER.equalsIgnoreCase(spender)&&DexRouter.ROUTER_HASH.equals(ChainCodec.hash(runtime)))
                return WalletNetwork.label("Matches the pinned Robinhood Uniswap router code.");
            return "Contract address. This wallet has no verified identity for its code.";
        }catch(Exception unavailable){return "Contract identity unavailable. Check this spender independently.";}
    }
    private String code(String address,String tag) throws Exception {return str(rpc("eth_getCode",address,tag));}
    private BigInteger gasPrice() throws Exception {
        BigInteger n=quantity(rpc("eth_gasPrice"));check(n.signum()>0,WalletNetwork.label("Robinhood returned no usable gas price."));return n;
    }
    private BigInteger gasNonce(String address) throws Exception {
        BigInteger nonce=quantity(rpc("eth_getTransactionCount",address,"latest"));
        check(nonce.equals(quantity(rpc("eth_getTransactionCount",address,"pending"))),"A fee-account transaction is already pending. Wait for its receipt.");
        return nonce;
    }
    private BigInteger tokenBalance(String token,String account,String tag) throws Exception {
        return integerWord(call(token,ChainCodec.selector("balanceOf(address)")+ChainCodec.addrWord(account),tag));
    }

    private BigInteger allowanceAt(String token,String owner,String spender,String tag)throws Exception {
        return integerWord(call(token,ChainCodec.selector("allowance(address,address)")+ChainCodec.addrWord(owner)+ChainCodec.addrWord(spender),tag));
    }
    BigInteger allowance(String token,String account,String spender)throws Exception {
        Anchor a=head();BigInteger value=allowanceAt(nonzero(token),nonzero(account),nonzero(spender),a.tag);
        canonical(a.tag,a.hash);return value;
    }
    String pinnedDexCall(String data)throws Exception {
        Anchor a=head();
        check(ChainCodec.hash(code(DexRouter.ROUTER,a.tag)).equals(DexRouter.ROUTER_HASH)
                &&ChainCodec.hash(code(DexRouter.QUOTER,a.tag)).equals(DexRouter.QUOTER_HASH),WalletNetwork.label("Robinhood DEX contract code changed."));
        String result=call(DexRouter.QUOTER,data,a.tag);canonical(a.tag,a.hash);return result;
    }

    static final class Snapshot {
        final BigInteger block,timestamp,gasPrice,accountBalance,payerBalance,tokenBalance;
        final String tokenSymbol;
        final int tokenDecimals;
        Snapshot(Anchor a,BigInteger price,BigInteger funds,BigInteger fees,BigInteger tokens,String symbol,int decimals) {
            block=a.number;timestamp=a.time;gasPrice=price;accountBalance=funds;payerBalance=fees;
            tokenBalance=tokens;tokenSymbol=symbol;tokenDecimals=decimals;
        }
    }
    String[] tokenIdentity(String address)throws Exception{
        Anchor block=head();String token=nonzero(address);
        check(!code(token,block.tag).equals("0x"),WalletNetwork.label("No contract at this address on Robinhood."));
        String name="",symbol="";
        try{name=ChainCodec.tokenName(call(token,"0x06fdde03",block.tag));}catch(Exception unavailable){}
        try{symbol=ChainCodec.symbol(call(token,"0x95d89b41",block.tag));}catch(Exception unavailable){}
        if("Token".equals(symbol))symbol="";
        canonical(block.tag,block.hash);
        return new String[]{name,symbol};
    }
    Snapshot snapshot(String account,String payer,String token) throws Exception {
        Anchor a=head();
        BigInteger funds=present(account)?balance(nonzero(account),a.tag):null;
        BigInteger fees=present(payer)?balance(nonzero(payer),a.tag):null;
        Snapshot result=withAsset(a,account,token,gasPrice(),funds,fees);
        canonical(a.tag,a.hash);
        return result;
    }
    private Snapshot withAsset(Anchor a,String account,String token,BigInteger price,BigInteger funds,BigInteger fees)throws Exception{
        BigInteger tokens=null;String symbol=null;int decimals=-1;
        if(present(token)&&!Payment.address(token).equals(Payment.NATIVE)) {
            token=nonzero(token);
            check(!code(token,a.tag).equals("0x"),WalletNetwork.label("This token address has no contract on Robinhood."));
            if(present(account))tokens=tokenBalance(token,nonzero(account),a.tag);
            try {
                BigInteger d=integerWord(call(token,ChainCodec.selector("decimals()"),a.tag));
                if(d.bitLength()<=8)decimals=d.intValue();
            } catch(Exception unsupported) {decimals=-1;}
            try {symbol=ChainCodec.symbol(call(token,ChainCodec.selector("symbol()"),a.tag));}
            catch(Exception unsupported) {symbol="Token";}
        }
        return new Snapshot(a,price,funds,fees,tokens,symbol,decimals);
    }
    static final class HomeAccount {
        final String address;
        final int version;
        final boolean fee;
        final BigInteger balance;
        HomeAccount(String address,int version,boolean fee,BigInteger balance){
            this.address=address;this.version=version;this.fee=fee;this.balance=balance;
        }
    }
    static final class HomeBalances {
        final Snapshot selected;
        final List<HomeAccount> accounts;
        final BigInteger total;
        final boolean discoveryComplete;
        final String tokenError;
        HomeBalances(Snapshot selected,List<HomeAccount> accounts,BigInteger total,boolean discoveryComplete,String tokenError){
            this.selected=selected;this.accounts=Collections.unmodifiableList(accounts);this.total=total;
            this.discoveryComplete=discoveryComplete;this.tokenError=tokenError;
        }
    }
    /** The fee signer can create more than one smart account. Scan a bounded page per refresh. */
    private static final class HomeScan {
        final String key,payer;
        final Map<String,Integer> owned=new LinkedHashMap<>();
        final LinkedHashSet<String> checkedVerifiers=new LinkedHashSet<>();
        BigInteger next=ZERO;
        Anchor anchor;
        HomeScan(String key,String payer){this.key=key;this.payer=payer;}
    }
    private HomeScan resumeHomeScan(String key,String payer,Anchor current){
        HomeScan scan=new HomeScan(key,payer),old=homeScan;
        if(old==null||!key.equals(old.key)||!payer.equals(old.payer)||old.anchor.number.compareTo(current.number)>0)return scan;
        try{
            if(old.anchor.number.equals(current.number)){
                if(!old.anchor.hash.equals(current.hash))return scan;
            }else canonical(old.anchor.tag,old.anchor.hash);
        }catch(Exception changedOrUnavailable){return scan;}
        scan.next=old.next;scan.owned.putAll(old.owned);return scan;
    }
    /** A recognized immutable runtime carries its signing key. Switching or signing still requires full attestation. */
    private void inspectHomeAccount(HomeScan scan,String account,Anchor a)throws Exception{
        if(account.equals(scan.payer)||scan.owned.containsKey(account))return;
        String runtime=code(account,a.tag);
        if(runtime.equals("0x"))return;
        ChainCodec.Keys keys;
        try {keys=ChainCodec.decodeWallet(runtime);}catch(IllegalArgumentException unsupported){return;}
        if(!keys.primary.equals(scan.key))return;
        if(!scan.checkedVerifiers.contains(keys.verifier)){
            if(!ChainCodec.hash(code(keys.verifier,a.tag)).equals(ChainCodec.VERIFIER_HASH))return;
            scan.checkedVerifiers.add(keys.verifier);
        }
        scan.owned.put(account,keys.version);
    }
    synchronized HomeBalances homeBalances(String active,String payer,String key,Collection<String> saved,String token)throws Exception{
        check(present(key),"An existing wallet signing identity is required to discover owned accounts.");
        String primary=normalizedHash(key);
        Anchor a=head();
        active=present(active)?nonzero(active):"";
        payer=present(payer)?nonzero(payer):"";
        HomeScan scan=resumeHomeScan(primary,payer,a);
        LinkedHashSet<String> candidates=new LinkedHashSet<>();
        if(present(active))candidates.add(active);
        boolean complete=present(payer);
        for(String address:saved){
            try {candidates.add(nonzero(address));}catch(IllegalArgumentException invalid){complete=false;}
        }
        Map<String,Integer> unverified=new LinkedHashMap<>();
        for(String address:candidates){
            try{inspectHomeAccount(scan,address,a);}
            catch(Exception unavailable){unverified.put(address,0);complete=false;}
        }
        if(present(payer)){
            try{
                BigInteger count=quantity(rpc("eth_getTransactionCount",payer,a.tag));
                BigInteger end=scan.next.add(BigInteger.valueOf(16)).min(count);
                while(scan.next.compareTo(end)<0){
                    inspectHomeAccount(scan,ChainCodec.createAddress(payer,scan.next),a);
                    scan.next=scan.next.add(ONE);
                }
                complete &= scan.next.equals(count);
            }catch(Exception unavailable){complete=false;}
        }
        if(present(active)&&!scan.owned.containsKey(active))complete=false;
        Map<String,Integer> rows=new LinkedHashMap<>();
        for(String address:candidates)if(scan.owned.containsKey(address))rows.put(address,scan.owned.get(address));
        rows.putAll(scan.owned);
        for(String address:unverified.keySet())if(!rows.containsKey(address))rows.put(address,0);
        if(present(payer))rows.put(payer,0);
        BigInteger sum=ZERO,funds=null,fees=null;
        boolean balancesComplete=!rows.isEmpty();
        List<HomeAccount> accounts=new ArrayList<>();
        for(Map.Entry<String,Integer> entry:rows.entrySet()){
            String address=entry.getKey();boolean fee=address.equals(payer);
            BigInteger amount=null;
            if(fee||entry.getValue()>0){
                try{amount=balance(address,a.tag);}catch(Exception unavailable){/* Display this row as unavailable. */}
            }
            accounts.add(new HomeAccount(address,entry.getValue(),fee,amount));
            if(amount==null)balancesComplete=false;else sum=sum.add(amount);
            if(address.equals(active))funds=amount;
            if(fee)fees=amount;
        }
        BigInteger price=null;
        try{price=gasPrice();}catch(Exception unavailable){/* Gas is independent of the account balances. */}
        Snapshot selected;String tokenError="";
        try{selected=withAsset(a,scan.owned.containsKey(active)?active:null,token,price,funds,fees);}
        catch(Exception unavailable){
            selected=new Snapshot(a,price,funds,fees,null,null,-1);
            tokenError="Couldn’t read this token at the current block.";
        }
        canonical(a.tag,a.hash);
        scan.anchor=a;homeScan=scan;
        return new HomeBalances(selected,accounts,complete&&balancesComplete?sum:null,complete,tokenError);
    }
    static final class Attestation {
        final String publicKey,secondPublicKey,verifier;
        final BigInteger nonce,threshold,block,timestamp;
        final int version;
        Attestation(ChainCodec.Keys k,BigInteger nonce,Anchor anchor) {
            version=k.version;publicKey=k.primary;secondPublicKey=k.second;verifier=k.verifier;threshold=integerWord(k.threshold);this.nonce=nonce;block=anchor.number;timestamp=anchor.time;
        }
    }
    int tradingVersionAt(String account,BigInteger block)throws Exception {
        return ChainCodec.decodeWallet(code(nonzero(account),"0x"+block.toString(16))).version;
    }
    Attestation attest(String account,String expectedPqPublicKey) throws Exception {
        Anchor a=head();Attestation result=attest(nonzero(account),expectedPqPublicKey,a);canonical(a.tag,a.hash);return result;
    }
    private void verifyVerifier(String address,String tag) throws Exception {
        check(ChainCodec.hash(code(address,tag)).equals(ChainCodec.VERIFIER_HASH),"Unexpected post-quantum verifier code.");
    }
    private Attestation attest(String account,String expected,Anchor a) throws Exception {
        ChainCodec.Keys k=ChainCodec.decodeWallet(code(account,a.tag));
        check(k.primary.equals(normalizedHash(expected)),"This smart account belongs to a different signing key.");
        // The supported template has immutable, fixed getters; require agreement with the provider at the chosen block.
        check(normalizedHash(call(account,ChainCodec.selector("pqPublicKey()"),a.tag)).equals(k.primary)
                && normalizedHash(call(account,ChainCodec.selector("secondPublicKey()"),a.tag)).equals(k.second)
                && normalizedHash(call(account,ChainCodec.selector("nativeCosignThreshold()"),a.tag)).equals(k.threshold)
                && normalizedHash(call(account,ChainCodec.selector("verifier()"),a.tag)).equals("0x"+ChainCodec.addrWord(k.verifier)),
                "Wallet getters disagree with the pinned contract code.");
        verifyVerifier(k.verifier,a.tag);
        BigInteger nonce=integerWord(call(account,ChainCodec.selector("nextNonce()"),a.tag));
        return new Attestation(k,nonce,a);
    }

    static String firstAccount(String payer) {return ChainCodec.createAddress(nonzero(payer),BigInteger.ZERO);}
    String recoverFirstAccount(String payer,String publicKey)throws Exception {
        String account=firstAccount(payer);
        Anchor a=head();
        if(code(account,a.tag).equals("0x"))return "";
        attest(account,publicKey,a);
        canonical(a.tag,a.hash);
        return account;
    }
    java.util.List<String> discoverTradingAccounts(String payer,String key,int minimumVersion)throws Exception{
        Anchor block=head();
        BigInteger count=quantity(rpc("eth_getTransactionCount",nonzero(payer),block.tag));
        java.util.LinkedHashSet<BigInteger> nonces=new java.util.LinkedHashSet<>();
        // A restored phone may have no local receipts. Look at early activations and recent activity.
        for(int i=0;i<8&&BigInteger.valueOf(i).compareTo(count)<0;i++){
            nonces.add(BigInteger.valueOf(i));
            nonces.add(count.subtract(BigInteger.valueOf(i+1L)));
        }
        java.util.List<String> accounts=new java.util.ArrayList<>();
        for(BigInteger nonce:nonces){
            String address=ChainCodec.createAddress(payer,nonce);
            String runtime=code(address,block.tag);
            if(runtime.equals("0x"))continue;
            ChainCodec.Keys keys;
            try{keys=ChainCodec.decodeWallet(runtime);}catch(IllegalArgumentException unknown){continue;}
            if(keys.version>=minimumVersion&&keys.primary.equals(normalizedHash(key))){
                attest(address,key,block);
                accounts.add(address);
            }
        }
        canonical(block.tag,block.hash);
        return accounts;
    }
    static String encodedPayment(Payment p,String signatureHex) {return ChainCodec.encodePayment(p,signatureHex);}
    static final class Quote {
        final String from,to,account,data,publicKey,blockHash;
        final BigInteger nonce,gasLimit,gasPrice,estimatedGas,estimatedFee,maxFee,payerBalance,block,timestamp;
        final Payment payment;
        final WalletAction action;
        Quote(String from,String to,String account,String data,String publicKey,Payment payment,
              BigInteger nonce,BigInteger limit,BigInteger price,BigInteger estimate,BigInteger market,BigInteger funds,Anchor a) {
            this(from,to,account,data,publicKey,payment,null,nonce,limit,price,estimate,market,funds,a);
        }
        Quote(String from,String to,String account,String data,String publicKey,Payment payment,WalletAction action,
              BigInteger nonce,BigInteger limit,BigInteger price,BigInteger estimate,BigInteger market,BigInteger funds,Anchor a) {
            this.action=action;this.from=from;this.to=to;this.account=account;this.data=data;this.publicKey=publicKey;this.payment=payment;
            this.nonce=nonce;gasLimit=limit;gasPrice=price;estimatedGas=estimate;
            estimatedFee=estimate==null?null:estimate.multiply(market);maxFee=limit.multiply(price);
            payerBalance=funds;block=a.number;timestamp=a.time;blockHash=a.hash;
        }
        byte[] dataBytes(){return ChainCodec.bytes(data);}
    }
    private static JSONObject tx(String from,String to,String data) throws Exception {
        JSONObject tx=new JSONObject().put("from",from).put("data",data).put("value","0x0");
        if(to!=null)tx.put("to",to);
        return tx;
    }
    private static void checkCaps(String limits,String used,BigInteger amount) {
        check(limits!=null && limits.length()==130,"Invalid account spending limits.");
        BigInteger each=integerWord(limits.substring(0,66)),day=integerWord("0x"+limits.substring(66));
        if(day.signum()!=0)check(amount.compareTo(each)<=0 && amount.add(integerWord(used)).compareTo(day)<=0,"This payment exceeds the account’s spending limit.");
    }
    private void checkPayment(String payer,Payment p,String key,Anchor a) throws Exception {
        Attestation cfg=attest(p.account,key,a);
        check(cfg.nonce.toString().equals(p.nonce),"Payment nonce changed. Review the payment again.");
        check(a.time.compareTo(new BigInteger(p.expiry))<0,"Payment expired. Prepare a fresh payment.");
        BigInteger amount=new BigInteger(p.amount);
        check(cfg.secondPublicKey.equals("0x"+ChainCodec.ZERO_WORD) ||
                p.token.equals(Payment.NATIVE)&&amount.compareTo(cfg.threshold)<0,"This payment requires two post-quantum approvals.");
        check(normalizedHash(call(p.account,ChainCodec.selector("paymentDigest("+ChainCodec.PAYMENT_TUPLE+")")+ChainCodec.tuple(p),a.tag))
                .equals(Payment.hex(p.digest())),"On-chain payment digest differs from your review.");
        BigInteger funds=p.token.equals(Payment.NATIVE)?balance(p.account,a.tag):tokenBalance(p.token,p.account,a.tag);
        check(funds.compareTo(amount)>=0,"Insufficient smart-account balance for this payment.");
        String limits=call(p.account,ChainCodec.selector("limits(address)")+ChainCodec.addrWord(p.token),a.tag);
        check(limits.length()==130,"Invalid account spending limits.");
        String used="0x"+ChainCodec.ZERO_WORD;
        if(integerWord("0x"+limits.substring(66)).signum()>0)
            used=call(p.account,ChainCodec.selector("spent(address,uint256)")+ChainCodec.addrWord(p.token)+ChainCodec.uintWord(a.time.divide(BigInteger.valueOf(86400))),a.tag);
        checkCaps(limits,used,amount);
    }
    Quote planPayment(String payer,Payment p,String key) throws Exception {
        payer=nonzero(payer);Anchor a=head();checkPayment(payer,p,key,a);
        BigInteger nonce=gasNonce(payer),market=gasPrice(),price=plusPercent(market,10);
        BigInteger funds=balance(payer,"pending");
        canonical(a.tag,a.hash);
        return new Quote(payer,p.account,p.account,null,key,p,nonce,PAYMENT_GAS_BUDGET,price,null,market,funds,a);
    }
    Quote quotePayment(String payer,Payment p,String key,String signatureHex) throws Exception {
        payer=nonzero(payer);
        check(Payment.verify(Payment.unhex(key,32),p.digest(),Payment.unhex(signatureHex,7856)),"This signature does not authorize the reviewed payment.");
        Anchor a=head();checkPayment(payer,p,key,a);
        BigInteger nonce=gasNonce(payer);String data=encodedPayment(p,signatureHex);
        return quoteExact(payer,p.account,p.account,data,key,p,nonce,a);
    }
    private void verifyApprovalToken(String token,String account,String tag)throws Exception {
        check(integerWord(call(token,ChainCodec.selector("decimals()"),tag)).bitLength()<=8,"Token decimals unavailable.");
        tokenBalance(token,account,tag);
        // ERC-721 reuses approve(address,uint256). It cannot be reviewed as a fungible allowance.
        for(String interfaceId:new String[]{"80ac58cd","d9b67a26"}){
            String probe;
            try{probe=call(token,ChainCodec.selector("supportsInterface(bytes4)")+interfaceId+ChainCodec.ZERO_WORD.substring(8),tag);}
            catch(java.io.IOException optional){continue;}
            check(!("0x"+ChainCodec.uintWord(ONE)).equalsIgnoreCase(probe),"NFT approvals are unsupported.");
        }
    }
    void checkPermit(WebsitePermit p,String key,String envelope)throws Exception{
        Anchor a=head();Attestation account=attest(p.owner,key,a);
        check(account.version>=4,"Uniswap permits need a V4 or V5 trading account.");
        check(code(p.spender,a.tag).length()>2 && ChainCodec.hash(code(WebsitePermit.PERMIT2,a.tag)).equals(WalletNetwork.choose("0x5208783f52488f7d3493e5e38311ab707c1d75457fe472a19b0b4d57d66a7fca","0xc67d1657868aa5146eaf24fb879fb1fdec3d2d493b3683a61c9c2f4fb2851131")),"Permit2 code changed.");
        verifyApprovalToken(p.token,p.owner,a.tag);
        check(p.deadline.compareTo(a.time)>0&&p.expiration.compareTo(a.time)>0,"The website permit expired.");
        String state=call(WebsitePermit.PERMIT2,ChainCodec.selector("allowance(address,address,address)")+ChainCodec.addrWord(p.owner)+ChainCodec.addrWord(p.token)+ChainCodec.addrWord(p.spender),a.tag);
        check(state.length()==194 && new BigInteger(state.substring(130),16).equals(p.nonce),"Permit nonce changed. Request a new quote.");
        check(call(p.owner,ChainCodec.selector("permitHash(((address,uint160,uint48,uint48),address,uint256))")+p.tuple(),a.tag).equals(Payment.hex(p.digest())),"Permit2 digest mismatch.");
        check(call(p.owner,ChainCodec.selector("permitWitness(bytes32)")+Payment.hex(p.digest()).substring(2),a.tag).equals(Payment.hex(p.witness())),"Wallet signature digest mismatch.");
        if(envelope!=null)check(call(p.owner,p.validation(envelope),a.tag).equals("0x1626ba7e"+ChainCodec.ZERO_WORD.substring(8)),"Account rejected this Permit2 signature.");
        canonical(a.tag,a.hash);
    }
    private WebsiteRoute websiteTermsAt(String account,String router,BigInteger value,String data,Anchor block)throws Exception {
        try{return new WebsiteRoute(call(account,WebsiteRoute.inspect(router,value,data),block.tag));}
        catch(java.io.IOException error){throw new java.io.IOException(WalletNetwork.label("Could not verify this Uniswap route. V4 accounts support one V4 pool. For exact-input V3 routes, select a V5 account in Settings → Robinhood account. Split routes and payouts to other addresses are unsupported. ")+error.getMessage(),error);}
    }
    WebsiteRoute websiteTerms(String account,String key,String router,BigInteger value,String data)throws Exception {
        Anchor a=head();
        check(attest(account,key,a).version>=4,WalletNetwork.label("Create or select a website trading account in Settings → Robinhood account."));
        WebsiteRoute terms=websiteTermsAt(account,router,value,data,a);canonical(a.tag,a.hash);return terms;
    }
    private void checkAction(WalletAction action,String key,Anchor a)throws Exception {
        Attestation config=attest(action.account,key,a);
        check(action.websiteData==null?config.version>=2:config.version>=4,WalletNetwork.label("This website swap needs a website trading account. Open Settings → Robinhood account."));
        if(action.isApproval()&&new BigInteger(action.amount).bitLength()==256&&new BigInteger(action.amount).equals(BigInteger.ONE.shiftLeft(256).subtract(ONE)))
            check(config.version>=4&&WebsitePermit.PERMIT2.equals(action.spender),"Unlimited permission is supported only for canonical Permit2 on a website trading account.");
        check(config.secondPublicKey.equals("0x"+ChainCodec.ZERO_WORD),"This account requires an additional signer.");
        check(config.nonce.toString().equals(action.nonce),"The account nonce changed. Review the action again.");
        check(a.time.compareTo(new BigInteger(action.expiry))<0,"This request expired. Prepare a fresh review.");
        check(normalizedHash(call(action.account,action.digestCall(),a.tag)).equals(Payment.hex(action.digest())),
                "On-chain action digest differs from your review.");
        String limits=call(action.account,ChainCodec.selector("limits(address)")+ChainCodec.addrWord(action.tokenIn),a.tag);
        check(limits.equals("0x"+ChainCodec.ZERO_WORD+ChainCodec.ZERO_WORD),"This asset has a wallet spending policy.");
        if(action.websiteData!=null){
            BigInteger size=new BigInteger(action.amount);
            boolean nativeIn=Payment.NATIVE.equals(action.tokenIn);
            WebsiteRoute route=websiteTermsAt(action.account,action.spender,nativeIn?size:BigInteger.ZERO,action.websiteData,a);
            check(route.amount.equals(size)&&route.minimum.toString().equals(action.minOut)&&route.input.equals(action.tokenIn)
                &&route.output.equals(action.tokenOut)&&route.deadline.compareTo(new BigInteger(action.expiry))>=0,"Uniswap terms differ from your review.");
            BigInteger funds=nativeIn?balance(action.account,a.tag):tokenBalance(action.tokenIn,action.account,a.tag);
            check(funds.compareTo(size)>=0,"Insufficient swap input balance.");
            return;
        }
        verifyApprovalToken(action.tokenIn,action.account,a.tag);
        check(allowanceAt(action.tokenIn,action.account,action.spender,a.tag).toString().equals(action.expectedAllowance),
                "The spender's allowance changed. Review the current allowance again.");
        if(!action.isApproval()){
            check(ChainCodec.hash(code(action.spender,a.tag)).equals(DexRouter.ROUTER_HASH),"Router code differs from the reviewed release.");
            check(!code(action.tokenOut,a.tag).equals("0x"),WalletNetwork.label("The output address is not a token contract on Robinhood."));
            check(tokenBalance(action.tokenIn,action.account,a.tag).compareTo(new BigInteger(action.amount))>=0,"Insufficient input tokens for this swap.");
        }
    }
    Quote planAction(String payer,WalletAction action,String key)throws Exception {
        payer=nonzero(payer);Anchor a=head();checkAction(action,key,a);
        BigInteger nonce=gasNonce(payer),market=gasPrice(),funds=balance(payer,"pending");
        canonical(a.tag,a.hash);
        return new Quote(payer,action.account,action.account,null,key,null,action,nonce,ACTION_GAS_BUDGET,actionGasPrice(market),null,market,funds,a);
    }
    Quote quoteAction(String payer,WalletAction action,String key,String signature)throws Exception {
        payer=nonzero(payer);
        check(Payment.verify(Payment.unhex(key,32),action.digest(),Payment.unhex(signature,7856)),"Signature does not authorize this action.");
        Anchor a=head();checkAction(action,key,a);
        return quoteExact(payer,action.account,action.account,action.encode(signature),key,null,action,gasNonce(payer),a);
    }
    Quote quoteDeployment(String payer,String publicKey) throws Exception {
        return quoteDeployment(payer,publicKey,1);
    }
    Quote quoteDeployment(String payer,String publicKey,int version) throws Exception {
        payer=nonzero(payer);String data=ChainCodec.deployment(publicKey,version);Anchor a=head();
        verifyVerifier(ChainCodec.VERIFIER,a.tag);
        BigInteger nonce=gasNonce(payer);
        String account=ChainCodec.createAddress(payer,nonce);
        check(code(account,a.tag).equals("0x") && quantity(rpc("eth_getTransactionCount",account,a.tag)).signum()==0,
                "The predicted account address is already in use.");
        return quoteExact(payer,null,account,data,publicKey,null,nonce,a);
    }
    private void simulate(String from,String to,String data,String key,Anchor a) throws Exception {
        simulate(tx(from,to,data),to,key,a);
    }
    private void simulate(JSONObject transaction,String to,String key,Anchor a) throws Exception {
        String out=str(rpc("eth_call",transaction,a.tag));
        if(to==null) {
            ChainCodec.Keys k=ChainCodec.decodeWallet(out);
            check(ChainCodec.deployment(key,k.version).equalsIgnoreCase(transaction.getString("data")),"Simulated wallet version differs from the requested deployment.");
            check(k.verifier.equals(ChainCodec.VERIFIER) && k.primary.equals(normalizedHash(key)) && k.second.equals("0x"+ChainCodec.ZERO_WORD) && k.threshold.equals("0x"+ChainCodec.ZERO_WORD),
                    "The simulated deployment returned a different account.");
        } else if(transaction.getString("data").startsWith(WebsiteRoute.EXEC)){
            // The pinned account reverts unless its measured balance increase meets the signed minimum.
            check(integerWord(out).signum()>0,"The router delivered no tokens.");
        } else check(out.equals("0x"),"Unexpected payment simulation result.");
    }
    private Quote quoteExact(String from,String to,String account,String data,String key,Payment payment,BigInteger nonce,Anchor a) throws Exception {
        return quoteExact(from,to,account,data,key,payment,null,nonce,a);
    }
    private Quote quoteExact(String from,String to,String account,String data,String key,Payment payment,WalletAction action,BigInteger nonce,Anchor a)throws Exception {
        simulate(from,to,data,key,a);
        BigInteger estimate=quantity(rpc("eth_estimateGas",tx(from,to,data)));
        check(estimate.signum()>0,WalletNetwork.label("Robinhood returned an empty gas estimate."));
        BigInteger market=gasPrice(),price=plusPercent(market,10),limit=plusPercent(estimate,20);
        BigInteger funds=balance(from,"pending");
        canonical(a.tag,a.hash);
        return new Quote(from,to,account,data,key,payment,action,nonce,limit,price,estimate,market,funds,a);
    }
    void recheck(Quote q) throws Exception {
        check(q!=null,"Missing transaction quote.");
        recheck(q,q.gasLimit,q.gasPrice);
    }
    void recheck(Quote q,BigInteger reviewedGasLimit,BigInteger reviewedGasPrice) throws Exception {
        check(reviewedGasLimit!=null && reviewedGasLimit.signum()>0 && reviewedGasLimit.bitLength()<=64 && reviewedGasPrice!=null && reviewedGasPrice.signum()>0 && reviewedGasPrice.bitLength()<=256, "Invalid reviewed fee.");
        check(q!=null && q.data!=null,"An exact, signed-calldata quote is required.");
        Anchor now=head();
        canonical("0x"+q.block.toString(16),q.blockHash);
        check(now.time.compareTo(q.timestamp.add(BigInteger.valueOf(300)))<=0,"Fee review expired. Prepare a fresh review.");
        check(gasNonce(q.from).equals(q.nonce),"Fee-account nonce changed. Check activity before sending.");
        if(q.action!=null)checkAction(q.action,q.publicKey,now);
        else if(q.payment!=null)checkPayment(q.from,q.payment,q.publicKey,now);
        else {
            verifyVerifier(ChainCodec.VERIFIER,now.tag);
            check(code(q.account,now.tag).equals("0x") && quantity(rpc("eth_getTransactionCount",q.account,now.tag)).signum()==0,"Deployment address is already used.");
        }
        JSONObject call=tx(q.from,q.to,q.data).put("gas","0x"+reviewedGasLimit.toString(16)).put("gasPrice","0x"+reviewedGasPrice.toString(16));
        simulate(call,q.to,q.publicKey,now);
        check(quantity(rpc("eth_estimateGas",call)).compareTo(reviewedGasLimit)<=0 && gasPrice().compareTo(reviewedGasPrice)<=0 &&
                balance(q.from,"pending").compareTo(reviewedGasLimit.multiply(reviewedGasPrice))>=0,"The reviewed fee no longer covers this transaction.");
        canonical(now.tag,now.hash);
    }
    String broadcast(String rawTx) throws Exception {
        network();
        String expected=ChainCodec.hash(rawTx);
        String actual=normalizedHash(rpc("eth_sendRawTransaction",rawTx));
        check(expected.equals(actual),"The node returned a different transaction hash. Track the original hash before retrying.");
        return expected;
    }
    static final class PublicReceipt {
        final String state,from,to;
        // value is the outer transaction's ETH value only. Token movements are not represented here.
        final BigInteger block,fee,value,confirmations;
        PublicReceipt(String state,String from,String to,BigInteger value,BigInteger block,BigInteger fee,BigInteger confirmations) {
            this.state=state;this.from=from;this.to=to;this.value=value;this.block=block;this.fee=fee;this.confirmations=confirmations;
        }
    }
    PublicReceipt lookup(String hash) throws Exception {
        hash=normalizedHash(hash);
        Anchor anchor=head();
        Object txResult=rpc("eth_getTransactionByHash",hash), receiptResult=rpc("eth_getTransactionReceipt",hash);
        if(txResult==JSONObject.NULL) {
            check(receiptResult==JSONObject.NULL,"The transaction and receipt disagree. Refresh.");
            return new PublicReceipt("unseen",null,null,null,null,null,ZERO);
        }
        JSONObject tx=obj(txResult);
        check(normalizedHash(tx.get("hash")).equals(hash),"The node returned a different transaction.");
        String from=nonzero(tx.getString("from")),to=tx.isNull("to")?null:Payment.address(tx.getString("to"));
        BigInteger value=quantity(tx.get("value"));
        if(receiptResult==JSONObject.NULL)return new PublicReceipt("pending",from,to,value,null,null,ZERO);
        JSONObject r=obj(receiptResult);
        String tag=r.getString("blockNumber"),blockHash=normalizedHash(r.get("blockHash"));
        BigInteger height=quantity(tag);
        check(normalizedHash(r.get("transactionHash")).equals(hash) && tag.equals(tx.opt("blockNumber"))
                && blockHash.equals(normalizedHash(tx.get("blockHash"))) && anchor.number.compareTo(height)>=0,
                "Transaction block and receipt disagree. Refresh.");
        check(from.equals(nonzero(r.getString("from"))) && (to==null?r.isNull("to"):to.equals(Payment.address(r.getString("to")))),
                "Transaction addresses and receipt disagree.");
        canonical(tag,blockHash);
        BigInteger effective=quantity(r.isNull("effectiveGasPrice")?tx.get("gasPrice"):r.get("effectiveGasPrice"));
        BigInteger fee=quantity(r.get("gasUsed")).multiply(effective),status=quantity(r.get("status"));
        check(status.equals(ZERO)||status.equals(ONE),"Invalid transaction status.");
        return new PublicReceipt(status.equals(ONE)?"confirmed":"reverted",from,to,value,height,fee,anchor.number.subtract(height).add(ONE));
    }
    static final class RecoveryState {
        final BigInteger timestamp,feeNonce,walletNonce;
        RecoveryState(BigInteger t,BigInteger f,BigInteger w){timestamp=t;feeNonce=f;walletNonce=w;}
    }
    RecoveryState recoveryState(String payer,String account)throws Exception {
        network();Object raw;
        try { raw=rpc("eth_getBlockByNumber","safe",false); }
        catch(java.io.IOException unavailable){return null;}
        if(raw==JSONObject.NULL)return null;
        Anchor safe=new Anchor(obj(raw));
        BigInteger fee=quantity(rpc("eth_getTransactionCount",nonzero(payer),safe.tag));
        // A newly created account can still be ahead of the safe head.
        if(account!=null && code(nonzero(account),safe.tag).equals("0x"))return null;
        BigInteger wallet=account==null?null:integerWord(call(account,ChainCodec.selector("nextNonce()"),safe.tag));
        canonical(safe.tag,safe.hash);
        return new RecoveryState(safe.time,fee,wallet);
    }
    static final class Receipt {
        final String state,contractAddress;
        final BigInteger block,fee,confirmations,headTime,amountOut;
        Receipt(String state,String contract,BigInteger block,BigInteger fee,BigInteger confirmations,BigInteger headTime) {
            this(state,contract,block,fee,confirmations,headTime,null);
        }
        Receipt(String state,String contract,BigInteger block,BigInteger fee,BigInteger confirmations,BigInteger headTime,BigInteger amountOut) {
            this.amountOut=amountOut;this.state=state;contractAddress=contract;this.block=block;this.fee=fee;this.confirmations=confirmations;this.headTime=headTime;
        }
    }
    Receipt receipt(String hash,String account,String payer,String expectedDigest,boolean deployment) throws Exception {
        if(!deployment) normalizedHash(expectedDigest);
        return receiptInternal(hash,account,payer,expectedDigest,deployment,null,null);
    }
    Receipt receipt(String hash,String account,String payer,Payment p) throws Exception {
        check(p!=null && p.account.equals(nonzero(account)),"Payment and account differ.");
        return receiptInternal(hash,account,payer,Payment.hex(p.digest()),false,p,null);
    }
    Receipt actionReceipt(String hash,String account,String payer,WalletAction action)throws Exception {
        check(action!=null&&action.account.equals(nonzero(account)),"Action account differs.");
        return receiptInternal(hash,account,payer,Payment.hex(action.digest()),false,null,action);
    }
    private boolean paidLog(JSONObject log,String account,String digest,Payment payment) throws Exception {
        if(log.optBoolean("removed") || !account.equals(Payment.address(log.getString("address"))))return false;
        JSONArray topics=log.getJSONArray("topics");
        if(topics.length()!=4 || !ChainCodec.PAID_TOPIC.equals(topics.optString(0)) || !digest.equals(normalizedHash(topics.get(1))))return false;
        if(payment==null)return true;
        return normalizedHash(topics.get(2)).equals("0x"+ChainCodec.uintWord(new BigInteger(payment.nonce))) &&
                normalizedHash(topics.get(3)).equals("0x"+ChainCodec.addrWord(payment.token)) &&
                log.getString("data").equalsIgnoreCase("0x"+ChainCodec.addrWord(payment.recipient)+ChainCodec.uintWord(new BigInteger(payment.amount)));
    }
    private Receipt receiptInternal(String hash,String account,String payer,String expectedDigest,boolean deployment,Payment p,WalletAction action) throws Exception {
        hash=normalizedHash(hash);account=nonzero(account);
        if(payer!=null)payer=nonzero(payer);
        check(!deployment || payer!=null,"Expected fee payer is required for this deployment.");
        if(!deployment)expectedDigest=normalizedHash(expectedDigest);
        Anchor a=head();
        Object raw=rpc("eth_getTransactionReceipt",hash);
        if(raw==JSONObject.NULL) {
            Object trx=rpc("eth_getTransactionByHash",hash);
            if(trx!=JSONObject.NULL)check(normalizedHash(obj(trx).get("hash")).equals(hash),"The network returned an unexpected transaction.");
            return new Receipt(trx==JSONObject.NULL?"unseen":"pending",null,null,null,ZERO,a.time);
        }
        JSONObject r=obj(raw);
        check(normalizedHash(r.get("transactionHash")).equals(hash), "Receipt transaction differs from the reviewed transaction.");
        check(payer==null || payer.equals(Payment.address(r.getString("from"))),"Receipt fee payer differs from the review.");
        check(deployment?r.isNull("to"):account.equals(Payment.address(r.getString("to"))), "Receipt target differs from the review.");
        String tag=r.getString("blockNumber"),blockHash=normalizedHash(r.get("blockHash"));
        BigInteger height=quantity(tag);
        check(a.number.compareTo(height)>=0,"Receipt is newer than the current head. Refresh.");
        canonical(tag,blockHash);
        BigInteger confirmations=a.number.subtract(height).add(ONE);
        BigInteger effective=r.isNull("effectiveGasPrice")?quantity(obj(rpc("eth_getTransactionByHash",hash)).get("gasPrice")):quantity(r.get("effectiveGasPrice"));
        BigInteger fee=quantity(r.get("gasUsed")).multiply(effective),status=quantity(r.get("status"));
        check(status.equals(ZERO)||status.equals(ONE),"Invalid transaction receipt status.");
        if(status.equals(ZERO)) return new Receipt("reverted",null,height,fee,confirmations,a.time);
        BigInteger amountOut=null;
        if(deployment) {
            check(account.equals(Payment.address(r.getString("contractAddress"))),"Created account differs from the predicted address.");
        } else {
            JSONArray logs=r.getJSONArray("logs");int matches=0;
            for(int i=0;i<logs.length();i++){
                JSONObject log=logs.getJSONObject(i);
                if(action!=null){
                    BigInteger amount=action.eventResult(log);
                    if(amount!=null){matches++;if(!action.isApproval())amountOut=amount;}
                }else if(paidLog(log,account,expectedDigest,p))matches++;
            }
            check(matches==1,"The mined transaction did not emit exactly one event matching the review.");
        }
        return new Receipt("confirmed",deployment?account:null,height,fee,confirmations,a.time,amountOut);
    }
    String paymentHash(Payment p,BigInteger fromBlock) throws Exception {
        check(fromBlock!=null && fromBlock.signum()>=0, "Missing payment review block.");
        return findExecution(p,null,fromBlock);
    }
    String actionHash(WalletAction action,BigInteger fromBlock)throws Exception {
        check(fromBlock!=null&&fromBlock.signum()>=0,"Missing action review block.");
        return findExecution(null,action,fromBlock);
    }
    private String findExecution(Payment p,WalletAction action,BigInteger fromBlock)throws Exception {
        String account=action==null?p.account:action.account;
        String expiry=action==null?p.expiry:action.expiry;
        Anchor head=head();
        String digest=Payment.hex(action==null?p.digest():action.digest());
        JSONArray topics=action==null?new JSONArray().put(ChainCodec.PAID_TOPIC).put(digest)
                .put("0x"+ChainCodec.uintWord(new BigInteger(p.nonce))).put("0x"+ChainCodec.addrWord(p.token)):action.topics();
        // Ignore all blocks earlier than the review and stop once the payment has expired.
        final BigInteger span=BigInteger.valueOf(500);
        for(BigInteger first=fromBlock;first.compareTo(head.number)<=0;first=first.add(span)) {
            BigInteger last=first.add(span).subtract(ONE).min(head.number);
            JSONObject filter=new JSONObject().put("address",account).put("topics",topics)
                    .put("fromBlock","0x"+first.toString(16)).put("toBlock","0x"+last.toString(16));
            Object raw=rpc("eth_getLogs",filter);check(raw instanceof JSONArray,"Invalid payment event list.");
            JSONArray logs=(JSONArray)raw;
            for(int i=0;i<logs.length();i++){
                JSONObject event=logs.getJSONObject(i);
                if(action==null?!paidLog(event,account,digest,p):action.eventResult(event)==null)continue;
                String hash=normalizedHash(event.get("transactionHash"));
                if((action==null?receipt(hash,account,null,p):actionReceipt(hash,account,null,action)).state.equals("confirmed"))return hash;
            }
            if(last.equals(head.number))break;
            Anchor end=new Anchor(obj(rpc("eth_getBlockByNumber","0x"+last.toString(16),false)));
            if(end.time.compareTo(new BigInteger(expiry))>0)break;
        }
        return "";
    }
}
