package fyi.gh0st.wallet;

import android.widget.EditText;
import java.math.BigDecimal;
import java.math.BigInteger;
import org.json.JSONObject;

/** The reviewed quantities and addresses come from the signed action and verified network reads. */
final class TradeScreen {
    private final WalletActivity a;
    private final OnlineWallet wallet;
    private final RobinhoodChain chain;
    private final WalletUi ui;
    private final java.util.concurrent.ExecutorService reads;
    TradeScreen(WalletActivity a,OnlineWallet wallet,RobinhoodChain chain,java.util.concurrent.ExecutorService reads){
        this.a=a;this.wallet=wallet;this.chain=chain;this.ui=a.ui;this.reads=reads;
    }
    private static String val(EditText e){return e.getText().toString().trim();}
    private static String positiveAddress(String value){String s=Payment.address(value);Payment.check(!s.equals(Payment.NATIVE),"Enter a nonzero ERC-20 or spender address.");return s;}
    private static String display(String amount,int decimals,String symbol){return new BigDecimal(new BigInteger(amount),decimals).stripTrailingZeros().toPlainString()+" "+symbol;}
    private static String symbol(String token,RobinhoodChain.Snapshot metadata){SwapTokens.Asset known=SwapTokens.find(token);
        if(known!=null)return known.ticker;
        if(SwapTokens.reserved(metadata.tokenSymbol))return "Unverified "+metadata.tokenSymbol;
        return OnlineWallet.tokenSymbol(token,metadata.tokenSymbol);}
    private RobinhoodChain.Snapshot metadata(String owner,String token)throws Exception{
        RobinhoodChain.Snapshot s=chain.snapshot(owner,null,token);
        Payment.check(s.tokenDecimals>=0&&s.tokenDecimals<=77,"Token decimals unavailable or unsupported. Check the contract address.");return s;
    }
    private MarketQuote draft;
    boolean hasDraft(){return draft!=null&&draft.key.equals(a.vault.publicKey());}
    void swapForm(){
        if(hasDraft())swapForm(draft.in,draft.out,draft.quantity(),draft.tolerance());
        else swapForm(SwapTokens.NATIVE,DexRouter.USDG,"","0.5");
    }
    void openSwapDraft(ScanPayload p){
        String[] fields=p.value.split(":",-1);
        Payment.check("-".equals(fields[7])||fields[7].equalsIgnoreCase(wallet.dappAccount()),"Select the same wallet address you used in Chrome, then scan again.");
        String tolerance=BigDecimal.valueOf(Integer.parseInt(fields[6]),2).stripTrailingZeros().toPlainString();
        swapForm(fields[3],fields[4],fields[5],tolerance);
        a.message("Draft from Chrome. Price tolerance "+tolerance+"%. Preview for a fresh price.");
    }
    void refreshSwap(){
        if(hasDraft())requestQuote(draft.in,draft.out,draft.quantity(),draft.tolerance());
        else swapForm();
    }
    private static void decimalField(EditText field){
        field.setInputType(android.text.InputType.TYPE_CLASS_NUMBER|android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL);
    }
    private void swapForm(String in,String out,String quantity,String tolerance){
        a.layout("trade-compose","Swap");
        android.widget.LinearLayout pay=ui.swapCard();
        SwapPicker input=new SwapPicker(a,chain,reads,"You pay",in,pay);
        EditText size=ui.swapAmount(pay,quantity);
        SwapBalance balance=new SwapBalance(a,wallet,chain,reads,input,size,pay);
        android.widget.Button reverse=ui.switchSwapTokens();
        android.widget.LinearLayout receive=ui.swapCard();
        SwapPicker output=new SwapPicker(a,chain,reads,"You receive",out,receive);
        reverse.setOnClickListener(v->a.guarded(()->{
            String previous=input.value();input.select(output.value());output.select(previous);size.setText("");
        }).run());
        android.widget.LinearLayout more=new android.widget.LinearLayout(a);
        more.setOrientation(android.widget.LinearLayout.VERTICAL);
        android.widget.LinearLayout settings=ui.details(more,"Swap settings");
        EditText slip=a.field(settings,"Price tolerance (%)",tolerance);
        decimalField(slip);
        balance.connect=()->{
            String payAsset=input.value(),receiveAsset=output.value(),entered=val(size),priceTolerance=val(slip);
            wallet.chooseSwapAccount(2,()->swapForm(payAsset,receiveAsset,entered,priceTolerance));
        };
        android.widget.TextView estimate=ui.type("",22,WalletUi.INK,true);
        estimate.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        receive.addView(estimate);
        InlinePrice price=new InlinePrice(estimate,input,output,size);
        price.preview=ui.button("Preview swap",true,a.guarded(()->{
            price.stop();
            requestQuote(input.swapAddress(),output.swapAddress(),SwapAmounts.input(val(size)),val(slip));
        }));
        size.addTextChangedListener(price);
        input.onChange=()->{size.setText("");balance.refresh();price.changed();};output.onChange=price::changed;
        balance.refresh();
        price.changed();
        settings.addView(ui.type("The swap stops if the price moves beyond this limit.",13,WalletUi.QUIET,false));
        a.page.addView(more);
        a.nav("Explore");
    }
    private final class InlinePrice implements android.text.TextWatcher{
        private final android.widget.TextView text;
        private final SwapPicker input,output;
        private final EditText size;
        private android.widget.Button preview;
        private final int visit=a.viewToken;
        private Runnable scheduled;
        private java.util.concurrent.Future<?> work;
        private int revision;
        InlinePrice(android.widget.TextView text,SwapPicker input,SwapPicker output,EditText size){
            this.text=text;this.input=input;this.output=output;this.size=size;
        }
        public void beforeTextChanged(CharSequence s,int start,int count,int after){}
        public void onTextChanged(CharSequence s,int start,int before,int count){changed();}
        public void afterTextChanged(android.text.Editable s){}
        void stop(){
            revision++;
            if(scheduled!=null)text.removeCallbacks(scheduled);
            if(work!=null)work.cancel(false);
        }
        void changed(){
            stop();
            text.setText("");text.setVisibility(android.view.View.GONE);
            preview.setEnabled(false);preview.setAlpha(.56f);
            String quantity=SwapAmounts.input(val(size)),from,to;
            try{
                if(quantity.length()>160||!quantity.matches("[0-9]+(\\.[0-9]+)?")||new BigDecimal(quantity).signum()<=0)return;
                from=input.swapAddress();to=output.swapAddress();
                if(from.equals(to))return;
            }catch(IllegalArgumentException incomplete){return;}
            preview.setEnabled(true);preview.setAlpha(1f);
            int id=revision;
            String account=wallet.dappAccount(),key=a.vault.publicKey();
            text.setVisibility(android.view.View.VISIBLE);text.setText("Finding price…");
            scheduled=()->{
                if(!a.visible(visit)||id!=revision)return;
                work=reads.submit(()->{
                    String label;
                    try{
                        MarketQuote quote=loadQuote(from,to,quantity,50,account,key,false);
                        RouteQuotes.Pool pool=quote.routes.preferred(quote.accountVersion,quote.nativePair());
                        label=pool==null?"No price available":quote.approximate(pool.out);
                    }catch(Exception unavailable){label="Preview to check price";}
                    String value=label;
                    a.runOnUiThread(()->{
                        if(id!=revision||!a.visible(visit)||!text.isAttachedToWindow())return;
                        text.setText(value);
                        scheduled=()->{if(id==revision&&a.visible(visit))text.setText("Preview to refresh price");};
                        text.postDelayed(scheduled,30000);
                    });
                });
            };
            text.postDelayed(scheduled,650);
        }
    }
    private void requestQuote(String from,String to,String quantity,String tolerance){
        Payment.check(!from.equals(to),"Choose two different tokens.");
        Payment.check(!quantity.isEmpty(),"Enter how much you want to swap.");
        Payment.check(tolerance.matches("(0|[1-9][0-9]?)(\\.[0-9]{1,2})?"),"Enter a slippage tolerance below 100%.");
        int bps=new BigDecimal(tolerance).movePointRight(2).intValueExact();
        String active=wallet.dappAccount(),key=a.vault.publicKey();
        a.job("Finding your price…",()->loadQuote(from,to,quantity,bps,active,key,true),q->{
            Payment.check(q.key.equals(a.vault.publicKey())&&q.account.equals(wallet.dappAccount()),"Wallet changed. Refresh the price.");
            draft=q;preview(q,q.routes.preferred(q.accountVersion,q.nativePair()));
        });
    }
    private MarketQuote loadQuote(String from,String to,String quantity,int bps,String active,String key,boolean checkBalance)throws Exception{
        boolean nativeIn=Payment.NATIVE.equals(from),nativeOut=Payment.NATIVE.equals(to);
        RobinhoodChain.Snapshot input=nativeIn?null:metadata(checkBalance&&!active.isEmpty()?active:null,from);
        RobinhoodChain.Snapshot output=nativeOut?null:metadata(null,to);
        int decimals=nativeIn?18:input.tokenDecimals;
        BigInteger amount=OnlineWallet.amount(quantity,decimals);
        RouteQuotes routes=RouteQuotes.compare(from,to,amount);
        int version=active.isEmpty()?0:chain.tradingVersionAt(active,routes.block);
        BigInteger balance=!checkBalance||active.isEmpty()?null:nativeIn?chain.snapshot(active,null,null).accountBalance:input.tokenBalance;
        if(balance!=null&&balance.compareTo(amount)<0)chain.attest(active,key);
        return new MarketQuote(key,active,version,from,to,nativeIn?"ETH":symbol(from,input),
            nativeOut?"ETH":symbol(to,output),decimals,nativeOut?18:output.tokenDecimals,amount,bps,routes,balance);
    }
    private static final class MarketQuote{
        final String key,account,in,out,unitIn,unitOut;final int decIn,decOut,bps,accountVersion;
        final BigInteger amount,balance;final RouteQuotes routes;
        MarketQuote(String key,String account,int version,String i,String o,String si,String so,int di,int dOut,BigInteger amount,int bps,RouteQuotes routes,BigInteger balance){
            this.key=key;this.account=account;accountVersion=version;in=i;out=o;unitIn=si;unitOut=so;decIn=di;decOut=dOut;this.bps=bps;this.amount=amount;this.routes=routes;this.balance=balance;
        }
        boolean nativePair(){return NativeSwap.pair(in,out);}
        String quantity(){return new BigDecimal(amount,decIn).stripTrailingZeros().toPlainString();}
        String tolerance(){return BigDecimal.valueOf(bps,2).stripTrailingZeros().toPlainString();}
        String approximate(BigInteger value){
            return "≈ "+new BigDecimal(value,decOut).round(new java.math.MathContext(7,java.math.RoundingMode.DOWN)).stripTrailingZeros().toPlainString()+" "+unitOut;
        }
        String output(BigInteger value){return display(value.toString(),decOut,unitOut);}
    }
    private void preview(MarketQuote q,RouteQuotes.Pool pool){
        a.layout("trade-quote","Swap preview");
        if(pool!=null)ui.swapEstimate(q.output(pool.out));
        ui.line(a.page,"You pay",q.quantity()+" "+q.unitIn);
        if(pool==null){
            ui.note("No price available","Try a different amount or choose another token.");
        }else{
            BigInteger minimum=pool.out.multiply(BigInteger.valueOf(10000-q.bps)).divide(BigInteger.valueOf(10000));
            ui.line(a.page,"Minimum received",q.output(minimum));
            ui.line(a.page,"Maximum network fee",display(RobinhoodChain.swapFeeCap(q.routes.gasPrice).toString(),18,"ETH"));
            if(q.bps>=500)ui.hint("High price tolerance. Check the minimum you could receive.");
            if(minimum.signum()==0)ui.hint("Choose a larger amount to set a minimum above zero.");
            else if(q.account.isEmpty()||q.accountVersion<pool.requiredVersion(q.nativePair())){
                ui.hint(WalletNetwork.label("Connect your Robinhood wallet to continue."));
                a.btn("Connect wallet for swap",true,()->wallet.chooseSwapAccount(q.routes.lowestVersion(q.nativePair()),this::refreshSwap));
            }else if(q.balance.compareTo(q.amount)<0){
                ui.note("Add "+q.unitIn+" to swap","This wallet holds "+display(q.balance.toString(),q.decIn,q.unitIn)+". It needs another "+display(q.amount.subtract(q.balance).toString(),q.decIn,q.unitIn)+".");
                wallet.address("Receive "+q.unitIn+WalletNetwork.label(" on Robinhood"),q.account);
                a.btn("Refresh balance and price",true,this::refreshSwap);
            }else{
                DappAction action=q.nativePair()?new DappAction(q.account,q.in,q.out,q.amount,minimum,pool,q.routes.quoteTime.add(BigInteger.valueOf(600)))
                    :DappAction.swap(q.account,q.in,q.out,pool.fee,q.amount,minimum);
                // Keep a usable price on screen if a transient preflight fails.
                a.btn("Refresh review",false,this::refreshSwap);
                a.btn("Edit swap",false,this::swapForm);
                prepare(null,action,q,pool);
                return;
            }
            android.widget.LinearLayout details=ui.details("Price details");
            ui.line(details,"Route",poolName(pool));
            ui.line(details,"Slippage",q.tolerance()+"%");
            ui.line(details,"Input asset",assetAddress(q.in));ui.line(details,"Output asset",assetAddress(q.out));
            routeOptions(details,q,pool);
        }
        a.btn("Edit swap",false,this::swapForm);a.nav("Explore");
    }
    private void routeOptions(android.widget.LinearLayout detail,MarketQuote market,RouteQuotes.Pool selected){
        for(RouteQuotes.Pool other:market.routes.pools){
            if(other==selected)continue;
            String name=poolName(other);
            ui.line(detail,name,market.output(other.out));
            if(market.accountVersion>=other.requiredVersion(market.nativePair()))
                detail.addView(ui.action("Use "+name,false,a.guarded(()->preview(market,other))));
        }
        for(RouteQuotes.Reference price:market.routes.references)
            ui.line(detail,price.viaWeth?"V2 via WETH · reference":"V2 direct · reference",market.output(price.out));
    }
    private static String assetAddress(String asset){return Payment.NATIVE.equals(asset)?"Native ETH":asset;}
    private static String poolName(RouteQuotes.Pool pool){
        if(pool.v4()&&NativeSwap.GH0ST_HOOK.equals(pool.hook))return "Uniswap V4 · GH0ST pool";
        return "Uniswap "+(pool.v4()?"V4":"V3")+" · "+feePct(pool.fee);
    }
    private static String feePct(int fee){return new BigDecimal(fee).movePointLeft(4).stripTrailingZeros().toPlainString()+"%";}
    void allowanceForm(){
        a.layout("allowances","Token approvals");
        ui.hint(WalletNetwork.label("Find spending permissions for a Robinhood address. Discovery reads its public history from Robinhood and Robinscanner."));
        EditText owner=a.field("Wallet address",wallet.shown());
        a.btn("Discover approvals",true,()->{
            String who=positiveAddress(val(owner)),creation="";
            for(JSONObject entry:wallet.recentActions()){
                if(entry.optBoolean("deployment")&&"confirmed".equals(entry.optString("state"))&&who.equalsIgnoreCase(entry.optString("account"))){
                    creation=entry.optString("hash");break;
                }
            }
            AllowanceDiscoveryScreen.open(a,this,who,creation);
        });
        ui.heading("Check a specific spender");
        EditText token=a.field("ERC-20 token",wallet.selectedToken()),spender=a.field("Spender address","");
        a.btn("Check spending limit",true,()->{
            String who=positiveAddress(val(owner)),asset=positiveAddress(val(token)),sp=positiveAddress(val(spender));
            loadAllowance(who,asset,sp);
        });
        try{
            java.util.Set<String> listed=new java.util.HashSet<>();
            String own=wallet.dappAccount();
            for(JSONObject record:wallet.recentActions()){
                if(own.isEmpty()||!own.equals(record.optString("account"))||!record.has("action"))continue;
                WalletAction action=WalletAction.fromJson(record.getJSONObject("action"));
                if(!action.isApproval()||!listed.add(action.tokenIn+action.spender))continue;
                if(listed.size()==1)ui.heading("Previously reviewed");
                ui.row("key",record.getString("asset")+" · "+action.spender.substring(0,8)+"…"+action.spender.substring(36),
                    WalletNetwork.label("Read current allowance on Robinhood"),a.guarded(()->loadAllowance(own,action.tokenIn,action.spender)));
                if(listed.size()>=8)break;
            }
        }catch(Exception e){a.fail(e);}
        a.nav("Explore");
    }
    void loadAllowance(String who,String asset,String sp){
        a.job("Reading token and spending limit…",()->{
            RobinhoodChain.Snapshot s=metadata(who,asset);
            return new AllowanceView(who,asset,sp,symbol(asset,s),s.tokenDecimals,chain.allowance(asset,who,sp),s.tokenBalance);
        },this::allowance);
    }
    private static final class AllowanceView{
        final String account,token,spender,symbol;final int decimals;final BigInteger current,balance;
        AllowanceView(String a,String t,String s,String unit,int d,BigInteger c,BigInteger b){account=a;token=t;spender=s;symbol=unit;decimals=d;current=c;balance=b;}
    }
    private void allowance(AllowanceView v){
        a.layout("allowance-detail","Spending limit");
        ui.line(a.page,"Account",v.account);ui.line(a.page,"Token",v.token);ui.line(a.page,"Spender",v.spender);
        ui.line(a.page,"Current limit",allowanceText(v.current,v.decimals,v.symbol));
        ui.line(a.page,"Balance",display(v.balance.toString(),v.decimals,v.symbol));
        if(v.account.equals(wallet.dappAccount())){
            EditText limit=a.field("New total limit in "+v.symbol,"");
            a.btn("Review new limit",true,()->prepare(null,DappAction.approve(v.account,v.token,v.spender,OnlineWallet.amount(val(limit),v.decimals))));
            if(v.current.signum()>0)a.btn("Review revocation",false,()->prepare(null,DappAction.approve(v.account,v.token,v.spender,BigInteger.ZERO)));
        }
        a.nav("Explore");
    }
    private static String allowanceText(BigInteger n,int decimals,String unit){
        return n.equals(BigInteger.ONE.shiftLeft(256).subtract(BigInteger.ONE))?"Unlimited":display(n.toString(),decimals,unit);
    }
    static final class Plan{
        final WalletAction action;final RobinhoodChain.Quote gas;final String inputSymbol,outputSymbol;
        final int inDecimals,outDecimals,fee;final BigInteger tokenBalance,quote;final String spenderDescription;
        Plan(WalletAction action,RobinhoodChain.Quote gas,String in,String out,int decimals,int outputDecimals,int fee,BigInteger balance,BigInteger quote,String spenderDescription){
            this.action=action;this.gas=gas;inputSymbol=in;outputSymbol=out;inDecimals=decimals;outDecimals=outputDecimals;this.fee=fee;tokenBalance=balance;this.quote=quote;this.spenderDescription=spenderDescription;
        }
        JSONObject journal()throws Exception{
            return new JSONObject().put("action",action.json()).put("asset",inputSymbol).put("decimals",inDecimals)
                .put("outputAsset",outputSymbol).put("outputDecimals",outDecimals);
        }
    }
    void prepare(DappTicket ticket,DappAction d){prepare(ticket,d,null,null);}
    private void prepare(DappTicket ticket,DappAction d,MarketQuote market,RouteQuotes.Pool pool){
        a.job(WalletNetwork.label("Checking account, allowance and Robinhood fees…"),()->{
            wallet.requireClear();
            Payment.check(ticket==null||ticket.valid(),"Dapp connection expired.");
            String account=wallet.dappAccount(),key=a.vault.publicKey();
            Payment.check(!account.isEmpty()&&account.equals(d.from),"Return to the connected smart account.");
            RobinhoodChain.Attestation att=chain.attest(account,key);
            if(d.websiteData!=null){
                if(ticket==null){
                    Payment.check(att.version>=4,WalletNetwork.label("This account supports ERC-20 swaps. Open Settings → Robinhood account → Trading account options to review a native ETH trading account."));
                }
                WebsiteRoute route=chain.websiteTerms(account,key,d.spender,d.websiteValue,d.websiteData);
                if(ticket==null)Payment.check(route.input.equals(d.tokenIn)&&route.output.equals(d.tokenOut)&&route.amount.equals(d.amount)&&route.minimum.equals(d.minOut),"The router’s terms differ from the selected quote.");
                boolean nativeIn=Payment.NATIVE.equals(route.input),nativeOut=Payment.NATIVE.equals(route.output);
                RobinhoodChain.Snapshot in=chain.snapshot(account,null,route.input);
                RobinhoodChain.Snapshot out=chain.snapshot(null,null,route.output);
                Payment.check((nativeIn||in.tokenDecimals>=0 && in.tokenDecimals<=77)&&(nativeOut||out.tokenDecimals>=0 && out.tokenDecimals<=77),"Token decimals unavailable.");
                BigInteger expiry=att.timestamp.add(BigInteger.valueOf(600)).min(route.deadline);
                WalletAction op=WalletAction.website(account,d.spender,route.input,route.output,route.amount.toString(),route.minimum.toString(),att.nonce.toString(),expiry.toString(),d.websiteData);
                RobinhoodChain.Quote gas=chain.planAction(a.vault.feeAddress(),op,key);
                return new Plan(op,gas,nativeIn?"ETH":symbol(route.input,in),nativeOut?"ETH":symbol(route.output,out),nativeIn?18:in.tokenDecimals,
                    nativeOut?18:out.tokenDecimals,0,nativeIn?in.accountBalance:in.tokenBalance,null,WalletNetwork.label("Verified Robinhood Universal Router")+(d.routerGasHint==null?"":". Website gas estimate: "+d.routerGasHint+" units. Your separate ETH fee review includes account verification."));
            }
            Payment.check(att.version>=2,WalletNetwork.label("This account supports payments. Open Settings → Robinhood account to choose or create a trading account."));
            RobinhoodChain.Snapshot in=metadata(account,d.tokenIn);
            BigInteger previous=chain.allowance(d.tokenIn,account,d.spender);
            String nonce=att.nonce.toString(),expiry=att.timestamp.add(BigInteger.valueOf(600)).toString();
            WalletAction action=d.swap?WalletAction.swap(account,d.spender,d.tokenIn,d.tokenOut,d.fee,d.amount.toString(),d.minOut.toString(),previous.toString(),nonce,expiry)
                :WalletAction.approval(account,d.tokenIn,d.spender,previous.toString(),d.amount.toString(),nonce,expiry);
            RobinhoodChain.Snapshot out=d.swap?metadata(null,d.tokenOut):null;
            BigInteger est=d.swap?DexRouter.quote(chain,d.tokenIn,d.tokenOut,d.amount,d.fee):null;
            if(d.swap)Payment.check(est.compareTo(d.minOut)>=0,"Pool quote is below the requested minimum output. Request a new quote.");
            RobinhoodChain.Quote gas=chain.planAction(a.vault.feeAddress(),action,key);
            return new Plan(action,gas,symbol(d.tokenIn,in),out==null?"":symbol(d.tokenOut,out),in.tokenDecimals,out==null?0:out.tokenDecimals,d.fee,in.tokenBalance,est,chain.spenderDescription(action.spender,gas.block));
        },plan->{
            Payment.check(ticket==null||ticket.valid(),"Dapp connection expired.");
            if(market!=null)swapReview(plan,market,pool);
            else review(ticket,plan);
        },e->failed(ticket,e));
    }
    private static final class PermitBalance{
        final RobinhoodChain.Snapshot token;
        final BigInteger approved;
        PermitBalance(RobinhoodChain.Snapshot token,BigInteger approved){this.token=token;this.approved=approved;}
    }
    void permit(DappTicket ticket,WebsitePermit p){
        String key=a.vault.publicKey();
        a.job("Checking Uniswap’s spending request…",()->{
            chain.checkPermit(p,key,null);
            return new PermitBalance(metadata(p.owner,p.token),chain.allowance(p.token,p.owner,WebsitePermit.PERMIT2));
        },current->{
            RobinhoodChain.Snapshot m=current.token;
            Payment.check(ticket.valid(),"Website connection changed.");
            String unit=symbol(p.token,m);
            boolean unlimited=p.amount.equals(BigInteger.ONE.shiftLeft(160).subtract(BigInteger.ONE));
            a.layout("trade-review","Review Uniswap permit");
            ui.amountCard("MAXIMUM TOKEN PERMISSION",unlimited?"Unlimited "+unit:display(p.amount.toString(),m.tokenDecimals,unit),p.token,WalletNetwork.label("Robinhood · Permit2"));
            ui.line(a.page,"Website",ticket.origin);ui.line(a.page,"Account",p.owner);
            ui.line(a.page,"Token",p.token);ui.line(a.page,"Router that can spend",p.spender);ui.line(a.page,"Permit2 contract",WebsitePermit.PERMIT2);
            ui.line(a.page,"Current token balance",display(m.tokenBalance.toString(),m.tokenDecimals,unit));
            ui.line(a.page,"Token approval to Permit2",allowanceText(current.approved,m.tokenDecimals,unit));
            ui.line(a.page,"Spendable with this permit now",display(p.amount.min(m.tokenBalance).min(current.approved).toString(),m.tokenDecimals,unit));
            ui.line(a.page,"Permission expires",permitTime(p.expiration));ui.line(a.page,"Signature usable until",permitTime(p.deadline));
            ui.note("Separate spending permission","This signature lets the specified router use your token through Permit2, up to this limit and your token approval. The next screen reviews the swap separately.");
            a.btn(unlimited?"Authorize unlimited router permit":"Authorize router permit",true,()->a.auth("Sign Uniswap permit","Authorize the spending limit shown.",()->a.job("Verifying your post-quantum permit…",()->{
                Payment.check(ticket.valid()&&wallet.dappAccount().equals(p.owner),"Account or website changed.");
                chain.checkPermit(p,key,null);byte[] secret=a.vault.load();String envelope;
                try{envelope=p.envelope(Payment.sign(secret,p.witness()));}finally{java.util.Arrays.fill(secret,(byte)0);}
                chain.checkPermit(p,key,envelope);Payment.check(ticket.valid(),"Website changed.");return envelope;
            },signed->a.finishRequest(ticket,signed,0,""),e->failed(ticket,e)),()->cancel(ticket)));
            a.btn("Cancel",false,()->cancel(ticket));
        },e->failed(ticket,e));
    }
    private static String permitTime(BigInteger seconds){
        if(seconds.bitLength()>38)return "No practical expiry";
        return java.text.DateFormat.getDateTimeInstance().format(new java.util.Date(seconds.longValue()*1000));
    }
    private void failed(DappTicket ticket,Exception e){if(ticket!=null)a.finishRequest(ticket,null,-32000,e.getMessage());a.fail(e);}
    private void cancel(DappTicket ticket){if(ticket!=null)a.finishRequest(ticket,null,4001,"Request declined.");else wallet.home();}
    private void swapReview(Plan plan,MarketQuote market,RouteQuotes.Pool pool){
        WalletAction op=plan.action;
        a.layout("swap-review","Review swap");
        ui.amountCard("YOU RECEIVE · ESTIMATED",market.approximate(plan.quote==null?pool.out:plan.quote),"",WalletNetwork.label("Robinhood"));
        ui.line(a.page,"You pay",display(op.amount,plan.inDecimals,plan.inputSymbol));
        ui.line(a.page,"Minimum received",display(op.minOut,plan.outDecimals,plan.outputSymbol));
        ui.line(a.page,"Maximum network fee",display(plan.gas.maxFee.toString(),18,"ETH"));
        if(market.bps>=500)ui.hint("Your price tolerance is "+market.tolerance()+"%. Check the minimum before signing.");
        if(plan.gas.payerBalance.compareTo(plan.gas.maxFee)<0){
            ui.hint("Add "+display(plan.gas.maxFee.subtract(plan.gas.payerBalance).toString(),18,"ETH")+" to cover the maximum network fee.");
            wallet.address("Network fee address",plan.gas.from);
            a.btn("Refresh balance and price",true,this::refreshSwap);
        }else{
            a.btn("Confirm swap",true,()->a.job("Checking your swap…",()->chain.planAction(plan.gas.from,op,plan.gas.publicKey),
                checked->{
                    Payment.check(checked.from.equals(plan.gas.from)&&checked.nonce.equals(plan.gas.nonce)&&checked.maxFee.compareTo(plan.gas.maxFee)<=0
                        &&checked.payerBalance.compareTo(plan.gas.maxFee)>=0,"The network fee changed. Refresh your review.");
                    confirm(null,plan);
                }));
        }
        a.btn("Edit swap",false,this::swapForm);
        android.widget.LinearLayout detail=ui.details();
        ui.line(detail,"Expected amount",market.output(plan.quote==null?pool.out:plan.quote));
        ui.line(detail,"Receive at",op.account);ui.line(detail,"Fee paid by",plan.gas.from);
        ui.line(detail,"Route",poolName(pool));ui.line(detail,"Slippage",market.tolerance()+"%");
        ui.line(detail,"Input asset",assetAddress(op.tokenIn));ui.line(detail,"Output asset",assetAddress(op.tokenOut));
        ui.line(detail,"Router",op.spender);ui.line(detail,"Expires",permitTime(new BigInteger(op.expiry)));
        ui.line(detail,"Signature","Post-quantum");
        routeOptions(detail,market,pool);
    }
    private void review(DappTicket ticket,Plan p){
        WalletAction op=p.action;boolean approval=op.isApproval(),revoke=approval&&"0".equals(op.amount);
        a.layout("trade-review",approval?(revoke?"Revoke approval":"Review token approval"):"Review swap");
        ui.amountCard(approval?"SPENDER LIMIT ON CONFIRMATION":"EXACT SWAP INPUT",(approval?allowanceText(new BigInteger(op.amount),p.inDecimals,p.inputSymbol):display(op.amount,p.inDecimals,p.inputSymbol)),assetAddress(op.tokenIn),WalletNetwork.label("Robinhood · chain 4663"));
        ui.line(a.page,"Authorization","Post-quantum signature");
        if(ticket!=null){
            ui.line(a.page,ticket.browser?"Dapp website":"Dapp-reported site",ticket.origin);
            ui.hint(SiteSafety.describe(a,ticket.origin));
        }
        ui.line(a.page,approval?"Spender":"Router & spender",op.spender);
        if(!revoke)ui.hint(p.spenderDescription);
        ui.line(a.page,"From account",op.account);ui.line(a.page,"Input asset",assetAddress(op.tokenIn));
        ui.line(a.page,"Current balance",display(p.tokenBalance.toString(),p.inDecimals,p.inputSymbol));
        BigInteger prior=new BigInteger(op.expectedAllowance);
        if(op.websiteData==null)ui.line(a.page,"Existing allowance",allowanceText(prior,p.inDecimals,p.inputSymbol));
        if(approval){
            ui.line(a.page,"New total allowance",allowanceText(new BigInteger(op.amount),p.inDecimals,p.inputSymbol));
            if(WebsitePermit.PERMIT2.equals(op.spender))ui.hint("This is the token’s approval to Permit2. A second permission names the router that may use it. You can revoke the token approval in GH0ST.");
            ui.line(a.page,"Spendable once confirmed",display(new BigInteger(op.amount).min(p.tokenBalance).toString(),p.inDecimals,p.inputSymbol));
            if(!revoke&&p.tokenBalance.signum()>0&&new BigInteger(op.amount).compareTo(p.tokenBalance)>=0)
                ui.hint("This permission covers the entire current token balance.");
            if(!revoke&&new BigInteger(op.amount).compareTo(p.tokenBalance)>0)
                ui.hint("This limit also covers tokens deposited later.");
            ui.note(revoke?"Permission removed on confirmation":"Ongoing permission",revoke?"After confirmation this spender’s standard allowance for this token is zero.":"Once confirmed, this address can pull up to the new limit without another signature, and choose where to send the tokens. The allowance lasts until spent, changed or revoked.");
        }else if(op.websiteData!=null){
            ui.line(a.page,"Method",ticket==null?"In-app ETH swap · exact input":"Uniswap website · exact input");
            ui.line(a.page,"Output asset",assetAddress(op.tokenOut));
            ui.line(a.page,"Minimum received",display(op.minOut,p.outDecimals,p.outputSymbol));
            ui.line(a.page,"Receives at",op.account);
            ui.line(a.page,"Router request hash",ChainCodec.hash(op.websiteData));
            ui.note("One swap only",Payment.NATIVE.equals(op.tokenIn)?"The router receives exactly the ETH shown. No token allowance is required.":"The account checks the exact debit and clears this router’s Permit2 allowance when the swap finishes. Any separate token approval to Permit2 can be managed in Token approvals.");
        }else{
            ui.line(a.page,"Output asset",assetAddress(op.tokenOut));ui.line(a.page,"Receives at",op.account);
            ui.line(a.page,"Expected output",display(p.quote.toString(),p.outDecimals,p.outputSymbol));
            ui.line(a.page,"Minimum received",display(op.minOut,p.outDecimals,p.outputSymbol));
            java.math.BigDecimal tolerance=new java.math.BigDecimal(p.quote.subtract(new BigInteger(op.minOut)))
                .multiply(java.math.BigDecimal.valueOf(100)).divide(new java.math.BigDecimal(p.quote),2,java.math.RoundingMode.HALF_UP);
            ui.line(a.page,"Below current quote",tolerance.stripTrailingZeros().toPlainString()+"%");
            if(tolerance.compareTo(BigDecimal.valueOf(5))>=0)ui.hint("This minimum permits substantially less output than the current pool quote.");
            ui.line(a.page,"Pool fee",feePct(p.fee));ui.line(a.page,"Allowance afterward","0 "+p.inputSymbol);
            ui.note("One swap only","The router receives the exact input allowance for this swap. A successful swap clears its allowance. A revert restores the previous state.");
        }
        ui.line(a.page,"Gas payer",p.gas.from);ui.line(a.page,"Maximum gas fee",display(p.gas.maxFee.toString(),18,"ETH"));
        ui.line(a.page,"Request expires",java.text.DateFormat.getDateTimeInstance().format(new java.util.Date(Long.parseLong(op.expiry)*1000)));
        if(p.gas.payerBalance.compareTo(p.gas.maxFee)>=0)
            a.btn(revoke?"Confirm revocation":approval?"Approve spending limit":"Approve swap",true,()->{
                if(ticket!=null&&!ticket.valid()){cancel(ticket);return;}
                // Recheck network state before the short device-authentication window begins.
                a.job("Rechecking the reviewed terms…",()->chain.planAction(p.gas.from,op,p.gas.publicKey),
                    checked->confirm(ticket,p),e->failed(ticket,e));
            });
        else ui.hint(WalletNetwork.label("Add Robinhood ETH to the fee address to cover the displayed maximum."));
        a.btn("Cancel",false,()->cancel(ticket));
    }
    private void confirm(DappTicket ticket,Plan p){
        if(ticket!=null&&!ticket.valid()){cancel(ticket);return;}
        boolean approval=p.action.isApproval(),revoke=approval&&"0".equals(p.action.amount);
        String prompt=approval?(revoke?"Use your post-quantum key to remove this spender’s allowance.":"Use your post-quantum key to set this spender’s new limit."):
            "Use your post-quantum key to sign the exact input and minimum you receive.";
        a.auth(revoke?"Revoke token approval":approval?"Set spending limit":"Sign swap",prompt,()->a.job("Signing and checking execution…",
            ()->wallet.submitTrade(ticket,p),item->{
                if(ticket==null){if(!p.action.isApproval())draft=null;wallet.openRecord(item);return;}
                String state=item.getString("state"),hash=item.getString("hash");
                if("pending".equals(state)||"confirmed".equals(state))a.finishRequest(ticket,hash,0,"");
                else a.finishRequest(ticket,null,-32000,"Check Activity before retrying. Submission state: "+state+", hash "+hash);
            },e->failed(ticket,e)),()->cancel(ticket));
    }

}
