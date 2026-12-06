package fyi.gh0st.wallet;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.InputType;
import android.view.View;
import android.widget.*;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.Callable;

/** Robinhood wallet activity. Device authentication gates signing and encrypted recovery. */
public class WalletActivity extends Activity {
    private static final int AUTH=11,IMPORT_PAYMENT=12,EXPORT_JSON=13,IMPORT_BACKUP=14, SCAN_CODE=15,IMPORT_PROOF=16;
    private static final long DOCUMENT_RETURN_MS=120_000;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    Vault vault;
    private OnlineWallet online;
    private DappBrowser browser;
    private WalletConnectHub connections;
    private DappTicket request;
    private String nextPair;
    int viewToken;
    WalletUi ui;
    LinearLayout page;
    private Payment lastRequest;
    String screen;
    private boolean busy; private Runnable afterAuth,onCancel; private String exportData;
    private DeviceAuth deviceAuth;
    private volatile boolean locked, stopped;
    private int screenGeneration, documentRequest;
    private long documentStoppedAt;
    private boolean stoppedForAuth;
    private EditText recoveryInput;
    private EditText backupPassphraseInput;
    private Bundle resumeView;
    private AlertDialog activeDialog;
    interface Work<T>{T run()throws Exception;}
    interface Done<T>{void run(T value)throws Exception;}
    interface Click{void run()throws Exception;}
    @Override public void onCreate(Bundle state){super.onCreate(state);
        WalletPrivacy.protectWindow(getWindow());
        if(android.os.Build.VERSION.SDK_INT>=33)setRecentsScreenshotEnabled(false);
        vault=Vault.open(this); ui=new WalletUi(this); deviceAuth=new DeviceAuth(this,AUTH); online=new OnlineWallet(this);
        browser=new DappBrowser(this,(origin,tx,reply)->beginRequest(origin,true,tx,new DappTicket.Reply(){
            public boolean valid(){return reply.valid();}
            public void success(String hash){reply.success(hash);}
            public void error(int code,String reason){reply.error(code,reason);}
        }));
        connections=new WalletConnectHub(this,new WalletConnectHub.Host(){
            public String account(){return dappAccount();}
            public boolean canReview(){return readyForRequest();}
            public void request(String origin,String method,JSONArray params,WalletConnectHub.Reply reply){
                if(!"eth_sendTransaction".equals(method)){reply.error(4200,"This account supports payment requests only.");return;}
                if(params==null||params.length()!=1||params.optJSONObject(0)==null){reply.error(-32602,"Expected one payment.");return;}
                beginRequest(origin,false,params.optJSONObject(0),new DappTicket.Reply(){
                    public boolean valid(){return reply.valid();}
                    public void success(String hash){reply.success(hash);}
                    public void error(int code,String reason){reply.error(code,reason);}
                });
            }
        });
        rememberLink(getIntent());
        if(vault.publicKey().isEmpty())restoreView(state);else{
            Bundle target=null;
            if(state!=null){
                target=new Bundle();
                target.putString("walletScreen",state.getString("walletScreen"));
                target.putString("unsignedPayment",state.getString("unsignedPayment"));
                target.putBoolean("interrupted",state.getBoolean("interrupted"));
            }
            showLock(target);
        }
    }
    private void restoreView(Bundle state){
        if(state==null){home();return;}
        String previous=state.getString("walletScreen","");
        String reviewJson=state.getString("unsignedPayment");
        try{
            if(reviewJson!=null){review(Payload.payment(reviewJson));}
            else if("recovery".equals(previous))recovery();
            else if("keys".equals(previous))keys();
            else if("requests".equals(previous))requests();
            else if("compose".equals(previous))compose();
            else if("activity".equals(previous))online.activity();
            else if("setup".equals(previous))online.setup();
            else home();
            if(state.getBoolean("interrupted"))message("The previous action was interrupted. Review and confirm again.");
        }catch(Exception e){requests();fail(e);}
    }
    private Bundle captureView(){
        Bundle state=new Bundle();
        state.putString("walletScreen",screen);
        boolean signed="signed".equals(screen);
        state.putBoolean("interrupted",busy || signed || documentRequest!=0 || exportData!=null);
        if(lastRequest!=null && ("review".equals(screen)||signed)){
            try{state.putString("unsignedPayment",Payload.paymentJson(lastRequest));}
            catch(Exception ignored){state.putString("walletScreen","requests");}
        }
        return state;
    }
    @Override protected void onSaveInstanceState(Bundle state){
        super.onSaveInstanceState(state);
        Bundle visible=locked?resumeView:captureView();
        if(visible!=null){
            state.putString("walletScreen",visible.getString("walletScreen"));
            state.putString("unsignedPayment",visible.getString("unsignedPayment"));
            state.putBoolean("interrupted",visible.getBoolean("interrupted"));
        }
    }
    private void showLock(Bundle destination){
        if(request!=null){request.error(4001,"Wallet locked.");request=null;}
        locked=true; browser.close();connections.pause();resumeView=destination; screenGeneration++;
        if(activeDialog!=null)activeDialog.dismiss();
        lastRequest=null; exportData=null; proofFile=null; busy=false;
        layout("locked","Wallet locked");
        ui.hint("Unlock to view your wallet and review payments.");
        btn("Unlock wallet",true,()->auth("Unlock wallet",()->{
            if(vault.readyToSign()){openUnlocked();return;}
            job("Opening your wallet…",()->{vault.checkDeviceKey();return true;},ok->openUnlocked());
        },null));
    }
    private void openUnlocked(){
        Bundle target=resumeView;resumeView=null;locked=false;restoreView(target);connections.resume();deliverLink();
    }
    @Override protected void onStart(){super.onStart();stopped=false;if(connections!=null&&!locked)connections.resume();}
    @Override protected void onPostResume(){super.onPostResume();deliverLink();}
    @Override protected void onNewIntent(Intent i){super.onNewIntent(i);rememberLink(i);deliverLink();}
    private void rememberLink(Intent i){
        if(i==null||!Intent.ACTION_VIEW.equals(i.getAction())||!"wc".equalsIgnoreCase(i.getScheme()))return;
        String link=i.getDataString();
        if(link!=null&&link.length()<=4096)nextPair=link;
        i.setData(null);
    }
    private void deliverLink(){
        if(nextPair==null||locked||stopped||busy||request!=null||activeDialog!=null)return;
        if(!("home".equals(screen)||"explore".equals(screen)||"walletconnect".equals(screen)||"keys".equals(screen)))return;
        String link=nextPair;nextPair=null;
        if(WalletNetwork.ethereum){openPairLink(link);return;}
        showSecure(new AlertDialog.Builder(this).setTitle("Connect dapp on which network?")
            .setItems(new String[]{"Robinhood Chain","Ethereum mainnet"},(dialog,choice)->{
                if(choice==0){openPairLink(link);return;}
                Intent target=new Intent(this,EthereumWalletActivity.class);
                target.setAction(Intent.ACTION_VIEW).setData(android.net.Uri.parse(link));
                target.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(target);
            }).setNegativeButton("Cancel",null));
    }
    private void openPairLink(String link){
        try{scanned(ScanPayload.parse(link));}catch(Exception e){explore();fail(e);}
    }
    void accountChanged(){browser.close();connections.resume();}
    String dappAccount(){return online.dappAccount();}
    boolean dappAvailable(){return !locked&&!stopped&&!isDestroyed()&&!isFinishing();}
    void attestDappAccount(String account)throws Exception{online.attestDappAccount(account);}
    private boolean readyForRequest(){return dappAvailable()&&!busy&&request==null&&activeDialog==null&&documentRequest==0;}
    void beginPermit(String origin,String account,JSONObject typed,DappTicket.Reply reply){
        if(!readyForRequest()||!account.equals(dappAccount())||DomainRisk.reject(SiteSafety.check(this,origin))||!reply.valid()){
            reply.error(4100,"Reconnect the website to this account.");return;
        }
        WebsitePermit p;
        try{p=new WebsitePermit(account,typed);}catch(Exception bad){reply.error(-32602,bad.getMessage());return;}
        request=new DappTicket(origin,true,reply);browser.suspend();online.trades.permit(request,p);
    }
    private void beginRequest(String origin,boolean isBrowser,JSONObject tx,DappTicket.Reply reply){
        if(!readyForRequest()){reply.error(-32002,"Finish the current wallet review first.");return;}
        String account=dappAccount();
        if(account.isEmpty()){reply.error(4100,WalletNetwork.label("A verified Robinhood smart account is required."));return;}
        DomainRisk.Rating site=SiteSafety.check(this,origin);
        if(DomainRisk.reject(site)){String why=DomainRisk.explain(site);reply.error(4100,why);message(why);return;}
        DappAction action;DappTransfer payment;String fees;
        try{DappEnvelope envelope=new DappEnvelope(tx,account);fees=envelope.feeSettings;action=DappAction.decode(envelope);payment=action==null?DappTransfer.decode(envelope):null;}catch(Exception e){reply.error(-32602,e.getMessage());return;}
        DappTicket ticket=new DappTicket(origin,isBrowser,reply);
        if(!ticket.valid()){ticket.error(4100,"The dapp connection changed.");return;}
        request=ticket;
        if(isBrowser)browser.suspend();
        Runnable review=()->{
            if(!ticket.valid()||!account.equals(dappAccount())){finishRequest(ticket,null,4100,"Reconnect the site to this account.");return;}
            if(action!=null)online.trades.prepare(ticket,action);else online.prepareDappPayment(ticket,payment);
        };
        if(fees.isEmpty()){review.run();return;}
        layout("site-fee-review","Review network fees");
        ui.line(page,"Website",origin);
        ui.line(page,"Website fee settings",fees);
        ui.hint("Your fee account pays for the post-quantum signature check too. Continuing replaces the website’s fee settings. You’ll see GH0ST’s maximum ETH fee before sending.");
        btn("Review with GH0ST fees",true,review::run);
        btn("Cancel",false,()->finishRequest(ticket,null,4001,"Canceled fee review."));
    }
    void finishRequest(DappTicket ticket,String hash,int code,String reason){
        if(request!=ticket)return;
        request=null;
        if(hash==null)ticket.error(code,reason);else ticket.success(hash);
        if(!dappAvailable())return;
        if(ticket.browser)browser.resume();else connections.show();
        deliverLink();
    }
    private void explore(){
        layout("explore","Explore");
        ui.browserEntry(url->guarded(()->browser.open(url)).run());
        ui.heading("Wallet tools");
        if(!WalletNetwork.ethereum)ui.row("ether","Ethereum mainnet","Open the Ethereum wallet",()->startActivity(new android.content.Intent(this,EthereumWalletActivity.class)));
        else ui.row("ether","Ethereum balances","Watch a public address",this::ethereumWatch);
        ui.row("swap","Swap tokens","Preview the price and network fee",guarded(online.trades::swapForm));
        ui.row("key","Token approvals","Manage what apps can spend",guarded(online.trades::allowanceForm));
        ui.row("chart","Portfolio and history","View balances and recent transactions",guarded(()->PortfolioScreen.open(this,online.shown())));
        if(WalletNetwork.ethereum){ui.heading("Ethereum dapps");ui.row("swap","Uniswap","Ethereum swaps",guarded(()->browser.open("https://app.uniswap.org/swap?chain=mainnet")));}else{
        ui.heading("Robinhood dapps");
        ui.row("swap","Uniswap","Token markets and swaps",guarded(()->browser.open("https://app.uniswap.org/swap?chain=robinhood")));
        ui.row("protocol","Morpho",WalletNetwork.label("Lending · Robinhood USDG vault"),guarded(()->browser.open("https://app.morpho.org/robinhood-chain/vault/0x8c258F25fc6fBe3f01ccC828E2C3840A46a4a9A2/yearn-stonk-usdg")));
        ui.row("ether","Arbitrum Portal",WalletNetwork.label("Ethereum to Robinhood · canonical bridge"),guarded(()->browser.open("https://portal.arbitrum.io/bridge?destinationChain=robinhood-chain&sourceChain=ethereum")));
        ui.row("protocol","Relay",WalletNetwork.label("Bridge to Robinhood Chain"),guarded(()->browser.open("https://relay.link/bridge/robinhood")));
        }
        ui.row("protocol","GH0ST Protocol","gh0st.fyi",guarded(()->browser.open("https://gh0st.fyi/")));
        ui.heading("Security");
        ui.row("key","Post-quantum verification","Check a signature or run NIST test cases offline",guarded(()->QuantumScreen.open(this)));
        ui.row("◎","Site safety","Check a website against offline phishing reports",guarded(()->SafetyScreen.open(this)));
        ui.heading("Connect");
        ui.row("walletconnect","WalletConnect","Pair a dapp and manage sessions",guarded(connections::show));
        ui.row("scan","Scan a QR code","Camera or saved image",guarded(this::scanQr));
        ui.heading("Markets");
        if(!WalletNetwork.ethereum)ui.row("chart","GH0ST chart",WalletNetwork.label("Robinhood pool price in USD"),guarded(()->ChartScreen.open(this,OnlineWallet.GH0ST,"GH0ST")));
        ui.row("ether","Wrapped ETH chart",WalletNetwork.label("Robinhood pool price in USD"),guarded(()->ChartScreen.open(this,null,"Wrapped ETH")));
        nav("Explore");
    }
    void scanQr(){openDocumentActivity(new Intent(this,ScanActivity.class),SCAN_CODE);}
    private void scanned(ScanPayload p){
        if(p.kind==ScanPayload.Kind.SWAP){online.trades.openSwapDraft(p);return;}
        layout("qr-result","Review QR code");
        switch(p.kind){
            case WALLETCONNECT:
                ui.note("WalletConnect invitation","Open this invitation to review the dapp and its requested permissions.");
                btn("Review pairing",true,()->connections.pair(p.value));break;
            case WEBSITE:
                ui.line(page,"Website",p.value);btn("Open website",true,()->browser.open(p.value));break;
            case ADDRESS:case PAYMENT:
                ui.line(page,"Network",WalletNetwork.label("Robinhood · 4663"));ui.line(page,"Recipient",p.address);
                if(p.kind==ScanPayload.Kind.PAYMENT){
                    ui.line(page,"Asset",p.token==null?"Native ETH":p.token);ui.line(page,"Base units",p.amount);
                }
                btn("Prepare payment",true,()->online.compose(p.token,p.address,p.amount));
                if(p.kind==ScanPayload.Kind.ADDRESS)btn("Watch this address",false,()->online.watchScanned(p.address));
                break;
        }
        btn("Cancel",false,this::explore);
    }
    @Override protected void onStop(){
        super.onStop();stopped=true;
        if(recoveryInput!=null)recoveryInput.getText().clear();
        if(backupPassphraseInput!=null)backupPassphraseInput.getText().clear();
        if(isChangingConfigurations()||isFinishing()||locked)return;
        if(vault.publicKey().isEmpty()){
            if(connections!=null)connections.pause();
            return;
        }
        if(documentRequest!=0){if(documentStoppedAt==0)documentStoppedAt=SystemClock.elapsedRealtime();return;}
        if(afterAuth!=null){stoppedForAuth=true;return;}
        showLock(captureView());
    }
    @Override public void onDestroy(){deviceAuth.cancel();if(request!=null){request.error(4001,"Wallet closed.");request=null;}browser.close();connections.close();online.close();super.onDestroy();worker.shutdown();if(onCancel!=null)onCancel.run();onCancel=null;afterAuth=null;exportData=null;}
    void layout(String name,String title){
        if(recoveryInput!=null){recoveryInput.getText().clear();recoveryInput=null;}
        boolean allowCapture=WalletPrivacy.allowsScreenshot(name);
        if(!allowCapture)getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        boolean entering=allowCapture&&screen!=null&&!name.equals(screen);
        if("home".equals(name)&&!name.equals(screen))ui.homeArrival=SystemClock.uptimeMillis();
        screen=name;viewToken++;
        ui.begin(title);
        page=ui.page;
        if(entering)ui.enterPage();
        if(allowCapture)getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        if(nextPair!=null)page.post(this::deliverLink);
    }
    Runnable guarded(Click action){
        return ()->{if(!busy)try{action.run();}catch(Exception e){fail(e);}};
    }
    void btn(String label,boolean primary,Click action){
        ui.button(label,primary,guarded(action));
    }
    void nav(String selected){
        ui.nav("Keys".equals(selected)?"Settings":selected,new String[]{"Wallet","Explore","Activity","Settings"},
            new Runnable[]{guarded(this::home),guarded(this::explore),guarded(online::activity),guarded(this::keys)});
    }
    void message(String text){ui.message(text,false);}
    void fail(Exception e){
        String error=e instanceof javax.crypto.AEADBadTagException?"Could not unlock the backup. Check its file and passphrase.":e.getMessage();
        ui.message(error==null?"This action could not be completed.":error,true);
    }
    @Override public void onBackPressed(){
        if(busy)return;
        if(request!=null){finishRequest(request,null,4001,"Payment canceled.");return;}
        if(screen!=null&&screen.startsWith("dapp-browser")&&browser.back())return;
        if(locked||"home".equals(screen)){super.onBackPressed();return;}
        if("wallet-created".equals(screen)){online.walletReady();return;}
        if("wallet-details".equals(screen)){keys();return;}
        if("recovery-words".equals(screen)){recovery();return;}
        if("recovery".equals(screen)){keys();return;}
        if("review".equals(screen)){requests();return;}
        if(("trade-quote".equals(screen)||"swap-review".equals(screen))&&online.trades.hasDraft()){online.trades.swapForm();return;}
        if("transaction".equals(screen)){online.activity();return;}
        if("qr-result".equals(screen)||"chart".equals(screen)||(screen!=null&&(screen.startsWith("walletconnect")||screen.startsWith("dapp-browser")))){explore();return;}
        if("network-review".equals(screen)){online.home();return;}
        home();
    }
    <T> void job(String title,Work<T> run,Done<T> done){job(title,run,done,this::fail);}
    <T> void job(String title,Work<T> run,Done<T> done,java.util.function.Consumer<Exception> error){if(busy)return;busy=true;message(title);
        int generation=screenGeneration;
        worker.submit(()->{try{T value=run.run();runOnUiThread(()->{
            if(isDestroyed()||generation!=screenGeneration)return;
            busy=false;
            if(stopped&&!vault.publicKey().isEmpty()){showLock(captureView());return;}
            try{done.run(value);}catch(Exception e){error.accept(e);}
        });}catch(Exception e){runOnUiThread(()->{if(!isDestroyed()&&generation==screenGeneration){busy=false;error.accept(e);}});}});}
    void home(){ online.home(); }
    boolean visible(int token){return token==viewToken&&!busy&&!locked&&!stopped&&!isDestroyed();}
    void keys(){
        layout("keys",WalletNetwork.ethereum?"Ethereum settings":"Settings");
        if(WalletNetwork.ethereum)ui.row("ether","Return to Robinhood","Switch wallet network",this::finish);
        if(!WalletNetwork.ethereum)ui.row("ether","Ethereum mainnet","Open the Ethereum wallet",()->startActivity(new android.content.Intent(this,EthereumWalletActivity.class)));
        else ui.row("ether","Ethereum balances","Watch a public address",this::ethereumWatch);
        String key=vault.publicKey();
        if(key.isEmpty()){
            ui.hint(WalletNetwork.label("Set up a Robinhood wallet on this phone."));
            btn("Create wallet",true,this::createWallet);
            btn("Restore wallet",false,this::importWallet);
        }else{
            ui.row("◇",WalletNetwork.label("Robinhood account"),"Manage your wallet address and network fees",guarded(online::setup));
            ui.row("key","Wallet backup","Your recovery words",guarded(this::recovery));
            ui.row("◎","Advanced","Public key and offline signing tools",guarded(this::walletDetails));
            btn("Lock wallet",false,()->showLock(null));
        }
        nav("Keys");
    }

