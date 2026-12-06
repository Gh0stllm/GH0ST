package fyi.gh0st.wallet;

import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Message;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.*;
import android.widget.*;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The website receives a public provider only. Native address grants and payment approvals stay outside its WebView. */
final class DappBrowser {
    interface Payments {void request(String origin,JSONObject tx,Reply reply);}
    interface Reply {boolean valid();void success(String txHash);void error(int code,String message);}
    private static final String SCREEN="dapp-browser", CHANNEL="gh0stDappChannel";
    private final WalletActivity a;
    private final Payments payments;
    private volatile WebView web;
    private volatile String site,granted;
    private volatile long generation;
    private ExecutorService worker;
    private AlertDialog prompt;
    private TextView originLabel, statusLabel;
    private Button disconnect,updateWebView;
    private boolean unsupportedWebView;
    private String script,notice;
    private boolean bridge,earlyInjection,suspended,interaction;
    private int concurrentReads, callsWithinMinute;
    private long windowStart;
    private JavaScriptReplyProxy notices;
    DappBrowser(WalletActivity a,Payments payments){this.a=a;this.payments=payments;}

    void open(String input){
        if(input==null||input.trim().isEmpty()){location("");return;}
        String url=input.trim();
        if(!url.contains(":"))url="https://"+url;
        String origin=DappBrowserPolicy.origin(url);
        if(origin==null){a.message("Enter a public HTTPS website address.");return;}
        DomainRisk.Rating safety=SiteSafety.check(a,origin);
        if(DomainRisk.reject(safety)){a.message(DomainRisk.explain(safety));return;}
        close();
        site=origin;notice="";worker=Executors.newFixedThreadPool(2);
        try{
            web=new WebView(a);
            WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
            settings.setAllowFileAccessFromFileURLs(false);settings.setAllowUniversalAccessFromFileURLs(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            settings.setSafeBrowsingEnabled(true);settings.setGeolocationEnabled(false);
            settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setSupportMultipleWindows(true);
            settings.setMediaPlaybackRequiresUserGesture(true);settings.setSaveFormData(false);
            CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
            if(script==null)script=providerScript();
            bridge=WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER);
            earlyInjection=bridge&&WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
            if(bridge){
                WebViewCompat.addWebMessageListener(web,CHANNEL,Collections.singleton(origin),this::incoming);
                if(earlyInjection)WebViewCompat.addDocumentStartJavaScript(web,script,Collections.singleton(origin));
            }else notice="Browsing only. Update Android System WebView to connect your wallet.";
            web.setWebChromeClient(new WebChromeClient(){
                @Override public boolean onConsoleMessage(ConsoleMessage msg){
                    if("https://app.uniswap.org".equals(site) && web!=null && msg.messageLevel()==ConsoleMessage.MessageLevel.ERROR
                        && msg.message().contains("SyntaxError") && "https://cdn.app.uniswap.org".equals(DappBrowserPolicy.origin(msg.sourceId()))){
                        android.content.pm.PackageInfo pkg=WebView.getCurrentWebViewPackage();
                        int major=0;
                        try{if(pkg!=null)major=Integer.parseInt(pkg.versionName.split("\\.")[0]);}catch(RuntimeException unknown){}
                        if(major>0 && major<90){
                            unsupportedWebView=true;
                            notice="Uniswap could not load in Android WebView "+major+". Update the system browser, then reopen Uniswap.";
                            status();
                        }
                    }
                    return super.onConsoleMessage(msg);
                }
                @Override public void onPermissionRequest(PermissionRequest q){q.deny();}
                @Override public boolean onCreateWindow(WebView w,boolean dialog,boolean gesture,Message result){return false;}
                @Override public void onGeolocationPermissionsShowPrompt(String o,GeolocationPermissions.Callback cb){cb.invoke(o,false,false);}
                @Override public boolean onJsAlert(WebView w,String u,String msg,JsResult r){r.cancel();return true;}
                @Override public boolean onJsConfirm(WebView w,String u,String msg,JsResult r){r.cancel();return true;}
                @Override public boolean onJsPrompt(WebView w,String u,String msg,String def,JsPromptResult r){r.cancel();return true;}
            });
            web.setWebViewClient(new WebViewClient(){
                @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req){
                    if(!req.isForMainFrame())return !"https".equalsIgnoreCase(req.getUrl().getScheme());
                    String target=req.getUrl().toString();
                    if(origin.equals(DappBrowserPolicy.origin(target)))return false;
                    if(w==web&&!suspended)foreign(target);
                    return true;
                }
                @Override public void onPageStarted(WebView w,String url,Bitmap icon){
                    if(w!=web)return;
                    if(!origin.equals(DappBrowserPolicy.origin(url))){
                        // Covers navigation types for which shouldOverrideUrlLoading is not invoked.
                        w.stopLoading();close();a.home();a.message("That navigation left the approved website. Open its HTTPS address separately.");return;
                    }
                    resetDocument();unsupportedWebView=false;if(bridge)notice="";status();
                }
                @Override public void onPageFinished(WebView w,String url){
                    if(w!=web||!origin.equals(DappBrowserPolicy.origin(url))||!origin.equals(DappBrowserPolicy.origin(w.getUrl())))return;
                    if(bridge&&!earlyInjection)w.evaluateJavascript(script,null);
                }
                @Override public void onReceivedSslError(WebView w,SslErrorHandler h,android.net.http.SslError e){
                    h.cancel();if(w==web){notice="Secure connection failed. Check the website address.";status();}
                }
                @Override public void onReceivedError(WebView w,WebResourceRequest req,WebResourceError e){
                    if(w==web&&req.isForMainFrame()){resetDocument();notice="Page unavailable. Check your connection or open another site.";status();}
                }
                @Override public boolean onRenderProcessGone(WebView w,RenderProcessGoneDetail detail){
                    if(w==web){close();a.home();a.message("The website closed. Reopen it to reconnect.");}return true;
                }
            });
            attach();web.loadUrl(url);
        }catch(Exception e){close();a.home();a.message("Android System WebView could not open this site. Check for a WebView update.");}
    }
    private String providerScript()throws Exception{
        try(InputStream in=a.getAssets().open("dapps/provider.js");ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);
            String script=new String(out.toByteArray(),StandardCharsets.UTF_8);
            return WalletNetwork.ethereum?script.replace("0x1237","0x1").replace("4663","1"):script;
        }
    }
    private void attach(){
        a.layout(SCREEN,"");
        // Give the browser its own scrolling surface, keeping the origin and native controls fixed.
        View scroll=(View)a.page.getParent();LinearLayout shell=(LinearLayout)scroll.getParent();
        shell.removeView(scroll);
        LinearLayout header=new LinearLayout(a);header.setOrientation(LinearLayout.HORIZONTAL);header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(a.ui.dp(14),a.ui.dp(3),a.ui.dp(12),a.ui.dp(4));shell.addView(header);
        LinearLayout labels=new LinearLayout(a);labels.setOrientation(LinearLayout.VERTICAL);
        header.addView(labels,new LinearLayout.LayoutParams(0,-2,1f));
        originLabel=a.ui.type(site,15,WalletUi.INK,true);originLabel.setTypeface(Typeface.MONOSPACE,Typeface.BOLD);
        originLabel.setTextIsSelectable(true);labels.addView(originLabel);
        statusLabel=a.ui.type("",12,WalletUi.QUIET,false);labels.addView(statusLabel);
        Button edit=control("URL",()->location(web.getUrl()));header.addView(edit);
        updateWebView=control("Update",this::webViewUpdate);
        header.addView(updateWebView);
        disconnect=control("Disconnect",()->{resetDocument();status();});header.addView(disconnect);
        header.addView(control("Close",()->{close();a.home();}));
        detach();shell.addView(web,new LinearLayout.LayoutParams(-1,0,1f));status();
    }
    private void webViewUpdate(){
        android.content.pm.PackageInfo pkg=WebView.getCurrentWebViewPackage();
        if(pkg==null)return;
        try{
            a.startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,Uri.parse("market://details?id="+pkg.packageName)).setPackage("com.android.vending"));
        }catch(android.content.ActivityNotFoundException noStore){
            a.startActivity(new android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+pkg.packageName)));
        }
    }
    private Button control(String title,Runnable action){
        Button b=new Button(a,null,android.R.attr.borderlessButtonStyle);b.setText(title);b.setAllCaps(false);
        b.setTextColor(WalletUi.INK);b.setTextSize(13);b.setMinWidth(a.ui.dp(48));b.setMinimumWidth(a.ui.dp(48));
        b.setPadding(a.ui.dp(5),0,a.ui.dp(5),0);b.setOnClickListener(v->action.run());return b;
    }
    private void status(){
        if(statusLabel!=null){
            String label=!notice.isEmpty()?notice:granted==null?"Wallet disconnected":"Connected · "+granted.substring(0,8)+"…"+granted.substring(granted.length()-6);
            if(notice.isEmpty() && "https://app.uniswap.org".equals(site))
                label+=" · V5 supports exact-input V3 and V4 website routes.";
            DomainRisk.Rating assessment=SiteSafety.check(a,site);
            if(assessment!=DomainRisk.Rating.UNLISTED)label=DomainRisk.explain(assessment)+" · "+label;
            statusLabel.setText(label);
        }
        if(updateWebView!=null)updateWebView.setVisibility(unsupportedWebView?View.VISIBLE:View.GONE);
        if(disconnect!=null)disconnect.setVisibility(granted==null?View.GONE:View.VISIBLE);
    }
    private void location(String current){
        EditText url=new EditText(a);url.setSingleLine(true);url.setHint("https://");url.setText(current);
        url.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);
        url.setSelectAllOnFocus(true);url.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        a.showSecure(new AlertDialog.Builder(a).setTitle("Open a dapp").setView(url)
            .setNegativeButton("Cancel",null).setPositiveButton("Open",(d,w)->open(url.getText().toString())));
    }
    private void foreign(String url){
        String other=DappBrowserPolicy.origin(url);
        if(other==null){notice="Only public HTTPS websites can open here.";status();return;}
        if(prompt!=null||interaction)return;
        long active=generation;
        dialog(new AlertDialog.Builder(a).setTitle("Leave this site?").setMessage(site+" links to "+other+". Your wallet connection will close.")
                .setNegativeButton("Stay",null).setPositiveButton("Open site",(d,w)->{if(active==generation&&shown())open(url);}));
    }
    private void dialog(AlertDialog.Builder builder){
        AlertDialog current=builder.create();prompt=current;
        current.setOnDismissListener(d->{if(prompt==current)prompt=null;});
        WalletPrivacy.protectWindow(current.getWindow());
        current.show();
    }
    private boolean shown(){return web!=null&&!suspended&&SCREEN.equals(a.screen)&&a.dappAvailable();}
    private void detach(){if(web!=null&&web.getParent() instanceof ViewGroup)((ViewGroup)web.getParent()).removeView(web);}
    boolean back(){
        if(web==null||!SCREEN.equals(a.screen))return false;
        if(web.canGoBack())web.goBack();else{close();a.home();}return true;
    }
    void suspend(){if(web!=null){suspended=true;web.onPause();detach();}}
    void resume(){if(web!=null&&suspended&&a.dappAvailable()){suspended=false;attach();web.onResume();}}
    void close(){
        resetDocument();suspended=false;
        if(worker!=null){worker.shutdownNow();worker=null;}
        if(web!=null){
            WebView old=web;detach();web=null;old.stopLoading();old.setWebChromeClient(null);old.setWebViewClient(new WebViewClient());
            old.destroy();
        }
        site=null;bridge=false;originLabel=null;statusLabel=null;disconnect=null;
    }
    private void resetDocument(){
        if(notices!=null)post(notices,jsonEvent());
        notices=null;generation++;granted=null;interaction=false;concurrentReads=0;callsWithinMinute=0;windowStart=SystemClock.elapsedRealtime();
        if(prompt!=null){prompt.dismiss();prompt=null;}
    }
    private static JSONObject jsonEvent(){JSONObject j=new JSONObject();try{j.put("event","accountsChanged").put("accounts",new JSONArray());}catch(Exception ignored){}return j;}
    private static void post(JavaScriptReplyProxy channel,JSONObject message){
        try{channel.postMessage(message.toString());}catch(RuntimeException gone){/* The originating document has closed. */}
    }
    private final class Pending implements Reply {
        final long ticket=generation;
        final WebView who=web;
        final JavaScriptReplyProxy channel;
        final int id;
        boolean finished;
        String revertData;
        Pending(JavaScriptReplyProxy channel,int id){this.channel=channel;this.id=id;}
        boolean document(){return who==web&&ticket==generation&&web!=null;}
        @Override public boolean valid(){String account=granted;return document()&&account!=null&&account.equalsIgnoreCase(a.dappAccount())&&a.dappAvailable();}
        void answer(Object value){finish(value,0,null);}
        @Override public void success(String hash){a.runOnUiThread(()->{if(valid())answer(hash);else error(4100,"Connection changed.");});}
        @Override public void error(int code,String msg){a.runOnUiThread(()->finish(null,code,msg));}
        void finish(Object value,int code,String msg){
            if(finished)return;finished=true;
            if(!document())return;
            try{JSONObject out=new JSONObject().put("id",id);
                if(code!=0)out.put("error",new JSONObject().put("code",code).put("message",msg).putOpt("data",revertData));
                else out.put("result",value==null?JSONObject.NULL:value);
                post(channel,out);
            }catch(Exception ignored){}
        }
    }
    private void incoming(WebView w,WebMessageCompat msg,Uri source,boolean main,JavaScriptReplyProxy proxy){
        if(!shown()||w!=web||!DappBrowserPolicy.sender(main,site,source.toString(),w.getUrl())||
                msg.getType()!=WebMessageCompat.TYPE_STRING)return;
        String s=msg.getData();if(s==null||s.length()>40960)return;
        Pending p=null;
        try{
            JSONObject request=new JSONObject(s);
            Object rawId=request.get("id");if(!(rawId instanceof Integer)||((Integer)rawId)<=0)return;
            p=new Pending(proxy,(Integer)rawId);
            long now=SystemClock.elapsedRealtime();
            if(now-windowStart>=60000){callsWithinMinute=0;windowStart=now;}
            if(++callsWithinMinute>180){p.error(-32005,"Too many requests. Try again shortly.");return;}
            String method=request.getString("method");
            JSONArray params=request.getJSONArray("params");
            if(granted!=null&&!granted.equalsIgnoreCase(a.dappAccount())){resetDocument();status();return;}
            switch(method){
                case "eth_chainId":case "net_version":case "eth_accounts":case "eth_requestAccounts":
                    if(params.length()!=0)throw new IllegalArgumentException();
                    if(method.equals("eth_chainId"))p.answer(DappBrowserPolicy.CHAIN);
                    else if(method.equals("net_version"))p.answer(String.valueOf(WalletNetwork.id()));
                    else if(method.equals("eth_accounts")||granted!=null)p.answer(granted==null?new JSONArray():new JSONArray().put(granted));
                    else connect(p);
                    return;
                case "wallet_switchEthereumChain":
                    if(params.length()!=1||params.getJSONObject(0).length()!=1||!(params.getJSONObject(0).get("chainId") instanceof String))
                        throw new IllegalArgumentException();
                    if(DappBrowserPolicy.CHAIN.equalsIgnoreCase(params.getJSONObject(0).getString("chainId")))p.answer(JSONObject.NULL);
                    else p.error(4902,WalletNetwork.label("This wallet supports Robinhood Chain only."));return;
                case "eth_sendTransaction":
                    if(!p.valid()){p.error(4100,"Connect this website to your wallet first.");return;}
                    if(interaction){p.error(-32002,"Another wallet request is open.");return;}
                    if(params.length()!=1)throw new IllegalArgumentException();
                    JSONObject tx=params.getJSONObject(0);
                    if(!granted.equalsIgnoreCase(tx.optString("from"))){p.error(4100,"Sender differs from the connected account.");return;}
                    interaction=true;Pending owned=p;
                    try{payments.request(site,tx,new Reply(){
                        @Override public boolean valid(){return owned.valid();}
                        @Override public void success(String hash){a.runOnUiThread(()->{if(owned.document())interaction=false;owned.success(hash);});}
                        @Override public void error(int code,String why){a.runOnUiThread(()->{if(owned.document()){interaction=false;notice=why;status();}owned.error(code,why);});}
                    });}catch(RuntimeException e){interaction=false;throw e;}
                    return;
                case "eth_signTypedData_v4":{
                    if(!p.valid()){p.error(4100,"Connect this website first.");return;}
                    if(interaction){p.error(-32002,"Another request is open.");return;}
                    if(params.length()!=2 || !granted.equalsIgnoreCase(params.getString(0)))throw new IllegalArgumentException();
                    Object typed=params.get(1);
                    JSONObject permit=typed instanceof JSONObject?(JSONObject)typed:new JSONObject(params.getString(1));
                    interaction=true;Pending permitRequest=p;
                    a.beginPermit(site,granted,permit,new DappTicket.Reply(){
                        public boolean valid(){return permitRequest.valid();}
                        public void success(String signature){if(permitRequest.document())interaction=false;permitRequest.success(signature);}
                        public void error(int code,String why){if(permitRequest.document())interaction=false;permitRequest.error(code,why);}
                    });return;
                }
                case "eth_signTypedData":case "eth_signTypedData_v3":
                    notice="This request is a separate typed permit or order. Request an exact-input Universal Router swap without a separate permit.";
                    status();p.error(4200,notice);return;
                default:
                    if(!DappBrowserPolicy.read(method)){p.error(4200,"This wallet does not support "+method+".");return;}
                    read(method,DappBrowserPolicy.readParams(method,params),p);
            }
        }catch(Exception bad){if(p!=null)p.error(-32602,"Invalid wallet request parameters.");}
    }
    private void connect(Pending request){
        if(interaction||prompt!=null){request.error(-32002,"Another wallet request is open.");return;}
        String account=a.dappAccount();
        if(account==null||account.isEmpty()){request.error(4100,"Set up a verified GH0ST smart account first.");return;}
        DomainRisk.Rating safety=SiteSafety.check(a,site);
        if(DomainRisk.reject(safety)){request.error(4100,DomainRisk.explain(safety));return;}
        interaction=true;
        dialog(new AlertDialog.Builder(a).setTitle("Share wallet address?").setMessage(site+WalletNetwork.label(" is requesting the address of your Robinhood smart account.\n\n")+account+"\n\n"+DomainRisk.explain(safety))
            .setNegativeButton("Cancel",(d,w)->{if(prompt==d)prompt=null;interaction=false;request.error(4001,"Address sharing declined.");})
            .setOnCancelListener(d->{if(prompt==d)prompt=null;interaction=false;request.error(4001,"Address sharing canceled.");})
            .setPositiveButton("Connect",(d,w)->{
                worker.execute(()->{
                    boolean verified;
                    try{a.attestDappAccount(account);verified=true;}catch(Exception failure){verified=false;}
                    final boolean ok=verified;
                    a.runOnUiThread(()->{
                        if(!request.document())return;interaction=false;
                        if(!shown()||!ok||!account.equalsIgnoreCase(a.dappAccount())){request.error(4100,WalletNetwork.label("Could not verify this Robinhood account."));return;}
                        granted=account;notices=request.channel;notice="";status();request.answer(new JSONArray().put(account));
                    });
                });
            }));
    }
    private void read(String method,JSONArray params,Pending request){
        if(concurrentReads>=4){request.error(-32005,"Too many reads in progress.");return;}
        concurrentReads++;worker.execute(()->{
            Object value=null;boolean ok=false;RobinhoodRpc.CallReverted reverted=null;
            try{
                RobinhoodRpc rpc=new RobinhoodRpc();
                if(DappBrowserPolicy.CHAIN.equals(rpc.request("eth_chainId",new JSONArray()))){
                    value=rpc.request(method,params);ok=value!=null&&value.toString().length()<=262144;
                }
            }catch(RobinhoodRpc.CallReverted network){reverted=network;}
            catch(Exception network){/* Never forward endpoint details. */}
            final RobinhoodRpc.CallReverted failure=reverted;
            final Object result=value;final boolean finished=ok;
            a.runOnUiThread(()->{
                if(!request.document())return;concurrentReads--;
                if(shown()&&failure!=null){request.revertData=failure.data;request.error(3,failure.getMessage());return;}
                if(!shown()||!finished)request.error(-32000,WalletNetwork.label("Robinhood read unavailable."));
                else request.answer(result);
            });
        });
    }
}
