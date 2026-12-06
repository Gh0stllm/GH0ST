package fyi.gh0st.wallet;

import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.text.InputType;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** Native consent UI. Its private local HTTPS WebView runs the official WalletConnect SDK only. */
final class WalletConnectHub {
    static final String ORIGIN="https://gh0st-walletconnect.invalid";
    interface Host {
        String account();
        boolean canReview();
        void request(String peerHttpsOrigin,String method,JSONArray params,Reply reply);
    }
    interface Reply { boolean valid(); void success(Object value); void error(int code,String message); }

    private final WalletActivity a;
    private final Host host;
    private final SharedPreferences prefs;
    private final Map<String,Answer> active=new HashMap<>();
    private WebView engine;
    // Each SDK event publishes a fresh JSON value, never mutated after publication.
    private volatile JSONObject state=new JSONObject();
    private String project="",notice="",pendingUri="";
    private boolean loaded,started,webUnavailable;
    private volatile boolean paused,closed;
    private volatile int lockGeneration;
    private int webGeneration;

    WalletConnectHub(WalletActivity activity, Host host) {
        this.a=activity;this.host=host;
        prefs=a.getSharedPreferences(WalletNetwork.storage("walletconnect-settings-v1"),Context.MODE_PRIVATE);
        project=prefs.getString("project","");
        if(project.isEmpty())try(java.io.BufferedReader in=new java.io.BufferedReader(new java.io.InputStreamReader(
                a.getAssets().open("walletconnect/project-id.txt"),java.nio.charset.StandardCharsets.UTF_8))){
            String id=in.readLine();
            if(id!=null && id.matches("[0-9a-fA-F]{32}"))project=id.toLowerCase(Locale.ROOT);
        }catch(java.io.IOException absent){/* Optional public build configuration. */}
    }
    private static JSONObject obj(Object... items){
        JSONObject v=new JSONObject();
        try{for(int i=0;i<items.length;i+=2)v.put((String)items[i],items[i+1]);}
        catch(JSONException e){throw new IllegalArgumentException("Invalid session data.",e);}
        return v;
    }
    private String account(){String s=host.account();return s==null?"":s;}
    private boolean interactive(){return !closed&&!paused&&!a.isDestroyed()&&host.canReview();}
    void resume(){
        if(closed)return;
        paused=false;
        if(!project.isEmpty()&&prefs.getBoolean("used",false)){ensureEngine();if(started)command(obj("op","sync","account",account()));}
    }
    void pause(){
        paused=true;lockGeneration++;pendingUri="";
        for(Answer answer:new ArrayList<>(active.values()))answer.error(4001,"Wallet locked.");
        if(started)command(obj("op","lock"));
    }
    void close(){
        if(closed)return;pause();closed=true;
        if(engine!=null){engine.removeJavascriptInterface("GhostWalletConnect");engine.stopLoading();engine.destroy();engine=null;}
        active.clear();
    }
    private WebResourceResponse deny(){return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
    @SuppressLint({"SetJavaScriptEnabled","AddJavascriptInterface"})
    private void ensureEngine(){
        if(closed||project.isEmpty()||webUnavailable)return;
        if(engine!=null){if(loaded&&!started)start();return;}
        try{
            WebView.setWebContentsDebuggingEnabled(false);
            engine=new WebView(a);
        }catch(RuntimeException failure){
            webUnavailable=true;notice="WalletConnect needs a working Android System WebView. Update it and reopen the wallet.";return;
        }
        WebSettings settings=engine.getSettings();
        settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setGeolocationEnabled(false);
        engine.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){return true;}
            @Override public void onReceivedSslError(WebView view,SslErrorHandler handler,android.net.http.SslError err){handler.cancel();}
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req){
                Uri u=req.getUrl();
                if(!"https".equals(u.getScheme()))return deny();
                String url=u.toString();
                String asset=url.equals(ORIGIN+"/index.html")?"index.html":url.equals(ORIGIN+"/bridge.js")?"bridge.js":null;
                if(asset!=null && "GET".equals(req.getMethod())){
                    try{
                        InputStream in=a.getAssets().open("walletconnect/"+asset);
                        return new WebResourceResponse(asset.endsWith(".js")?"application/javascript":"text/html","UTF-8",in);
                    }catch(java.io.IOException e){return deny();}
                }
                // Browser-side CSP additionally restricts WebSocket connections and script sources.
                if(req.isForMainFrame())return deny();
                String h=u.getHost();
                if("verify.walletconnect.com".equals(h)||"verify.walletconnect.org".equals(h)||"relay.walletconnect.com".equals(h)||
                   "relay.walletconnect.org".equals(h)||"rpc.walletconnect.org".equals(h)||"api.web3modal.org".equals(h)||"pulse.walletconnect.org".equals(h))return null;
                return deny();
            }
        });
        engine.addJavascriptInterface(new Events(++webGeneration),"GhostWalletConnect");
        engine.loadUrl(ORIGIN+"/index.html");
    }
    private void command(JSONObject command){
        if(!closed&&engine!=null&&loaded)engine.evaluateJavascript("window.WalletConnectCommand("+command.toString().replace("\u2028","\\u2028").replace("\u2029","\\u2029")+")",null);
    }
    private void start(){
        if(!loaded||closed||project.isEmpty())return;
        command(obj("op","init","chain","eip155:"+WalletNetwork.id(),"projectId",project,"account",paused?"":account()));
    }
    private final class Events {
        private final int generation;
        Events(int generation){this.generation=generation;}
        @JavascriptInterface public void event(String value) {
            if(value==null||value.length()>500000)return;
            a.runOnUiThread(()->{
                if(closed||generation!=webGeneration)return;
                try{
                    JSONObject msg=new JSONObject(value);
                    String kind=msg.getString("kind");
                    if("ready".equals(kind)){loaded=true;start();return;}
                    if("error".equals(kind)){notice=msg.optString("message","WalletConnect action failed.");refreshVisible();return;}
                    if(!"snapshot".equals(kind))return;
                    boolean wasStarted=started;
                    started=true;state=msg;
                    if(!msg.optString("notice").isEmpty())notice=msg.optString("notice");
                    if(!pendingUri.isEmpty()&&!paused){
                        String uri=pendingUri;pendingUri="";command(obj("op","pair","uri",uri));notice="Waiting for the dapp’s connection request.";
                    }
                    refreshVisible();
                    if(!wasStarted && !paused)command(obj("op","sync","account",account()));
                }catch(JSONException e){notice="WalletConnect state is unavailable.";refreshVisible();}
            });
        }
    }
    private void refreshVisible(){if(!paused&&!closed&&"walletconnect".equals(a.screen)&&host.canReview())draw();}
    private JSONArray list(String key){JSONArray v=state.optJSONArray(key);return v==null?new JSONArray():v;}
    private JSONObject entry(String kind,String id,String topic){
        JSONArray arr=list(kind);
        for(int i=0;i<arr.length();i++){
            JSONObject j=arr.optJSONObject(i);
            if(j!=null&&(id==null||id.equals(j.optString("id")))&&(topic==null||topic.equals(j.optString("topic"))))return j;
        }
        return null;
    }
    void show(){if(closed)return;paused=false;prefs.edit().putBoolean("used",true).apply();ensureEngine();draw();}
    void pair(String uri){
        if(uri==null||uri.length()>2048||!uri.matches("wc:[0-9a-fA-F]{64}@2\\?[^\\s#]+")){
            show();a.message("Use a WalletConnect v2 pairing link.");return;
        }
        if(!interactive()){return;}
        pendingUri=uri;notice="Pairing link received. Review the dapp when its request arrives.";show();
        if(started){pendingUri="";command(obj("op","pair","uri",uri));}
    }
    private void configure(){
        final EditText field=new EditText(a);field.setSingleLine(true);field.setHint("32-character Reown project ID");
        field.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        a.showSecure(new AlertDialog.Builder(a).setTitle("WalletConnect relay").setMessage("Enter your public Reown project ID to connect to the WalletConnect relay.").setView(field)
            .setNegativeButton("Cancel",null).setPositiveButton("Connect",(d,w)->{
                String id=field.getText().toString().trim().toLowerCase(Locale.ROOT);
                if(!id.matches("[a-f0-9]{32}")){a.message("Enter a 32-character hexadecimal project ID.");return;}
                if(!project.equals(id) && list("sessions").length()>0){a.message("Disconnect active sessions before changing projects.");return;}
                if(engine!=null){engine.removeJavascriptInterface("GhostWalletConnect");engine.destroy();engine=null;}
                loaded=false;started=false;state=new JSONObject();
                project=id;prefs.edit().putString("project",id).apply();notice="Connecting to relay…";show();
            }));
    }
    private void paste(){
        final EditText field=new EditText(a);field.setSingleLine(true);field.setHint("wc:…");
        field.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        a.showSecure(new AlertDialog.Builder(a).setTitle("Pair a dapp").setView(field).setNegativeButton("Cancel",null)
            .setPositiveButton("Pair",(d,w)->pair(field.getText().toString().trim())));
    }
    private static boolean fresh(JSONObject o){return o!=null&&o.optLong("expiry")>System.currentTimeMillis()/1000L;}
    private static String origin(JSONObject o){JSONObject peer=o==null?null:o.optJSONObject("peer");return peer==null?"":peer.optString("origin");}
    private void draw(){
        a.layout("walletconnect","WalletConnect");
        if(project.isEmpty()){
            a.ui.hint(WalletNetwork.label("Set up a Reown project ID to pair external dapps on Robinhood."));
            a.btn("Set up relay",true,this::configure);
        }else{
            a.ui.line(a.page,"Relay",webUnavailable?"Unavailable":state.optBoolean("connected")?"Connected":started?"Ready to pair":"Connecting");
            a.btn("Paste pairing link",true,this::paste);
            a.btn("Refresh connection",false,()->{notice="";if(started)command(obj("op","sync","account",account()));else ensureEngine();});
            if(!state.optBoolean("connected"))a.btn("Relay settings",false,this::configure);
        }
        if(!notice.isEmpty())a.ui.hint(notice);
        JSONArray ps=list("proposals"),rs=list("requests"),ss=list("sessions");
        if(ps.length()+rs.length()>0)a.ui.heading("Requests");
        for(int i=0;i<ps.length();i++){
            JSONObject p=ps.optJSONObject(i);if(!fresh(p))continue;
            a.ui.row("↗",origin(p),"Connection request",a.guarded(()->proposal(p)));
        }
        for(int i=0;i<rs.length();i++){
            JSONObject r=rs.optJSONObject(i);if(!fresh(r))continue;
            a.ui.row("↗",origin(r),"Transaction request",a.guarded(()->request(r)));
        }
        a.ui.heading("Connected dapps");
        if(ss.length()==0)a.ui.hint("No active sessions.");
        for(int i=0;i<ss.length();i++){
            JSONObject s=ss.optJSONObject(i);if(!fresh(s))continue;
            a.ui.row("◎",origin(s),"Manage connection",a.guarded(()->a.showSecure(new AlertDialog.Builder(a)
                .setTitle("Connected dapp").setMessage(origin(s)+"\n"+s.optString("account")+WalletNetwork.label("\nRobinhood Chain · 4663"))
                .setNegativeButton("Close",null).setPositiveButton("Disconnect",(d,w)->command(obj("op","disconnect","topic",s.optString("topic")))))));
        }
        a.nav("");
    }
    private void proposal(JSONObject selected){
        if(!interactive())return;
        String id=selected.optString("id"),own=account();
        DomainRisk.Rating safety=SiteSafety.check(a,origin(selected));
        if(DomainRisk.reject(safety)){
            command(obj("op","decline","id",id));a.message(DomainRisk.explain(safety));return;
        }
        if(own.isEmpty()){
            a.showSecure(new AlertDialog.Builder(a).setTitle("Connection request").setMessage(origin(selected)+WalletNetwork.label("\n\nSet up your Robinhood smart account before connecting."))
                .setNegativeButton("Decline",(d,w)->command(obj("op","decline","id",id))).setPositiveButton("Close",null));return;
        }
        JSONObject peer=selected.optJSONObject("peer");boolean verified=peer!=null&&peer.optBoolean("verified");
        String permission=selected.optJSONArray("methods")!=null&&selected.optJSONArray("methods").length()>0?
            "This dapp can see the account and request payments, swaps or token approvals. You review each request.":"This dapp can see the account address.";
        a.showSecure(new AlertDialog.Builder(a).setTitle("Connect this dapp?").setMessage(origin(selected)+"\n"+
            (verified?"Verified origin":"Dapp-reported origin")+WalletNetwork.label("\n\nRobinhood Chain · 4663\n")+own+"\n\n"+permission+"\n\n"+DomainRisk.explain(safety))
            .setNegativeButton("Decline",(d,w)->command(obj("op","decline","id",id)))
            .setPositiveButton("Connect",(d,w)->{
                final int generation=lockGeneration;
                a.job("Verifying smart account…",()->{a.attestDappAccount(own);return true;},ok->{
                    if(!interactive()||generation!=lockGeneration||!own.equalsIgnoreCase(account())||!fresh(entry("proposals",id,null))){
                        a.message("Connection request expired or wallet changed.");return;
                    }
                    command(obj("op","sync","account",own));command(obj("op","approve","account",own,"id",id));
                });
            }));
    }
    private void request(JSONObject r){
        if(!interactive()||!fresh(r))return;
        String topic=r.optString("topic"),id=r.optString("id"),origin=origin(r);String key=topic+":"+id;
        if(active.containsKey(key)){a.message("This request is already being reviewed.");return;}
        String own=account();
        if(own.isEmpty()||!own.equalsIgnoreCase(r.optString("account"))){a.message("This session belongs to another account.");return;}
        if(!"eth_sendTransaction".equals(r.optString("method"))||r.optJSONArray("params")==null)return;
        Answer reply=new Answer(topic,id,own,lockGeneration);active.put(key,reply);
        try{host.request(origin,"eth_sendTransaction",r.optJSONArray("params"),reply);}
        catch(RuntimeException e){reply.error(4100,"Unable to open the transaction review.");}
    }
    private final class Answer implements Reply {
        final String topic,id,account;final int generation;volatile boolean finished;
        Answer(String topic,String id,String account,int generation){this.topic=topic;this.id=id;this.account=account;this.generation=generation;}
        public boolean valid(){return !finished&&!closed&&!paused&&a.dappAvailable()&&generation==lockGeneration&&account.equalsIgnoreCase(WalletConnectHub.this.account())&&
            fresh(entry("requests",id,topic))&&fresh(entry("sessions",null,topic));}
        public void success(Object value){
            if(android.os.Looper.myLooper()!=android.os.Looper.getMainLooper()){a.runOnUiThread(()->success(value));return;}
            if(!valid()){error(4100,"Connection or transaction request expired.");return;}
            if(!(value instanceof String)||!((String)value).matches("0x[0-9a-fA-F]{64}")){error(-32603,"Missing payment transaction hash.");return;}
            finish(obj("op","answer","topic",topic,"id",id,"result",value));
        }
        public void error(int code,String message){
            if(android.os.Looper.myLooper()!=android.os.Looper.getMainLooper()){a.runOnUiThread(()->error(code,message));return;}
            finish(obj("op","answer","topic",topic,"id",id,"error",obj("code",code,"message",message)));}
        private void finish(JSONObject outgoing){if(finished)return;finished=true;active.remove(topic+":"+id);command(outgoing);}
    }
}