    private void ethereumWatch(){
        layout("ethereum-watch","Ethereum mainnet");
        ui.hint("Check an Ethereum address through PublicNode. This balance lookup is read-only.");
        EditText input=field("Ethereum address","");
        btn("Check ETH balance",true,()->{
            final String address;
            try{address=Payment.address(input.getText().toString().trim());}
            catch(Exception e){fail(e);return;}
            job("Reading Ethereum mainnet…",()->{
                RobinhoodRpc rpc=new RobinhoodRpc(RobinhoodRpc.ETHEREUM);
                if(!"0x1".equals(rpc.request("eth_chainId",new org.json.JSONArray())))throw new java.io.IOException("Unexpected network.");
                org.json.JSONObject block=(org.json.JSONObject)rpc.request("eth_getBlockByNumber",new org.json.JSONArray().put("finalized").put(false));
                String hash=block.getString("hash"), number=block.getString("number");
                if(!hash.matches("0x[0-9a-fA-F]{64}") || !number.matches("0x[0-9a-fA-F]{1,16}"))throw new java.io.IOException("Invalid Ethereum block.");
                org.json.JSONObject pin=new org.json.JSONObject().put("blockHash",hash).put("requireCanonical",true);
                String raw=(String)rpc.request("eth_getBalance",new org.json.JSONArray().put(address).put(pin));
                if(!raw.matches("0x[0-9a-fA-F]{1,64}"))throw new java.io.IOException("Invalid Ethereum balance.");
                String eth=new java.math.BigDecimal(new java.math.BigInteger(raw.substring(2),16),18).stripTrailingZeros().toPlainString();
                return new String[]{eth,new java.math.BigInteger(number.substring(2),16).toString()};
            },result->{
                layout("ethereum-result","Ethereum mainnet");
                ui.line(page,"Address",address);
                ui.line(page,"Balance",result[0]+" ETH");
                ui.line(page,"Finalized block",result[1]);
                btn("Check another address",false,this::ethereumWatch);
            });
        });
    }

