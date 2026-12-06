package fyi.gh0st.wallet;

import android.os.SystemClock;
import android.view.View;
import android.widget.ArrayAdapter;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.Spinner;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/** Read-only, offline post-quantum checks alongside the wallet's normal signed action flows. */
final class QuantumScreen {
    static void open(WalletActivity a){
        try{
            JSONObject index=inventory(a);JSONArray groups=index.getJSONArray("parameters");
            a.layout("quantum","Post-quantum verification");
            a.ui.hint("Check a signed GH0ST payment or run public NIST reference cases on this device.");
            a.btn("Verify a GH0ST payment",true,()->PaymentProofScreen.open(a));
            a.ui.heading("Offline self-tests");
            String[] choices=new String[groups.length()];int defaultChoice=0;
            for(int i=0;i<groups.length();i++){
                JSONObject g=groups.getJSONObject(i);
                choices[i]=g.getString("name")+" · "+g.getInt("cases")+" cases";
                if(g.getString("name").equals("SLH-DSA-SHA2-128s"))defaultChoice=i;
            }
            a.ui.line(a.page,"Wallet signing algorithm","SLH-DSA-SHA2-128s");
            a.ui.line(a.page,"On this phone",String.format(Locale.US,"%,d cases · %d parameter sets",index.getInt("cases"),groups.length()));
            a.ui.line(a.page,"Public test data",String.format(Locale.US,"%.1f MiB",index.getLong("binaryBytes")/1048576d));
            a.ui.hint("Each parameter set includes a valid and invalid public signature for all three signing interfaces. You can cancel a run at any time.");
            Spinner selector=new Spinner(a);
            selector.setContentDescription("Signature parameter set");
            selector.setAdapter(new ArrayAdapter<>(a,android.R.layout.simple_spinner_dropdown_item,choices));
            selector.setSelection(defaultChoice);selector.setMinimumHeight(a.ui.dp(48));a.page.addView(selector);
            a.btn("Run selected tests",true,()->start(a,index,selector.getSelectedItemPosition()));
            a.btn("Run all 72 self-tests",false,()->start(a,index,-1));
            a.btn("Test data and scope",false,()->sources(a,index));a.nav("Explore");
        }catch(Exception e){a.fail(e);}
    }
    private static JSONObject inventory(WalletActivity a)throws Exception{
        try(InputStream in=a.getAssets().open("quantum/index.json")){
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            byte[] block=new byte[2048];int len;
            while((len=in.read(block))!=-1){
                Payment.check(out.size()+len<=32768,"Invalid catalogue size.");out.write(block,0,len);
            }
            JSONObject index=new JSONObject(new String(out.toByteArray(),StandardCharsets.UTF_8));
            Payment.check(index.getInt("schema")==1&&"offline-sample".equals(index.getString("profile"))&&index.getInt("cases")==72&&index.getJSONArray("parameters").length()==QuantumVectors.NAMES.length,"Invalid reference catalogue.");
            return index;
        }
    }
    private static void sources(WalletActivity a,JSONObject index)throws Exception{
        a.layout("quantum-sources","Test data and scope");
        a.ui.hint("The catalogue uses NIST ACVP-Server public FIPS 205 examples. Passing checks means this verifier matched the listed outcomes. Formal certification requires separate validation.");
        a.ui.line(a.page,"Development catalogue",String.format(Locale.US,"%,d reference cases",index.getInt("fullCases")));
        a.ui.line(a.page,"Included on this phone",String.valueOf(index.getInt("cases")));
        a.ui.line(a.page,"Expected valid",String.valueOf(index.getInt("positive")));
        a.ui.line(a.page,"Expected invalid",String.valueOf(index.getInt("cases")-index.getInt("positive")));
        JSONArray sources=index.getJSONArray("sources");
        for(int i=0;i<sources.length();i++){
            JSONObject source=sources.getJSONObject(i);
            String kind=source.getString("mode").equals("sigVer")?"Verification cases":"Published signing examples";
            a.ui.line(a.page,kind,source.getInt("included")+" · "+source.getString("release").substring(0,12));
        }
        a.ui.hint("Signing examples are checked using their published public keys. The app stores only public verification inputs, expected outcomes and their NIST case numbers. Each parameter file is hash-checked as it is read.");
        a.btn("Back to verification",false,()->open(a));a.nav("Explore");
    }
    private static void start(WalletActivity a,JSONObject index,int selected)throws Exception{
        JSONArray groups=index.getJSONArray("parameters");
        List<JSONObject> tests=new ArrayList<>();int count=0;
        for(int i=0;i<groups.length();i++)if(selected==-1||selected==i){
            JSONObject group=groups.getJSONObject(i);tests.add(group);count+=group.getInt("cases");
        }
        final int target=count;
        a.layout("quantum-run","Running reference tests");
        a.ui.hint("Verifying public signatures offline. Leaving this screen stops the run.");
        LinearLayout page=a.page;int token=a.viewToken;
        TextView progress=a.ui.type("Starting…",15,WalletUi.INK,true);page.addView(progress);
        ProgressBar bar=new ProgressBar(a,null,android.R.attr.progressBarStyleHorizontal);bar.setMax(target);page.addView(bar);
        AtomicBoolean cancel=new AtomicBoolean();
        page.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(View v){}
            public void onViewDetachedFromWindow(View v){cancel.set(true);}
        });
        a.btn("Cancel run",false,()->{cancel.set(true);open(a);});
        Thread worker=new Thread(()->{
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
            QuantumVectors.Stats total=new QuantumVectors.Stats();long start=SystemClock.elapsedRealtime();
            try{
                long[] lastUpdate={0};
                for(JSONObject group:tests){
                    String name=group.getString("name"),asset=group.getString("file");final int completed=total.done;
                    Payment.check(asset.matches("(sha2|shake)-(128|192|256)[sf]\\.bin"),"Invalid reference asset.");
                    QuantumVectors.Stats next=QuantumVectors.run(a.getAssets().open("quantum/"+asset),group,(n,limit)->{
                        if(cancel.get()||Thread.currentThread().isInterrupted())throw new InterruptedException();
                        long now=SystemClock.elapsedRealtime();
                        if(n==limit||now-lastUpdate[0]>=200){
                            lastUpdate[0]=now;final int done=completed+n;
                            a.runOnUiThread(()->{if(!cancel.get()&&a.visible(token)){
                                bar.setProgress(done);progress.setText(name+"\n"+done+" / "+target);
                            }});
                        }
                    });
                    total.add(next);
                }
                long elapsed=SystemClock.elapsedRealtime()-start;
                a.runOnUiThread(()->{if(!cancel.get()&&a.visible(token))result(a,total,elapsed);});
            }catch(InterruptedException cancelled){Thread.currentThread().interrupt();}
            catch(Exception e){a.runOnUiThread(()->{if(!cancel.get()&&a.visible(token)){open(a);a.fail(e);}});}
        },"gh0st-public-signature-check");
        worker.setDaemon(true);worker.start();
    }
    private static void result(WalletActivity a,QuantumVectors.Stats s,long elapsed){
        a.layout("quantum-result",s.mismatches==0?"Reference tests passed":"Reference mismatch");
        a.ui.line(a.page,"Matched expected result",(s.done-s.mismatches)+" of "+s.done);
        a.ui.line(a.page,"Expected valid",String.valueOf(s.positive));a.ui.line(a.page,"Expected invalid",String.valueOf(s.negative));
        a.ui.line(a.page,"Elapsed",String.format(Locale.US,"%.2f s",elapsed/1000d));
        if(s.mismatches>0)a.ui.note("First mismatching case",s.first);
        a.btn("Back to verification",true,()->open(a));a.nav("Explore");
    }
    private QuantumScreen(){}
}
