package fyi.gh0st.wallet;

import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.widget.EditText;
import org.json.JSONObject;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.text.DateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class OnlineWallet {
    static final String GH0ST="0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559";
    private final WalletActivity a;
    private final WalletUi ui;
    private final Vault vault;
    private final RobinhoodChain chain=new RobinhoodChain();
    private final SharedPreferences prefs;
    private final WalletHistory history;
    final TradeScreen trades;
    private final Handler timer=new Handler(Looper.getMainLooper());
    private final ExecutorService reads=Executors.newFixedThreadPool(2);
    private RobinhoodChain.Snapshot latest;
    private RobinhoodChain.HomeBalances balances;
    private String latestAccount="",latestPayer="",latestToken="",latestKey="",readError="",tokenError="";
    private long updated;
    private int fetchId,readingVisit;
    private boolean latestWatching,reading;
    OnlineWallet(WalletActivity a){
        this.a=a;ui=a.ui;vault=a.vault;history=new WalletHistory(a);
        trades=new TradeScreen(a,this,chain,reads);
        prefs=a.getSharedPreferences(WalletNetwork.storage("robinhood-preferences"),Context.MODE_PRIVATE);
    }
    void close(){timer.removeCallbacksAndMessages(null);reads.shutdownNow();}
    private String own(){return vault.pinned(Payment.ROBINHOOD);}
    private String watch(){return prefs.getString("watch","");}
    java.util.List<JSONObject> recentActions()throws Exception{return history.list(vault.publicKey());}
    String selectedToken(){return selected();}
    private String selected(){return prefs.getString("token",WalletNetwork.ethereum?DexRouter.USDG:GH0ST);}
    String dappAccount(){
        String account=own();
        return watch().isEmpty()&&vault.readyToSign()&&!account.isEmpty()&&!vault.feeAddress().isEmpty()?account:"";
    }
    void attestDappAccount(String account)throws Exception{
        String key=vault.publicKey();
        Payment.check(!account.isEmpty()&&account.equals(dappAccount()),"Account changed. Reconnect the dapp.");
        chain.attest(account,key);
        Payment.check(account.equals(dappAccount())&&key.equals(vault.publicKey()),"Account changed during verification.");
    }
    void watchScanned(String addr){prefs.edit().putString("watch",Payment.address(addr)).apply();home();}
    String shown(){return watch().isEmpty()?own():watch();}
    private static String units(BigInteger n,int decimals){
        return new BigDecimal(n,decimals).stripTrailingZeros().toPlainString();
    }
    private static String eth(BigInteger n){return n==null?"—":units(n,18)+" ETH";}
    static String tokenSymbol(String contract,String reported){
        return PortfolioData.sym(contract,reported);
    }
    private static String time(long millis){return DateFormat.getTimeInstance(DateFormat.MEDIUM).format(new Date(millis));}
    private static String err(Exception e){return e.getMessage()==null?"Connection unavailable.":e.getMessage();}
    private static String shortAddr(String s){return s.substring(0,8)+"…"+s.substring(s.length()-6);}
    private void copy(String what,String value){
        ClipboardManager cb=(ClipboardManager)a.getSystemService(Context.CLIPBOARD_SERVICE);
        cb.setPrimaryClip(ClipData.newPlainText(what,value));a.message(what+" copied.");
    }
    void address(String name,String value){
        ui.addressCard(name,value,a.guarded(()->copy(name,value)));
    }
    void walletReady(){
        prefs.edit().remove("watch").apply();
        a.accountChanged();
        home();
    }
    void walletRecovered(){
        walletReady();
        String key=vault.publicKey(),payer=vault.feeAddress();
        if(!own().isEmpty()||payer.isEmpty())return;
        reads.execute(()->{
            String found;
            try{found=chain.recoverFirstAccount(payer,key);}
            catch(Exception e){return;} // Manual discovery stays available if Robinhood is offline.
            if(found.isEmpty())return;
            a.runOnUiThread(()->{
                if(!a.visible(a.viewToken)||!"home".equals(a.screen)||!watch().isEmpty()
                        ||!own().isEmpty()||!key.equals(vault.publicKey())||!payer.equals(vault.feeAddress()))return;
                a.guarded(()->{
                    remember(key,found);
                    home();a.message("Your recovered account is ready to select.");
                }).run();
            });
        });
    }
    void home(){
        if(vault.publicKey().isEmpty()&&watch().isEmpty()){
            a.layout("home","");
            ui.welcomeCard();
            a.btn("Create wallet",true,a::createWallet);
            a.btn("Import wallet",false,a::importWallet);
            ui.row("◎","Watch an address","View balances without signing in",a.guarded(this::watchAddress));
            a.nav("Wallet");
            return;
        }
        boolean watching=!watch().isEmpty();
        boolean changed=!shown().equals(latestAccount)||!vault.feeAddress().equals(latestPayer)||!selected().equals(latestToken)
                ||!vault.publicKey().equals(latestKey)||latestWatching!=watching;
        if(!changed&&reading&&a.visible(readingVisit)&&"home".equals(a.screen))return;
        if(changed){latest=null;balances=null;updated=0;readError="";tokenError="";}
        paintHome();
        refreshHome();
    }
    private void showAccounts(String active){
        ui.heading("Your accounts");
        String payer=vault.feeAddress();
        String original=payer.isEmpty()?"":RobinhoodChain.firstAccount(payer);
        if(balances==null){
            if(!active.isEmpty())ui.accountBalanceRow("Wallet",active,"—","Selected",null);
            if(!payer.isEmpty())ui.accountBalanceRow("Network fees",payer,"—","Gas only",null);
            if(readError.isEmpty())ui.hint(WalletNetwork.label("Checking accounts on Robinhood…"));
            return;
        }
        java.util.List<RobinhoodChain.HomeAccount> ordered=new java.util.ArrayList<>(balances.accounts);
        ordered.sort(java.util.Comparator.comparing((RobinhoodChain.HomeAccount row)->row.fee)
                .thenComparing(row->!row.address.equalsIgnoreCase(original)).thenComparing(row->row.address));
        for(RobinhoodChain.HomeAccount item:ordered){
            boolean selected=!item.fee&&item.address.equalsIgnoreCase(active);
            String name=item.fee?"Network fees":item.address.equalsIgnoreCase(original)?"Original wallet"
                    :item.version>=2?"Trading wallet":"Wallet";
            boolean canSwitch=!item.fee&&!selected&&item.version>0;
            String status=item.fee?"Gas only":selected?"Selected":canSwitch?"Switch":"Unverified";
            ui.accountBalanceRow(name,item.address,eth(item.balance),status,canSwitch?a.guarded(()->link(item.address)):null);
        }
        if(!balances.discoveryComplete){
            ui.hint("Some accounts could not be checked. A complete total is unavailable.");
            ui.row("+","Link an existing wallet",WalletNetwork.label("Enter a Robinhood wallet address"),a.guarded(()->inputAddress("Existing GH0ST wallet address","",this::link)));
        }
        else if(balances.total==null)ui.hint("The total will appear when all balances are available.");
    }
    private void paintHome(){
        a.layout("home","");
        String account=shown();
        boolean watching=!watch().isEmpty();
        if(watching){
            ui.amountCard("WATCHED ETH BALANCE",latest==null?null:eth(latest.accountBalance),account,"Watch only",true);
            ui.row("↩","Return to my wallet","Leave watch-only view",a.guarded(()->{prefs.edit().remove("watch").apply();home();}));
        }else{
            ui.amountCard("TOTAL ETH",balances==null?null:eth(balances.total),"","Wallets and network fees",true);
            showAccounts(account);
        }
        if(!readError.isEmpty())ui.hint((updated==0?WalletNetwork.label("Couldn’t refresh Robinhood. "):"Showing balances from "+time(updated)+WalletNetwork.label(". Couldn’t refresh Robinhood. "))+readError);
        if(!watching&&account.isEmpty()&&(balances!=null||!readError.isEmpty())){
            if(balances!=null&&balances.accounts.stream().anyMatch(row->!row.fee&&row.version>0))
                ui.hint("Select a wallet to send and receive.");
            else ui.row("◇","Set up a wallet",WalletNetwork.label("Activate or link an existing Robinhood wallet"),a.guarded(this::setup));
        }
        ui.walletActions(watching||account.isEmpty()?null:a.guarded(this::send),watching||account.isEmpty()?null:a.guarded(this::receive),a.guarded(trades::swapForm),a.guarded(a::scanQr));
        if(!account.isEmpty()){
            ui.heading(watching?"Watched assets":"Selected wallet assets");
            ui.row("chart","Portfolio and history","Tokens, NFTs, positions and incoming transfers",a.guarded(()->PortfolioScreen.open(a,account)));
            ui.assetRow("ETH","Ether",latest==null||latest.accountBalance==null?"—":eth(latest.accountBalance),a.guarded(()->ChartScreen.open(a,null,"Wrapped ETH")));
            String symbol=tokenSymbol(selected(),latest==null?"ERC-20":latest.tokenSymbol);
            String tokenAmount=latest==null||latest.tokenBalance==null?"—":(latest.tokenDecimals>=0?units(latest.tokenBalance,latest.tokenDecimals):latest.tokenBalance.toString()+" base units");
            ui.assetRow(symbol,GH0ST.equals(selected())?"GH0ST protocol":"Selected token",tokenAmount,a.guarded(()->ChartScreen.open(a,selected(),symbol)));
            if(!tokenError.isEmpty())ui.hint("Token balance unavailable. "+tokenError);
            ui.row("+","Choose token",shortAddr(selected()),a.guarded(this::chooseToken));
        }
        ui.heading("Network");
        ui.line(a.page,"Gas price",latest==null||latest.gasPrice==null?"—":units(latest.gasPrice,9)+" gwei");
        if(latest!=null)ui.line(a.page,"Block",latest.block.toString());
        ui.row("↻","Refresh balances",reading?WalletNetwork.label("Connecting to Robinhood"):"Read latest block and fees",a.guarded(this::home));
        ui.row("◎","Watch an address",WalletNetwork.label("View a Robinhood balance"),a.guarded(this::watchAddress));
        a.nav("Wallet");
    }
    private void refreshHome(){
        final String account=shown(),payer=vault.feeAddress(),token=selected(),key=vault.publicKey();
        final boolean watching=!watch().isEmpty();
        final int visit=a.viewToken,id=++fetchId;
        latestAccount=account;latestPayer=payer;latestToken=token;latestKey=key;latestWatching=watching;reading=true;readingVisit=visit;
        reads.execute(()->{
            RobinhoodChain.HomeBalances all=null;
            RobinhoodChain.Snapshot result=null;String problem="",tokenProblem="";
            try{
                if(watching){
                    try{result=chain.snapshot(account,null,token);}
                    catch(Exception tokenFailure){tokenProblem=err(tokenFailure);result=chain.snapshot(account,null,null);}
                }else{
                    java.util.Set<String> saved=new java.util.TreeSet<>(prefs.getStringSet("accounts."+key,java.util.Collections.emptySet()));
                    for(JSONObject record:history.list(key)){
                        if(record.optBoolean("deployment")&&"confirmed".equals(record.optString("state")))
                            saved.add(record.getString("account"));
                    }
                    all=chain.homeBalances(account,payer,key,saved,token);
                    result=all.selected;tokenProblem=all.tokenError;
                }
            }catch(Exception failure){problem=err(failure);}
            final RobinhoodChain.HomeBalances inventory=all;
            final RobinhoodChain.Snapshot got=result;final String error=problem,tError=tokenProblem;
            a.runOnUiThread(()->{
                if(id!=fetchId)return;
                reading=false;
                if(!a.visible(visit)||!account.equals(shown())||!key.equals(vault.publicKey())
                        ||!payer.equals(vault.feeAddress())||watching!=(!watch().isEmpty())||!token.equals(selected()))return;
                readError=error;tokenError=tError;
                if(got!=null){latest=got;balances=inventory;updated=System.currentTimeMillis();}
                int scroll=ui.scrollY();paintHome();ui.restoreScroll(scroll);int next=a.viewToken;
                timer.postDelayed(()->{if(a.visible(next))refreshHome();},20000);
            });
        });
    }
    private void inputAddress(String title,String initial,WalletActivity.Done<String> done){
        EditText edit=new EditText(a);edit.setSingleLine(true);edit.setHint("0x…");edit.setText(initial);
        edit.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO);
        a.showSecure(new AlertDialog.Builder(a).setTitle(title).setView(edit).setNegativeButton("Cancel",null)
            .setPositiveButton("Continue",(d,w)->{try{
                String result=Payment.address(edit.getText().toString().trim());
                Payment.check(!Payment.NATIVE.equals(result),"Use a nonzero address.");done.run(result);
            }catch(Exception ex){a.fail(ex);}}));
    }
    private void watchInfo(){a.message("This address is watch only. Return to your wallet to send or receive.");}
    private void watchAddress(){inputAddress(WalletNetwork.label("Watch a Robinhood address"),watch(),s->{prefs.edit().putString("watch",s).apply();home();});}
    private void chooseToken(){inputAddress("Choose an ERC-20 contract",selected(),s->a.job(WalletNetwork.label("Checking token on Robinhood…"),
        ()->chain.snapshot(shown().isEmpty()?null:shown(),null,s),state->{
            Payment.check(state.tokenDecimals>=0,"This token did not return a supported balance or decimals.");
            prefs.edit().putString("token",s).apply();home();
        }));}

    void setup(){
        a.layout("setup",WalletNetwork.label("Robinhood account"));
        if(vault.publicKey().isEmpty()){
            a.btn("Create wallet",true,a::createWallet);
            a.btn("Import wallet",false,a::importWallet);
        }else if(vault.feeAddress().isEmpty()){
            ui.hint(WalletNetwork.label("Unlock to find the address that pays your Robinhood fees."));
            a.btn("Continue",true,()->a.auth("Set up network fees",()->a.job("Preparing fee address…",vault::enableFeeAddress,s->setup()),null));
        }else{
            String payer=vault.feeAddress(),account=own();
            if(account.isEmpty()){
                ui.hint(WalletNetwork.label("Activation creates your wallet address on Robinhood. Review the one-time network fee before you sign."));
                a.btn("Review activation",true,this::deploy);
                ui.heading("Used this wallet before?");
                a.btn("Find my existing account",false,()->link(RobinhoodChain.firstAccount(payer)));
                a.btn("Enter an existing wallet address",false,()->inputAddress("Existing GH0ST wallet address","",this::link));
            }else{
                address("Wallet address",account);
                a.btn("Receive funds",true,this::receive);
                a.btn("Trading account options",false,this::tradingOptions);
                for(String other:prefs.getStringSet("accounts."+vault.publicKey(),java.util.Collections.emptySet()))
                    if(!other.equals(account))ui.row("◇","Switch account",other,a.guarded(()->link(other)));
                String first=RobinhoodChain.firstAccount(payer);
                if(!first.equals(account))a.btn("Find my first account",false,()->link(first));
                a.btn("Link another wallet address",false,()->inputAddress("Existing GH0ST wallet address","",this::link));
            }
            ui.heading("Network fees");
            ui.hint(WalletNetwork.label("Send Robinhood ETH here to cover network fees. Receive tokens at your wallet address."));
            address("Fee address · ETH only",payer);
            a.btn("Check fee balance",false,()->a.job(WalletNetwork.label("Reading Robinhood…"),()->chain.snapshot(null,payer,null),s->a.message("Network fee address holds "+eth(s.payerBalance)+".")));
        }
        a.nav("Keys");
    }
    private synchronized void remember(String key,String address){
        if(address.isEmpty())return;
        String slot="accounts."+key;
        java.util.Set<String> saved=new java.util.HashSet<>(prefs.getStringSet(slot,java.util.Collections.emptySet()));
        if(saved.add(address))Payment.check(prefs.edit().putStringSet(slot,saved).commit(),"Could not save the account address.");
    }
    void chooseSwapAccount(int requiredVersion,Runnable resume){
        String key=vault.publicKey(),payer=vault.feeAddress(),current=own();
        if(!watch().isEmpty()){
            a.layout("setup","Connect your wallet");
            ui.hint("You’re viewing a watch-only address. Return to your wallet to swap.");
            a.btn("Return to my wallet",true,()->{prefs.edit().remove("watch").apply();a.accountChanged();resume.run();});
            return;
        }
        if(key.isEmpty()||payer.isEmpty()||!vault.readyToSign()){setup();return;}
        a.job("Finding your trading wallet…",()->{
            java.util.Set<String> candidates=new java.util.LinkedHashSet<>();
            for(JSONObject record:history.list(key)){
                if(!record.optBoolean("deployment"))continue;
                if(!WalletHistory.terminal(record.getString("state")))record=track(record.getString("hash"));
                if(!WalletHistory.terminal(record.getString("state")))return record;
                if("confirmed".equals(record.getString("state"))&&record.optInt("accountVersion",1)>=requiredVersion)
                    candidates.add(record.getString("account"));
            }
            candidates.addAll(prefs.getStringSet("accounts."+key,java.util.Collections.emptySet()));
            org.json.JSONArray available=new org.json.JSONArray();
            for(String candidate:candidates){
                if(candidate.equals(current)&&!current.isEmpty())continue;
                if(chain.attest(candidate,key).version>=requiredVersion)available.put(candidate);
            }
            if(available.length()==0){
                for(String candidate:chain.discoverTradingAccounts(payer,key,requiredVersion))
                    if(!candidate.equals(current))available.put(candidate);
            }
            return new JSONObject().put("available",available);
        },result->{
            Payment.check(key.equals(vault.publicKey())&&payer.equals(vault.feeAddress())&&current.equals(own()),"Wallet changed. Open Swap again.");
            if(!result.has("available")){openRecord(result);return;}
            org.json.JSONArray available=result.getJSONArray("available");
            a.layout("setup","Connect your trading wallet");
            if(available.length()>0){
                ui.hint("Your key already controls a wallet for this swap. Selecting it is free. Funds stay at their current address.");
                for(int i=0;i<available.length();i++){
                    String target=available.getString(i);
                    ui.line(a.page,"Wallet",target);
                    a.btn("Review wallet "+shortAddr(target),true,()->useSwapAccount(target,key,requiredVersion,resume));
                }
            }else{
                ui.hint("If you already created a trading wallet, link its address for free. Creating a new one has a one-time network fee.");
            }
            a.btn("Link an existing wallet",available.length()==0,()->inputAddress("Trading wallet address","",
                target->link(target,requiredVersion,resume)));
            if(available.length()==0)a.btn("Review one-time setup",false,this::deploy);
            a.btn("Back to swap",false,trades::swapForm);
        });
    }
    private void useSwapAccount(String target,String key,int minVersion,Runnable next){
        Payment.check(key.equals(vault.publicKey()),"Wallet changed. Open Swap again.");
        link(target,minVersion,next);
    }
    private void activateVerified(String target,String previous,String key,Runnable next){
        Payment.check(key.equals(vault.publicKey())&&own().equals(previous),"Wallet changed. Review the address again.");
        remember(key,previous);remember(key,target);
        if(!previous.equals(target))vault.replacePin(previous,target);
        prefs.edit().remove("watch").apply();a.accountChanged();next.run();
    }
    void tradingOptions(){
        String account=own();
        a.job("Checking active account version…",()->chain.attest(account,vault.publicKey()),verified->{
            a.layout("setup","Trading account");
            address("Current account",account);
            if(verified.version>=2){
                ui.note("Trading account active","This account supports transfers, bounded swaps and exact token approvals.");
                a.btn("Swap tokens",true,trades::swapForm);a.btn("Token approvals",false,trades::allowanceForm);
            }else{
                ui.hint("Your current address is a payment-only contract. Create a separate trading account controlled by the same post-quantum key. You decide which assets to transfer and when.");
                boolean existing=false;
                for(JSONObject rec:history.list(vault.publicKey())){
                    if(rec.optInt("accountVersion")>=2&&rec.optBoolean("deployment")&&"confirmed".equals(rec.optString("state"))){
                        String target=rec.getString("account");a.btn("Select trading account "+shortAddr(target),true,()->link(target));existing=true;break;
                    }
                }
                if(!existing)a.btn("Review new trading account",true,this::deploy);
                a.btn("Link existing trading account",false,()->inputAddress("Trading account address","",this::link));
            }
            if(verified.version==2||verified.version==4){
                ui.note("Uniswap website swaps","A V5 account accepts supported Uniswap V3 and V4 routes, has a new address and uses your existing post-quantum key. Your funds stay at the current address until you choose to transfer them.");
                boolean found=false;
                for(JSONObject rec:history.list(vault.publicKey())){
                    if(rec.optInt("accountVersion")==5&&rec.optBoolean("deployment")&&"confirmed".equals(rec.optString("state"))){
                        String target=rec.getString("account");
                        a.btn("Use V5 account "+shortAddr(target),true,()->link(target));found=true;break;
                    }
                }
                if(!found)a.btn("Review V5 account creation",true,this::deploy);
            }
            a.nav("Keys");
        });
    }
    private void link(String address){link(address,1,this::home);}
    private void link(String address,int minVersion,Runnable next){
        String old=own(),key=vault.publicKey();
        a.job("Verifying the account code, signer and verifier…",()->chain.attest(address,key),att->{
            Payment.check(att.version>=minVersion,"This wallet does not support the selected swap.");
            Payment.check(key.equals(vault.publicKey())&&old.equals(own()),"Wallet changed. Review the address again.");
            if(address.equals(old)&&watch().isEmpty()){next.run();return;}
            a.layout("link",old.isEmpty()?"Select this wallet?":"Switch active wallet?");
            ui.hint("This wallet uses your post-quantum signing key. Send, Receive and connected apps use the wallet you select. Switching is free and leaves your funds at their existing addresses.");
            if(!old.isEmpty()&&!old.equals(address))address("Current wallet",old);
            address("Wallet to use",address);
            ui.line(a.page,"Type",att.version==5?"Website trading account · v5":att.version==4?"Website trading account · v4":att.version==2?"Trading account · v2":"Payment account · v1");
            a.btn(old.isEmpty()?"Use this wallet":"Switch to this wallet",true,()->activateVerified(address,old,key,next));
            a.btn(old.isEmpty()?"Not now":"Keep current wallet",false,this::home);
        });
    }
    private void receive(){
        if(own().isEmpty()){setup();return;}
        String account=own(),key=vault.publicKey();
        a.job("Verifying receiving account…",()->chain.attest(account,key),s->{
            a.layout("receive","Receive");
            a.page.addView(ScanCode.image(a,account));
            address(WalletNetwork.label("Robinhood smart account"),account);
            ui.hint(WalletNetwork.label("Send ETH or supported ERC-20 tokens on Robinhood Chain to this address."));
            if(!vault.feeAddress().isEmpty()){
                ui.heading("Network fees");address("Fee address · ETH only",vault.feeAddress());
                ui.hint("Keep only your gas budget here. Payment assets belong in the smart account.");
            }
            a.nav("Wallet");
        });
    }
    private void deploy()throws Exception {
        Payment.check(vault.readyToSign(),"Unlock your wallet to continue.");
        requireClear();
        String payer=vault.feeAddress(),key=vault.publicKey();
        a.job("Checking verifier and pricing deployment…",()->chain.quoteDeployment(payer,key,5),q->reviewPlan(q,null,"",0));
    }
    private void send(){compose(false);}
    private void compose(boolean token){compose(token?selected():null,"",null);}
    void compose(String contract,String prefillRecipient,String baseUnits){
        boolean token=contract!=null;
        if(!watch().isEmpty()){watchInfo();return;}
        if(own().isEmpty()||vault.feeAddress().isEmpty()||!vault.readyToSign()){setup();return;}
        String account=own(),payer=vault.feeAddress();
        a.job("Reading balance and network fee…",()->chain.snapshot(account,payer,contract),s->{
            Payment.check(!token||s.tokenDecimals>=0,"Token decimals unavailable.");
            String symbol=token?tokenSymbol(contract,s.tokenSymbol):"ETH";
            int decimals=token?s.tokenDecimals:18;
            a.layout("send","Send");
            ui.assetRow(symbol,token?shortAddr(contract):"Ether",units(token?s.tokenBalance:s.accountBalance,decimals),null);
            EditText recipient=a.field(WalletNetwork.label("Recipient on Robinhood"),prefillRecipient),quantity=a.field("Amount in "+symbol,baseUnits==null?"":units(new BigInteger(baseUnits),decimals));
            quantity.setInputType(android.text.InputType.TYPE_CLASS_NUMBER|android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL);
            a.btn("Review payment",true,()->{
                requireClear();
                String to=Payment.address(recipient.getText().toString().trim());
                BigInteger amount=amount(quantity.getText().toString().trim(),decimals);
                a.job("Checking account, spending limits and fees…",()->{
                    RobinhoodChain.Attestation at=chain.attest(account,vault.publicKey());
                    Payment p=new Payment(Payment.ROBINHOOD,account,token?contract:Payment.NATIVE,to,amount.toString(),at.nonce.toString(),at.timestamp.add(BigInteger.valueOf(900)).toString());
                    return new Plan(chain.planPayment(payer,p,vault.publicKey()),p);
                },plan->reviewPlan(plan.quote,plan.payment,symbol,decimals));
            });
            a.btn(token?"Send ETH instead":"Send selected token instead",false,()->compose(!token));
            a.nav("Wallet");
        });
    }
    static BigInteger amount(String text,int decimals){
        Payment.check(text.length()<=160&&text.matches("(0|[1-9][0-9]*)(\\.[0-9]+)?"),"Enter a positive amount in ordinary decimal notation.");
        BigDecimal n=new BigDecimal(text);
        Payment.check(n.scale()<=decimals&&n.signum()>0,"Check the amount and the asset’s decimal places.");
        BigInteger value=n.movePointRight(decimals).toBigIntegerExact();Payment.uint256(value.toString());return value;
    }
    private static final class Plan {
        final RobinhoodChain.Quote quote;final Payment payment;
        Plan(RobinhoodChain.Quote quote,Payment payment){this.quote=quote;this.payment=payment;}
    }
    void requireClear()throws Exception {
        Payment.check(!history.outstanding(vault.publicKey()),"Track your previous transaction in Activity before starting another.");
    }
    void prepareDappPayment(DappTicket ticket,DappTransfer t){
        a.job(WalletNetwork.label("Checking requested payment on Robinhood…"),()->{
            Payment.check(ticket.valid(),"The dapp request expired.");requireClear();
            String account=t.from,key=vault.publicKey(),payer=vault.feeAddress();
            Payment.check(account.equals(dappAccount()),"Connected account changed.");
            RobinhoodChain.Attestation state=chain.attest(account,key);
            boolean nativeAsset=Payment.NATIVE.equals(t.token);
            RobinhoodChain.Snapshot token=nativeAsset?null:chain.snapshot(account,payer,t.token);
            Payment.check(nativeAsset||token.tokenDecimals>=0,"Could not read token decimals.");
            Payment p=new Payment(Payment.ROBINHOOD,account,t.token,t.recipient,t.amount,state.nonce.toString(),state.timestamp.add(BigInteger.valueOf(900)).toString());
            return new RequestedPlan(chain.planPayment(payer,p,key),p,nativeAsset?"ETH":tokenSymbol(t.token,token.tokenSymbol),nativeAsset?18:token.tokenDecimals);
        },plan->{
            Payment.check(ticket.valid(),"The dapp request expired.");
            reviewPlan(plan.quote,plan.payment,plan.symbol,plan.decimals,null,ticket);
        },e->{a.finishRequest(ticket,null,-32000,err(e));a.fail(e);});
    }
    private static final class RequestedPlan {
        final RobinhoodChain.Quote quote;final Payment payment;final String symbol;final int decimals;
        RequestedPlan(RobinhoodChain.Quote q,Payment p,String s,int d){quote=q;payment=p;symbol=s;decimals=d;}
    }
    private void reviewPlan(RobinhoodChain.Quote q,Payment p,String symbol,int decimals){
        reviewPlan(q,p,symbol,decimals,null);
    }
    private void reviewPlan(RobinhoodChain.Quote q,Payment p,String symbol,int decimals,String replaceHash){
        reviewPlan(q,p,symbol,decimals,replaceHash,null);
    }
    private void reviewPlan(RobinhoodChain.Quote q,Payment p,String symbol,int decimals,String replaceHash,DappTicket ticket){
        boolean deploy=p==null;String reviewedAccount=own();
        a.layout("network-review",deploy?"Review activation":"Review payment");
        if(ticket!=null){
            ui.line(a.page,ticket.browser?"Website":"Dapp-reported site",ticket.origin);
            ui.hint(SiteSafety.describe(a,ticket.origin));
        }
        if(deploy){
            ui.note("Create a wallet",WalletNetwork.label("Robinhood charges a one-time fee in ETH to create this address. After confirmation, you can choose whether to use it for payments and swaps."));
            if(!reviewedAccount.isEmpty())ui.line(a.page,"Current account",reviewedAccount);
            ui.line(a.page,"New account",q.account);
        }else{
            ui.amountCard("YOU SEND",units(new BigInteger(p.amount),decimals)+" "+symbol,p.account,WalletNetwork.label("Robinhood smart account"));
            ui.line(a.page,"Recipient",p.recipient);
            ui.line(a.page,"Asset",Payment.NATIVE.equals(p.token)?"Native ETH":p.token);
            ui.line(a.page,"Expires",time(Long.parseLong(p.expiry)*1000));
        }
        ui.line(a.page,"Network",WalletNetwork.label("Robinhood · 4663"));
        ui.line(a.page,"Fee payer",q.from);
        if(q.estimatedFee!=null)ui.line(a.page,"Estimated fee",eth(q.estimatedFee));
        ui.line(a.page,"Maximum fee",eth(q.maxFee));
        ui.line(a.page,"Gas ceiling",q.gasLimit.toString());
        ui.line(a.page,"Gas price",units(q.gasPrice,9)+" gwei");
        if(!deploy)ui.note("Post-quantum payment signature",WalletNetwork.label("Your key authorizes this recipient, asset and amount. Robinhood simulates the signed payment before submission. Your fee address pays the gas used."));
        if(q.payerBalance.compareTo(q.maxFee)<0){
            ui.hint("Add at least "+eth(q.maxFee.subtract(q.payerBalance))+" to the network fee address to cover this maximum.");
            address("Network fee address · ETH only",q.from);
            if(ticket==null)a.btn("Refresh quote",false,()->{if(deploy)deploy();else compose(!Payment.NATIVE.equals(p.token));});
        }else if(ticket!=null){
            a.btn("Approve and send",true,()->{
                if(!ticket.valid()){a.finishRequest(ticket,null,4100,"The connection expired.");return;}
                a.auth("Sign payment",WalletActivity.SIGN_PAYMENT_PROMPT,()->a.job(WalletNetwork.label("Signing and submitting to Robinhood…"),
                    ()->submit(q,p,symbol,decimals,null,ticket),
                    item->{
                        String state=item.getString("state"),hash=item.getString("hash");
                        if("pending".equals(state)||"confirmed".equals(state))a.finishRequest(ticket,hash,0,"");
                        else a.finishRequest(ticket,null,-32000,"Submission is "+state+". Check Activity before retrying: "+hash);
                    },e->{a.finishRequest(ticket,null,-32000,err(e));a.fail(e);}),
                    ()->a.finishRequest(ticket,null,4001,"Payment canceled."));
            });
        }else a.btn(deploy?"Approve account creation":"Approve and send",true,()->a.auth(deploy?"Create smart account":"Sign payment",
            deploy?"Use your network fee key to create this account.":WalletActivity.SIGN_PAYMENT_PROMPT,()->
            a.job(WalletNetwork.label("Signing and submitting to Robinhood…"),()->submit(q,p,symbol,decimals,replaceHash,null,reviewedAccount),this::openRecord),null));
        a.btn("Cancel",false,()->{if(ticket!=null)a.finishRequest(ticket,null,4001,"Payment canceled.");else home();});
    }

    private JSONObject submit(RobinhoodChain.Quote q,Payment p,String symbol,int decimals,String replaceHash,DappTicket ticket)throws Exception {
        return submit(q,p,symbol,decimals,replaceHash,ticket,own());
    }
    private JSONObject submit(RobinhoodChain.Quote q,Payment p,String symbol,int decimals,String replaceHash,DappTicket ticket,String reviewedAccount)throws Exception {
        if(ticket!=null)Payment.check(ticket.valid(),"The dapp request expired.");
        if(replaceHash==null)requireClear();
        String key=vault.publicKey(),payer=vault.feeAddress();
        boolean creation=p==null;
        Payment.check(vault.readyToSign()&&key.equals(q.publicKey)&&payer.equals(q.from),"Wallet changed. Review again.");
        Payment.check(creation?own().equals(reviewedAccount):p.account.equals(own()),"The paired account changed.");
        String sig="",data=q.data;
        if(!creation){
            p.requireLive(System.currentTimeMillis()/1000);
            byte[] secret=vault.load();
            try{sig=Payment.hex(Payment.sign(secret,p.digest()));}finally{Arrays.fill(secret,(byte)0);}
            data=RobinhoodChain.encodedPayment(p,sig);
        }
        String raw=vault.signOuter(payer,q.nonce,q.gasPrice,q.gasLimit,q.to,ChainCodec.bytes(data));
        String hash=ChainCodec.hash(raw);
        JSONObject item=new JSONObject().put("key",key).put("hash",hash).put("raw",raw).put("created",System.currentTimeMillis())
            .put("account",q.account).put("payer",payer).put("deployment",creation).put("state","prepared")
            .put("nonce",q.nonce.toString()).put("gasLimit",q.gasLimit.toString()).put("gasPrice",q.gasPrice.toString())
            .put("reviewBlock",q.block.toString()).put("reviewTime",q.timestamp.toString()).put("maxFee",q.maxFee.toString());
        if(creation)item.put("accountVersion",q.data.equals(ChainCodec.deployment(key,5))?5:q.data.equals(ChainCodec.deployment(key,4))?4:q.data.equals(ChainCodec.deployment(key,2))?2:1);
        if(!creation)item.put("payment",Payload.paymentJson(p)).put("signature",sig).put("asset",symbol).put("decimals",decimals);
        if(ticket!=null)Payment.check(ticket.valid(),"The dapp request expired.");
        history.add(item,replaceHash);
        return publish(item,creation?q:null,ticket);
    }
    JSONObject submitTrade(DappTicket ticket,TradeScreen.Plan plan)throws Exception{
        requireClear();WalletAction op=plan.action;RobinhoodChain.Quote q=plan.gas;
        String key=vault.publicKey(),payer=vault.feeAddress();
        Payment.check((ticket==null||ticket.valid())&&a.dappAvailable()&&op.account.equals(dappAccount())
            &&q.publicKey.equals(key)&&q.from.equals(payer),"Account or session changed. Review again.");
        Payment.check(new BigInteger(op.expiry).compareTo(BigInteger.valueOf(System.currentTimeMillis()/1000))>0,"This request expired.");
        byte[] sk=vault.load();String sig;
        try{sig=Payment.hex(Payment.sign(sk,op.digest()));}finally{Arrays.fill(sk,(byte)0);}
        String raw=vault.signOuter(payer,q.nonce,q.gasPrice,q.gasLimit,q.to,ChainCodec.bytes(op.encode(sig)));
        JSONObject item=plan.journal().put("key",key).put("hash",ChainCodec.hash(raw)).put("raw",raw).put("created",System.currentTimeMillis())
            .put("account",op.account).put("payer",payer).put("deployment",false).put("state","prepared").put("signature",sig)
            .put("nonce",q.nonce.toString()).put("gasLimit",q.gasLimit.toString()).put("gasPrice",q.gasPrice.toString())
            .put("reviewBlock",q.block.toString()).put("reviewTime",q.timestamp.toString()).put("maxFee",q.maxFee.toString());
        if(ticket!=null)item.put("origin",ticket.origin);
        Payment.check(a.dappAvailable()&&op.account.equals(dappAccount())&&(ticket==null||ticket.valid()),"Wallet or dapp disconnected.");
        history.add(item,null);return publish(item,null,ticket);
    }
    private JSONObject publish(JSONObject item,RobinhoodChain.Quote existing)throws Exception {
        return publish(item,existing,null);
    }
    private JSONObject publish(JSONObject item,RobinhoodChain.Quote existing,DappTicket ticket)throws Exception {
        String hash=item.getString("hash"),raw=item.getString("raw");
        Payment.check(hash.equals(ChainCodec.hash(raw)),"Saved signed transaction does not match its hash.");
        boolean transmitting=false;
        try{
            boolean deploy=item.getBoolean("deployment");
            String payer=item.getString("payer"),key=item.getString("key");
            RobinhoodChain.Quote exact;
            if(deploy)exact=existing==null?chain.quoteDeployment(payer,key,item.optInt("accountVersion",1)):existing;
            else if(item.has("action"))exact=chain.quoteAction(payer,WalletAction.fromJson(item.getJSONObject("action")),key,item.getString("signature"));
            else exact=chain.quotePayment(payer,Payload.payment(item.getString("payment")),key,item.getString("signature"));
            BigInteger gasLimit=new BigInteger(item.getString("gasLimit")),price=new BigInteger(item.getString("gasPrice"));
            Payment.check(exact.nonce.toString().equals(item.getString("nonce"))&&exact.account.equals(item.getString("account")),"The fee-account nonce changed. Check the original transaction.");
            Payment.check(exact.estimatedGas.compareTo(gasLimit)<=0&&exact.estimatedFee.compareTo(exact.estimatedGas.multiply(price))<=0,
                "The live cost exceeds your approved gas ceiling.");
            Payment.check(exact.payerBalance.compareTo(new BigInteger(item.getString("maxFee")))>=0,"Fee address balance is below the approved maximum.");
            chain.recheck(exact,gasLimit,price);
            if(ticket!=null)Payment.check(ticket.valid(),"Dapp disconnected. Review this transfer in Activity.");
            if(item.has("action"))Payment.check(a.dappAvailable()&&item.getString("account").equals(dappAccount()),"Trading account changed or wallet locked.");
            if(!history.claimBroadcast(hash))return history.read(hash);
            transmitting=true;
            chain.broadcast(raw);
            return history.finishBroadcast(hash,"pending",WalletNetwork.label("Submitted to Robinhood. Waiting for a receipt."));
        }catch(Exception e){
            String state=transmitting?"uncertain":"prepared";
            String note=(transmitting?"Submission could not be confirmed. ":"Submission paused. ")+err(e);
            return transmitting?history.finishBroadcast(hash,state,note):history.observed(item,item.getString("state"),note,null,null,null,false);
        }
    }
    private static String capitalize(String state){
        switch(state){
            case "confirmed":return "Confirmed";case "pending":return "Pending";case "reverted":return "Reverted";
            case "superseded":return "Replaced";case "discarded":return "Discarded";case "expired":return "Expired";case "prepared":return "Prepared";default:return "Checking";
        }
    }
    private static String title(JSONObject item)throws Exception {
        if(item.getBoolean("deployment"))return "Create smart account";
        if(item.has("action")){
            WalletAction op=WalletAction.fromJson(item.getJSONObject("action"));
            return op.isApproval()?("0".equals(op.amount)?"Revoke ":"Set limit for ")+item.getString("asset"):
                "Swap "+item.getString("asset")+" → "+item.getString("outputAsset");
        }
        Payment p=Payload.payment(item.getString("payment"));
        return "Send "+units(new BigInteger(p.amount),item.getInt("decimals"))+" "+item.getString("asset");
    }
    void activity(){
        a.layout("activity","Activity");
        try{
            a.btn("Track a transaction hash",false,this::trackOther);
            if(!shown().isEmpty())a.btn("View address in explorer",false,()->a.startActivity(new Intent(Intent.ACTION_VIEW,
                Uri.parse(WalletNetwork.choose("https://robinhoodchain.blockscout.com/address/","https://etherscan.io/address/")+Payment.address(shown())))));
            java.util.Set<String> watched=prefs.getStringSet(publicHistoryKey(),java.util.Collections.emptySet());
            if(!watched.isEmpty()){
                ui.heading("Tracked hashes");
                for(String tracked:watched)ui.row("◎",shortAddr(tracked),WalletNetwork.label("Check on Robinhood"),a.guarded(()->lookup(tracked,false)));
            }
            ui.heading("Sent from this device");
            List<JSONObject> list=history.list(vault.publicKey());
            if(list.isEmpty())ui.hint("Payments and account creations submitted from this phone will appear here.");
            for(JSONObject item:list){
                String status=item.getString("state");
                ui.activityRow(title(item),DateFormat.getDateTimeInstance(DateFormat.MEDIUM,DateFormat.SHORT).format(new Date(item.getLong("created"))),
                    capitalize(status),a.guarded(()->openRecord(history.read(item.getString("hash")))));
            }
            int visit=a.viewToken;
            for(JSONObject item:list)if(!WalletHistory.terminal(item.getString("state"))){
                timer.postDelayed(()->{if(a.visible(visit))silentTrack(item,visit,false);},1800);break;
            }
        }catch(Exception error){a.fail(error);}
        a.nav("Activity");
    }
    private String publicHistoryKey(){
        return "publicTx."+vault.publicKey()+"."+watch();
    }
    private void trackOther(){
        EditText edit=new EditText(a);edit.setSingleLine(true);edit.setHint("0x transaction hash");
        a.showSecure(new AlertDialog.Builder(a).setTitle(WalletNetwork.label("Track a Robinhood transaction")).setView(edit)
            .setNegativeButton("Cancel",null).setPositiveButton("Track",(dialog,which)->{
                try{String hash=edit.getText().toString().trim();Payment.unhex(hash,32);lookup(hash.toLowerCase(Locale.ROOT),true);}
                catch(Exception error){a.fail(error);}
            }));
    }
    private void lookup(String hash,boolean remember){
        a.job("Looking up transaction…",()->chain.lookup(hash),r->{
            String pref=publicHistoryKey();
            if(remember){
                java.util.Set<String> saved=new java.util.HashSet<>(prefs.getStringSet(pref,java.util.Collections.emptySet()));
                Payment.check(saved.contains(hash)||saved.size()<64,"Remove a tracked hash before adding another.");
                saved.add(hash);prefs.edit().putStringSet(pref,saved).apply();
            }
            renderPublic(hash,r);
        });
    }
    private void renderPublic(String hash,RobinhoodChain.PublicReceipt r){
        a.layout("transaction","Tracked transaction");
        ui.heading("unseen".equals(r.state)?WalletNetwork.label("Not seen on Robinhood"):capitalize(r.state));
        if(r.from!=null)ui.line(a.page,"Sender",r.from);
        if(r.from!=null)ui.line(a.page,"Target",r.to==null?"Contract creation":r.to);
        if(r.value!=null)ui.line(a.page,"Native value",eth(r.value));
        if(r.block!=null){ui.line(a.page,"Block",r.block.toString());ui.line(a.page,"Confirmations",r.confirmations.toString());}
        if(r.fee!=null)ui.line(a.page,"Network fee",eth(r.fee));
        ui.line(a.page,"Hash",hash);
        a.btn("Refresh receipt",false,()->lookup(hash,false));
        a.btn("View in explorer",false,()->openExplorer(hash));
        a.btn("Remove from tracked hashes",false,()->{
            String k=publicHistoryKey();
            java.util.Set<String> saved=new java.util.HashSet<>(prefs.getStringSet(k,java.util.Collections.emptySet()));
            saved.remove(hash);prefs.edit().putStringSet(k,saved).apply();activity();
        });
        a.nav("Activity");
        if("pending".equals(r.state)||"unseen".equals(r.state)){
            int visit=a.viewToken;
            timer.postDelayed(()->{
                if(!a.visible(visit))return;
                reads.execute(()->{try{RobinhoodChain.PublicReceipt next=chain.lookup(hash);
                    a.runOnUiThread(()->{if(a.visible(visit)){int scroll=ui.scrollY();renderPublic(hash,next);ui.restoreScroll(scroll);}});
                }catch(Exception ex){a.runOnUiThread(()->{if(a.visible(visit))a.fail(ex);});}});
            },12000);
        }
    }
    private void openExplorer(String hash){
        Payment.unhex(hash,32);
        a.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(WalletNetwork.choose("https://robinhoodchain.blockscout.com/tx/","https://etherscan.io/tx/")+hash)));
    }
    void openRecord(JSONObject item)throws Exception {
        a.layout("transaction",title(item));
        String state=item.getString("state"),hash=item.getString("hash");
        String receiptHash=item.optString("receiptHash",hash);
        boolean deployment=item.getBoolean("deployment");
        ui.heading(capitalize(state));
        if(!item.optString("note").isEmpty())ui.hint(item.getString("note"));
        if(item.has("action")){
            WalletAction op=WalletAction.fromJson(item.getJSONObject("action"));String asset=item.getString("asset");int decimals=item.getInt("decimals");
            if(item.has("origin"))ui.line(a.page,"Requested by",item.getString("origin"));
            ui.line(a.page,op.isApproval()?"Spender":"Router",op.spender);ui.line(a.page,"Input token",op.tokenIn);
            ui.line(a.page,op.isApproval()?"Authorized limit":"Exact input",units(new BigInteger(op.amount),decimals)+" "+asset);
            if(!op.isApproval()){
                ui.line(a.page,"Output token",op.tokenOut);
                ui.line(a.page,"Minimum output",units(new BigInteger(op.minOut),item.getInt("outputDecimals"))+" "+item.getString("outputAsset"));
                if(item.has("actualOut"))ui.line(a.page,"Received",units(new BigInteger(item.getString("actualOut")),item.getInt("outputDecimals"))+" "+item.getString("outputAsset"));
            }
        }else if(!deployment){
            Payment p=Payload.payment(item.getString("payment"));
            ui.line(a.page,"Recipient",p.recipient);
            if(!p.token.equals(Payment.NATIVE))ui.line(a.page,"Token",p.token);
        }
        ui.line(a.page,"Account",item.getString("account"));
        ui.line(a.page,"Fee payer",item.getString("payer"));
        ui.line(a.page,"Maximum fee",eth(new BigInteger(item.getString("maxFee"))));
        if(item.has("fee"))ui.line(a.page,receiptHash.equals(hash)?"Fee paid":"Relayer fee",eth(new BigInteger(item.getString("fee"))));
        if(item.has("block"))ui.line(a.page,"Block",item.getString("block"));
        ui.line(a.page,"Transaction",receiptHash);
        if(!receiptHash.equals(hash))ui.line(a.page,"Original hash",hash);
        if(!"discarded".equals(state)&&!"superseded".equals(state))a.btn("Check receipt",false,()->a.job(WalletNetwork.label("Checking Robinhood receipt…"),()->track(hash),this::openRecord));
        if(!"discarded".equals(state)&&!"superseded".equals(state))a.btn("View in explorer",false,()->openExplorer(receiptHash));
        if(deployment&&"confirmed".equals(state)){
            String target=item.getString("account");
            if(trades.hasDraft()&&item.optInt("accountVersion",1)>=2){
                a.btn(own().equals(target)?"Continue swap":"Review wallet for swap",true,()->useSwapAccount(target,item.getString("key"),2,trades::refreshSwap));
            }else if(!own().equals(target))a.btn("Review wallet",true,()->link(target));
        }
        if(!deployment&&!item.has("action")&&"prepared".equals(state)&&!item.optBoolean("everSubmitted"))
            a.btn("Review a fresh fee",false,()->a.job("Checking the original payment…",()->{
                JSONObject current=track(hash);
                Payment.check(current.optBoolean("unseenVerified")&&"prepared".equals(current.optString("state"))&&!current.optBoolean("everSubmitted"),
                    "This payment already changed. Refresh its receipt.");
                Payment p=Payload.payment(current.getString("payment"));
                RobinhoodChain.Quote next=chain.planPayment(current.getString("payer"),p,current.getString("key"));
                Payment.check(next.nonce.toString().equals(current.getString("nonce")),"Fee-account nonce changed. Check Activity.");
                return new Plan(next,p);
            },plan->reviewPlan(plan.quote,plan.payment,item.getString("asset"),item.getInt("decimals"),hash)));
        if(deployment&&"prepared".equals(state)&&!item.optBoolean("everSubmitted"))
            a.btn("Discard unsubmitted creation",false,()->a.showSecure(new AlertDialog.Builder(a)
                .setTitle("Discard account creation?").setMessage("This phone has never broadcast the signed creation. You can review a fresh fee afterward.")
                .setNegativeButton("Keep",null).setPositiveButton("Discard",(dialog,which)->{try{openRecord(history.discardCreation(hash));}catch(Exception ex){a.fail(ex);}})));
        if(item.has("raw")&&("uncertain".equals(state)||"prepared".equals(state)||"submitting".equals(state)))
            a.btn("Retry same signed transaction",false,()->a.auth("Retry this transaction",()->a.job("Checking the original hash…",()->{
                JSONObject checked=track(hash);
                if(!checked.has("raw")||!checked.optBoolean("unseenVerified",false)||"pending".equals(checked.getString("state")))return checked;
                return publish(history.read(hash),null);
            },this::openRecord),null));
        a.nav("Activity");
        if(!WalletHistory.terminal(state)){
            int visit=a.viewToken;
            timer.postDelayed(()->{if(a.visible(visit))silentTrack(item,visit,true);},4000);
        }
    }
    private void silentTrack(JSONObject item,int visit,boolean detail){
        reads.execute(()->{
            try{
                JSONObject checked=track(item.getString("hash"));
                a.runOnUiThread(()->{
                    if(!a.visible(visit))return;
                    try{if(detail)openRecord(checked);else activity();}catch(Exception ex){a.fail(ex);}
                });
            }catch(Exception error){
                a.runOnUiThread(()->{
                    if(!a.visible(visit))return;
                    a.message("Receipt check unavailable. "+err(error));
                    timer.postDelayed(()->{if(a.visible(visit))silentTrack(item,visit,detail);},15000);
                });
            }
        });
    }
    private JSONObject track(String hash)throws Exception {
        JSONObject item=history.read(hash);
        String account=item.getString("account"),payer=item.getString("payer"),key=item.getString("key");
        boolean deploy=item.getBoolean("deployment");
        WalletAction action=item.has("action")?WalletAction.fromJson(item.getJSONObject("action")):null;
        Payment payment=deploy||action!=null?null:Payload.payment(item.getString("payment"));
        String target=item.optString("receiptHash",hash);
        RobinhoodChain.Receipt receipt=deploy?chain.receipt(target,account,payer,null,true):
            action!=null?chain.actionReceipt(target,account,target.equals(hash)?payer:null,action):
            chain.receipt(target,account,target.equals(hash)?payer:null,payment);
        if(!deploy&&("unseen".equals(receipt.state)||"reverted".equals(receipt.state))){
            BigInteger since=new BigInteger(item.getString("reviewBlock"));
            String other=action==null?chain.paymentHash(payment,since):chain.actionHash(action,since);
            if(!other.isEmpty()){target=other;receipt=action==null?chain.receipt(other,account,null,payment):chain.actionReceipt(other,account,null,action);}
        }
        if("confirmed".equals(receipt.state)){
            if(deploy)Payment.check(chain.attest(account,key).version==item.optInt("accountVersion",1),"Created account version differs from review.");
            JSONObject confirmed=history.observed(item,"confirmed",(deploy?"Account code and signing key verified. ":action!=null?"Authorized action event verified. ":"Payment event verified. ")
                +WalletNetwork.label("Included on Robinhood with ")+receipt.confirmations+" confirmation(s).",target,receipt.block.toString(),receipt.fee.toString(),false,
                action!=null&&!action.isApproval()?receipt.amountOut.toString():null);
            if(deploy&&"confirmed".equals(confirmed.optString("state")))remember(key,account);
            return confirmed;
        }
        if("reverted".equals(receipt.state))
            return history.observed(item,"reverted",WalletNetwork.label("Robinhood included the transaction and execution reverted."),target,receipt.block.toString(),receipt.fee.toString(),false);
        if("pending".equals(receipt.state))
            return history.observed(item,"pending",WalletNetwork.label("Robinhood has the transaction. Waiting for inclusion."),null,null,null,false);
        // An unavailable/delayed safe head leaves the record eligible for later tracking.
        String expiry=deploy?null:action!=null?action.expiry:payment.expiry;
        if(deploy || receipt.headTime.compareTo(new BigInteger(expiry))>0){
            RobinhoodChain.RecoveryState safe=chain.recoveryState(payer,deploy?null:account);
            if(safe!=null){
                if(deploy&&safe.feeNonce.compareTo(new BigInteger(item.getString("nonce")))>0){
                    // The original could have been mined between the first lookup and safe-head read.
                    if(!"unseen".equals(chain.receipt(hash,account,payer,null,true).state))return history.read(hash);
                    return history.observed(item,"superseded",WalletNetwork.label("Robinhood's safe block has already consumed this fee nonce. The original hash is unavailable. Use Find my existing account to check the predicted address."),null,null,null,false);
                }
                if(!deploy&&safe.timestamp.compareTo(new BigInteger(expiry))>0){
                    int compare=safe.walletNonce.compareTo(new BigInteger(action==null?payment.nonce:action.nonce));
                    if(compare>=0){
                        // Search again after obtaining safe evidence so the scan includes the safe block.
                        BigInteger since=new BigInteger(item.getString("reviewBlock"));
                        String observed=action==null?chain.paymentHash(payment,since):chain.actionHash(action,since);
                        RobinhoodChain.Receipt current=action==null?chain.receipt(hash,account,payer,payment):chain.actionReceipt(hash,account,payer,action);
                        if(!observed.isEmpty()||!"unseen".equals(current.state))return history.read(hash);
                        return history.observed(item,"expired",compare==0?WalletNetwork.label("The signed payment expired at Robinhood's safe block without executing."):"The payment expired and another instruction used its account nonce. No matching payment event was found.",null,null,null,false);
                    }
                }
            }
        }
        String previous=item.getString("state");
        String next="pending".equals(previous)||"submitting".equals(previous)||"confirmed".equals(previous)||"reverted".equals(previous)?"uncertain":previous;
        String note=item.optString("note","");if(note.isEmpty()||!next.equals(previous))note="The RPC has no receipt for this hash yet.";
        return history.observed(item,next,note,null,null,null,true);
    }
}
