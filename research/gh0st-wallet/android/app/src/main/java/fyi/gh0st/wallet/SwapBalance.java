package fyi.gh0st.wallet;

import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.math.BigInteger;
import java.util.concurrent.ExecutorService;

/** Each result belongs to the wallet, token and screen that requested it. */
final class SwapBalance {
    private final WalletActivity activity;
    private final OnlineWallet wallet;
    private final RobinhoodChain chain;
    private final ExecutorService reads;
    private final SwapPicker picker;
    private final EditText amount;
    private final TextView label;
    private final Button[] shortcuts=new Button[4];
    private final LinearLayout row;
    private int revision,editRevision;
    private boolean choosing;
    private int selected;
    private Runnable scheduled;

    SwapBalance(WalletActivity a,OnlineWallet wallet,RobinhoodChain chain,ExecutorService reads,SwapPicker picker,EditText amount,LinearLayout card){
        activity=a;this.wallet=wallet;this.chain=chain;this.reads=reads;this.picker=picker;this.amount=amount;
        label=a.ui.type("",13,WalletUi.QUIET,false);
        label.setPadding(0,a.ui.dp(5),0,a.ui.dp(5));label.setGravity(android.view.Gravity.CENTER_VERTICAL);
        card.addView(label);
        label.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        row=new LinearLayout(a);card.addView(row);
        amount.addTextChangedListener(new android.text.TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void afterTextChanged(android.text.Editable s){}
            public void onTextChanged(CharSequence s,int start,int before,int count){
                editRevision++;
                if(choosing||selected==0)return;
                selected=0;
                for(Button chip:shortcuts)activity.ui.balanceChip(chip,chip.isEnabled(),false);
            }
        });
        for(int i=0;i<shortcuts.length;i++){
            int percent=SwapAmounts.PRESETS[i];
            Button chip=a.ui.action(percent+"%",false,()->refresh(percent));
            chip.setTextSize(14);chip.setContentDescription("Use "+percent+" percent of available balance");
            shortcuts[i]=chip;
            LinearLayout.LayoutParams cell=new LinearLayout.LayoutParams(0,-2,1);
            if(i>0)cell.setMarginStart(a.ui.dp(4));
            row.addView(chip,cell);
        }
    }
    Runnable connect;
    void refresh(){refresh(0);}
    private void refresh(int percent){
        int id=++revision,editing=editRevision;
        if(percent==0)selected=0;
        if(scheduled!=null)label.removeCallbacks(scheduled);
        String account=wallet.dappAccount();
        for(Button chip:shortcuts)activity.ui.balanceChip(chip,false,false);
        label.setOnClickListener(null);
        if(account.isEmpty()){
            label.setText("Connect wallet to use percentages");
            label.setMinHeight(activity.ui.dp(48));
            label.setTextColor(WalletUi.INK);
            label.setPaintFlags(label.getPaintFlags()|android.graphics.Paint.UNDERLINE_TEXT_FLAG);
            label.setOnClickListener(v->{if(connect!=null)connect.run();});
            return;
        }
        label.setMinHeight(activity.ui.dp(32));
        label.setPaintFlags(label.getPaintFlags() & ~android.graphics.Paint.UNDERLINE_TEXT_FLAG);
        label.setTextColor(WalletUi.QUIET);
        String token;
        try{token=picker.swapAddress();}catch(IllegalArgumentException incomplete){label.setText("Choose a token to see your balance.");return;}
        String typed=amount.getText().toString();
        label.setText("Checking balance…");
        scheduled=()->{
            if(id!=revision||!label.isAttachedToWindow())return;
            reads.submit(()->{
                try{
                    boolean nativeEth=Payment.NATIVE.equals(token);
                    RobinhoodChain.Snapshot snapshot=chain.snapshot(account,null,nativeEth?null:token);
                    int decimals=nativeEth?18:snapshot.tokenDecimals;
                    Payment.check(decimals>=0&&decimals<=77,"Token decimals unavailable.");
                    BigInteger funds=nativeEth?snapshot.accountBalance:snapshot.tokenBalance;
                    if(nativeEth&&account.equalsIgnoreCase(activity.vault.feeAddress()))
                        funds=funds.subtract(RobinhoodChain.swapFeeCap(snapshot.gasPrice)).max(BigInteger.ZERO);
                    final BigInteger available=funds;
                    activity.runOnUiThread(()->{
                        if(id!=revision||!label.isAttachedToWindow()||!account.equals(wallet.dappAccount()))return;
                        label.setText("Available  "+SwapAmounts.decimal(available,decimals));
                        boolean currentEdit=editing==editRevision&&typed.contentEquals(amount.getText());
                        if(percent>0&&currentEdit&&SwapAmounts.part(available,percent).signum()>0)selected=percent;
                        for(int i=0;i<shortcuts.length;i++){
                            int p=SwapAmounts.PRESETS[i];
                            activity.ui.balanceChip(shortcuts[i],SwapAmounts.part(available,p).signum()>0,selected==p);
                        }
                        if(percent==0||!currentEdit)return;
                        BigInteger part=SwapAmounts.part(available,percent);
                        if(part.signum()==0){activity.message("The balance is too small for that percentage.");return;}
                        choosing=true;
                        try{amount.setText(SwapAmounts.decimal(part,decimals));amount.setSelection(amount.length());}
                        finally{choosing=false;}
                    });
                }catch(Exception failure){
                    activity.runOnUiThread(()->{
                        if(id!=revision||!label.isAttachedToWindow())return;
                        label.setText("Balance unavailable. Tap to retry.");
                        label.setOnClickListener(v->refresh());
                    });
                }
            });
        };
        label.setOnClickListener(null);
        label.postDelayed(scheduled,percent==0?150:0);
    }
}