    void createWallet(){
        if(!vault.publicKey().isEmpty()){home();return;}
        auth("Create wallet","Use your screen lock to protect this wallet.",()->job("Creating wallet…",()->{
            vault.createWallet();
            return true;
        },created->{
            layout("wallet-created","Wallet created");
            ui.hint("Use your fingerprint or screen lock each time you unlock or sign.");
            ui.note("Keep a way back in","Write down your 24 recovery words before adding funds. If you lose this phone, those words restore your wallet.");
            btn("Open wallet",true,online::walletReady);
            btn("Back up now",false,this::showRecoveryWords);
        }),null);
    }

    void importWallet(){
        layout("restore-wallet","Restore wallet");
        ui.hint("Enter your GH0ST recovery words in order. New wallets use 24 words. Earlier wallets use 36.");
        EditText input=field("Recovery words","");
        recoveryInput=input;
        input.setSingleLine(false);
        input.setMinLines(3);
        input.setMaxLines(6);
        input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD
            |InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setImeOptions(input.getImeOptions()|android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        WalletPrivacy.protectSecret(input);
        input.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(1024)});
        btn("Restore wallet",true,()->{
            String text=input.getText().toString();
            RecoveryWords.validate(text);
            char[] words=text.toCharArray();
            input.getText().clear();
            Runnable wipe=()->Arrays.fill(words,'\0');
            auth("Restore wallet","Confirm to save this wallet on your phone.",()->job("Restoring wallet…",()->{
                try{vault.restoreWords(new String(words));return true;}finally{wipe.run();}
            },value->{online.walletRecovered();message("Wallet restored on this phone.");}),wipe);
        });
        btn("Use an older backup file",false,()->{input.getText().clear();pick(IMPORT_BACKUP);});
        btn("Back",false,this::home);
    }

    private void walletDetails(){
        layout("wallet-details","Advanced");
        String key=vault.publicKey();
        ui.line(page,"Algorithm","SLH-DSA-SHA2-128s");
        ui.line(page,"Public key",key);
        String paired=vault.pinned(Payment.ROBINHOOD);
        if(!paired.isEmpty())ui.line(page,"Paired account",paired);
        btn("Export public key",false,()->export("gh0st-public-key.json",new JSONObject()
            .put("schema","gh0st-wallet/public-key-v1").put("publicKey",key).toString(2)));
        ui.row("↗","Offline signing","Exchange a payment request with a relayer",guarded(this::requests));
        nav("Keys");
    }

    void recovery(){
        if(vault.publicKey().isEmpty()){importWallet();return;}
        layout("recovery","Wallet backup");
        ui.hint("Write down your "+vault.recoveryWordCount()+" words in order and keep them somewhere private. They restore this wallet on another phone.");
        btn("Show recovery words",true,this::showRecoveryWords);
        nav("Keys");
    }
    private void showRecoveryWords(){
        boolean finishingSetup="wallet-created".equals(screen);
        auth("Show recovery words","Anyone who has these words can spend from your wallet.",()->job("Opening recovery words…",vault::recoveryWords,phrase->{
            layout("recovery-words","Your recovery words");
            WalletPrivacy.protectSecret(page);
            ui.hint("Write these down in order. Anyone who has them can use your wallet.");
            String[] words=phrase.split(" ");
            Payment.check(words.length==vault.recoveryWordCount()&&(words.length==24||words.length==36),"Could not display recovery words.");
            for(int i=0;i<words.length;i+=2){
                if(words.length==36&&(i==0||i==18))ui.heading(i==0?"Words 1–18":"Words 19–36");
                LinearLayout row=new LinearLayout(this);
                for(int j=i;j<i+2;j++){
                    TextView item=ui.type((j+1)+".  "+words[j],16,WalletUi.INK,true);
                    item.setPadding(0,ui.dp(6),0,ui.dp(6));
                    WalletPrivacy.protectSecret(item);
                    row.addView(item,new LinearLayout.LayoutParams(0,-2,1f));
                }
                page.addView(row);
            }
            btn("Done",true,finishingSetup?online::walletReady:this::recovery);
        }),null);
    }
    void requests(){
        layout("requests","Requests");
        if(lastRequest!=null){
            ui.row("↗","Last reviewed request",lastRequest.quantity()+WalletNetwork.label(" · Robinhood"),guarded(()->review(lastRequest)));
        }
        btn("Review request from file",true,()->pick(IMPORT_PAYMENT));
        btn("Paste payment request",false,this::pasteRequest);
        btn("Prepare a transfer",false,this::compose);
        nav("Keys");
    }
    private void pasteRequest(){
        EditText input=new EditText(this);
        input.setHint("Unsigned payment JSON");
        showSecure(new AlertDialog.Builder(this).setTitle("Import payment").setView(input)
            .setNegativeButton("Cancel",null).setPositiveButton("Review",(d,w)->{
                try{review(Payload.payment(input.getText().toString()));}catch(Exception e){fail(e);}
            }));
    }
    void showSecure(AlertDialog.Builder builder){
        showSecure(builder,null);
    }
    private void showSecure(AlertDialog.Builder builder,Runnable dismissed){
        AlertDialog dialog=builder.create();
        activeDialog=dialog;
        dialog.setOnDismissListener(d->{if(activeDialog==dialog)activeDialog=null;if(dismissed!=null)dismissed.run();});
        WalletPrivacy.protectWindow(dialog.getWindow());
        dialog.show();
    }
    EditText field(String label,String def){return field(page,label,def);}
    EditText field(LinearLayout container,String label,String def){
        TextView labelView=ui.type(label,13,WalletUi.QUIET,true);
        ui.gap(container,12);
        container.addView(labelView);
        EditText edit=new EditText(this);
        int id=View.generateViewId();edit.setId(id);labelView.setLabelFor(id);
        edit.setText(def);edit.setTextColor(WalletUi.INK);
        edit.setSingleLine(true);edit.setTextSize(16);edit.setSelectAllOnFocus(false);
        edit.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        edit.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        GradientDrawable border=new GradientDrawable();
        border.setColor(WalletUi.PAPER);border.setCornerRadius(ui.dp(10));border.setStroke(ui.dp(1),WalletUi.LINE);
        edit.setBackground(border);edit.setMinimumHeight(ui.dp(48));edit.setPadding(ui.dp(12),ui.dp(7),ui.dp(12),ui.dp(7));
        LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(-1,-2);params.topMargin=ui.dp(5);
        container.addView(edit,params);return edit;
    }
    private void compose(){
        layout("compose","Prepare transfer");
        ui.line(page,"Network",WalletNetwork.label("Robinhood Chain · 4663"));
        EditText account=field("Wallet contract address",vault.pinned(Payment.ROBINHOOD)),recipient=field("Recipient",""), token=field("Token contract · leave empty for native",""),amount=field("Amount in ETH",""), nonce=field("Current wallet nonce",""), expiry=field("Expires at · Unix seconds",""+(System.currentTimeMillis()/1000+900));
        TextView amountLabel=(TextView)page.getChildAt(page.indexOfChild(amount)-1);
        token.addTextChangedListener(new android.text.TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){
                amountLabel.setText(s.toString().trim().isEmpty()?"Amount in ETH":"Token amount in smallest units");
                amount.getText().clear();
            }
            public void afterTextChanged(android.text.Editable e){}
        });
        ui.hint(WalletNetwork.label("Copy the current nonce and smart-account address from a trusted Robinhood chain reader."));
        btn("Review transfer",true,()->review(Payment.fromForm(val(account),val(token),val(recipient),val(amount),val(nonce),val(expiry))));
        btn("Back to wallet",false,this::home);
    }
    private static String val(EditText e){return e.getText().toString().trim();}
    private void review(Payment p)throws Exception {
        p.requireLive(System.currentTimeMillis()/1000);
        lastRequest=p;
        layout("review","Review transfer");
        ui.valueCard(p);
        ui.line(page,"To",p.recipient);
        ui.line(page,"From",p.account);
        ui.line(page,"Asset",Payment.NATIVE.equals(p.token)?"Native ETH":p.token);
        LinearLayout details=ui.details();
        ui.line(details,"Network",p.network()+" · "+p.chainId);
        ui.line(details,"Base units",p.amount);
        ui.line(details,"Nonce",p.nonce);
        BigInteger epoch=new BigInteger(p.expiry);
        java.text.SimpleDateFormat format=new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm 'UTC'",Locale.US);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        String when=epoch.bitLength()<45?format.format(new Date(epoch.longValue()*1000))+" · ":"";
        ui.line(details,"Expires",when+p.expiry);
        ui.line(details,"Digest",Payment.hex(p.digest()));
        ui.note("Post-quantum payment signature","Your signature authorizes this recipient, asset and amount. Check the balance, fees and nonce with the online relayer.");
        if(vault.readyToSign()){
            String pinned=vault.pinned(p.chainId);
            if(pinned.isEmpty())btn("Pair this wallet address",true,()->pair(p));
            else if(!pinned.equals(p.account))ui.hint("Different account from the wallet paired on this network. Signing is blocked.");
            else btn("Approve on this device",true,()->auth("Sign payment",SIGN_PAYMENT_PROMPT,()->job("Signing the reviewed transfer…",()->{
                p.requireLive(System.currentTimeMillis()/1000);Payment.check(vault.readyToSign()&&p.account.equals(vault.pinned(p.chainId)),"Wallet pairing changed");
                byte[] sk=vault.load();try{byte[] d=p.digest(),pub=KeyMaterial.publicPart(sk),sig=Payment.sign(sk,d);Payment.check(Payment.verify(pub,d,sig),"Signature verification failed");
                p.requireLive(System.currentTimeMillis()/1000);return Payload.signature(p,pub,sig);}finally{Arrays.fill(sk,(byte)0);}
            },envelope->signed(p,envelope)),null));
        }else ui.hint("Set up and unlock your wallet to sign.");
        btn("Export unsigned request",false,()->export("gh0st-payment.json",Payload.paymentJson(p)));
        btn("Back to wallet",false,this::home);
    }
    private void pair(Payment p){EditText check=new EditText(this);check.setSingleLine(true);check.setHint("Last 8 characters from trusted address");
        showSecure(new AlertDialog.Builder(this).setTitle("Pair "+p.network()+" account").setMessage("Use a separate trusted source to confirm the deployed account uses your public key. Compare its full address and enter the final eight characters.").setView(check).setNegativeButton("Cancel",null)
        .setPositiveButton("Pair",(d,w)->{try{Payment.check(val(check).equalsIgnoreCase(p.account.substring(p.account.length()-8)),"Account suffix differs");vault.pin(p.chainId,p.account);review(p);}catch(Exception e){fail(e);}}));}
    private void signed(Payment p,String envelope){
        layout("signed","Payment signed");
        ui.valueCard(p);
        ui.line(page,"Network",p.network());ui.line(page,"To",p.recipient);
        ui.line(page,"Asset",Payment.NATIVE.equals(p.token)?"Native ETH":p.token);
        ui.note("Post-quantum signature ready","Give this file only to the intended relayer. It can submit this exact payment until expiry or until the nonce is used.");
        btn("Export signature",true,()->export("gh0st-signature.json",envelope));
        btn("Back to wallet",false,this::home);
    }
    static final String SIGN_PAYMENT_PROMPT="Use your post-quantum key to sign this amount and recipient.";
    void auth(String title,Runnable ok,Runnable cancel){
        auth(title,"Confirm with your device to continue.",ok,cancel);
    }
    void auth(String title,String description,Runnable ok,Runnable cancel){
        afterAuth=ok;onCancel=cancel;busy=true;stoppedForAuth=false;
        deviceAuth.start(title,description,vault.allowsStrongBiometrics(),
            ()->finishAuth(true,null),reason->finishAuth(false,reason));
    }
    private void finishAuth(boolean approved,String reason){
        boolean leftWallet=stoppedForAuth||stopped;stoppedForAuth=false;
        Runnable ok=afterAuth,cancel=onCancel;afterAuth=null;onCancel=null;busy=false;
        if(ok==null)return;
        if(approved){ok.run();return;}
        if(cancel!=null)cancel.run();
        if(leftWallet&&!locked&&!vault.publicKey().isEmpty())showLock(captureView());
        message(reason==null?"Device confirmation canceled.":reason);
    }
    private void promptForBackupPassphrase(BackupEnvelope backup){
        EditText pass=new EditText(this);pass.setSingleLine(true);pass.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);pass.setAutofillHints((String[])null);
        WalletPrivacy.protectSecret(pass);
        backupPassphraseInput=pass;
        pass.setImeOptions(pass.getImeOptions()|android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        showSecure(new AlertDialog.Builder(this).setTitle("Unlock your backup").setMessage("Enter the passphrase for this encrypted file.").setView(pass).setNegativeButton("Cancel",null)
        .setPositiveButton("Continue",(d,w)->{char[] chars=new char[pass.length()];pass.getText().getChars(0,pass.length(),chars,0);pass.getText().clear();
            if(chars.length<14||chars.length>512){Arrays.fill(chars,'\0');message("Passphrase must be 14–512 characters.");return;}
            Runnable wipe=()->Arrays.fill(chars,'\0');
            auth("Restore wallet",()->job("Restoring wallet…",()->{try{vault.restore(backup,chars);return true;}finally{wipe.run();}},value->{online.walletRecovered();message("Wallet restored on this phone.");}),wipe);
        }),()->{pass.getText().clear();if(backupPassphraseInput==pass)backupPassphraseInput=null;});
    }
    private void openDocumentActivity(Intent intent,int request){
        documentRequest=request;documentStoppedAt=0;
        try{startActivityForResult(intent,request);}catch(RuntimeException e){documentRequest=0;exportData=null;throw e;}
    }
    private Done<String> proofFile;
    void chooseProofFile(Done<String> apply){
        proofFile=apply;pick(IMPORT_PROOF);
    }
    private void pick(int request){Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");openDocumentActivity(i,request);}
    private void export(String name,String json){exportData=json;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE,name);openDocumentActivity(i,EXPORT_JSON);}
    private String read(Uri uri)throws Exception{try(InputStream in=getContentResolver().openInputStream(uri);ByteArrayOutputStream b=new ByteArrayOutputStream()){
        if(in==null)throw new IOException("File could not be opened");byte[] tmp=new byte[4096];int n;while((n=in.read(tmp))!=-1){if(b.size()+n>64000)throw new IOException("File too large");b.write(tmp,0,n);}return b.toString("UTF-8");}}
    @Override public void onActivityResult(int req,int result,Intent data){super.onActivityResult(req,result,data);
        if(req==AUTH){
            if(!deviceAuth.onCredentialResult(result))message("Device confirmation was interrupted. Review and confirm again.");
            return;
        }
        if(req!=documentRequest||locked)return;
        Done<String> proofTarget=proofFile;proofFile=null;
        documentRequest=0;
        boolean canceled=result!=RESULT_OK||data==null||(req!=SCAN_CODE&&data.getData()==null);
        boolean pickerWasOpen=documentStoppedAt!=0;
        boolean pickerExpired=pickerWasOpen && SystemClock.elapsedRealtime()-documentStoppedAt>=DOCUMENT_RETURN_MS;
        documentStoppedAt=0;
        if(canceled||pickerExpired){
            exportData=null;
            if(pickerWasOpen&&!vault.publicKey().isEmpty())showLock(captureView());
            if(pickerExpired)message("Wallet locked while the file picker was open. Unlock and select your file again.");
            return;
        }
        if(req==SCAN_CODE){
            try{scanned(ScanPayload.parse(data.getStringExtra(ScanActivity.EXTRA_TEXT)));}catch(Exception e){explore();fail(e);}
            return;
        }
        Uri uri=data.getData();
        if(req==IMPORT_PROOF&&proofTarget!=null&&"payment-proof".equals(screen))
            job("Reading public proof file…",()->read(uri),proofTarget);
        if(req==IMPORT_PAYMENT)job("Reading request…",()->Payload.payment(read(uri)),this::review);
        if(req==IMPORT_BACKUP)job("Checking encrypted backup…",()->vault.checkRestoreFile(read(uri)),this::promptForBackupPassphrase);
        if(req==EXPORT_JSON){String source=exportData;exportData=null;if(source==null){message("Reopen the export from the reviewed screen.");return;}
           job("Writing file…",()->{try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){if(out==null)throw new IOException("File could not be written");out.write(source.getBytes(StandardCharsets.UTF_8));}return true;},ok->message("File saved."));}
    }
}
