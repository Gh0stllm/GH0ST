package fyi.gh0st.wallet;

import android.content.Context;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.app.AlertDialog;
import android.widget.ArrayAdapter;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;

/** A chain-specific selector. Custom metadata is display-only and can never confer verified status. */
final class SwapPicker {
    private final WalletActivity a;
    private final RobinhoodChain chain;
    private final ExecutorService reads;
    private final Button button;
    private final EditText field;
    private final android.widget.LinearLayout addressInput;
    private final TextView detail;
    private final String side;
    private boolean nativeEth,setting;
    private int revision;
    private Runnable pending;
    Runnable onChange;
    private Future<?> read;

    SwapPicker(WalletActivity a,RobinhoodChain chain,ExecutorService reads,String side,String initial,android.widget.LinearLayout card){
        this.a=a;this.chain=chain;this.reads=reads;this.side=side;
        button=a.ui.swapSelector(card,side,this::menu);
        addressInput=new android.widget.LinearLayout(a);addressInput.setOrientation(android.widget.LinearLayout.VERTICAL);
        card.addView(addressInput);
        field=a.field(addressInput,"Contract address","");
        field.setHint("Paste a Robinhood contract address");
        field.setSelectAllOnFocus(true);
        field.setTextSize(14);
        detail=a.ui.type("",13,WalletUi.QUIET,false);
        detail.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        card.addView(detail);
        field.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){
                if(!setting){nativeEth=false;refresh();}
            }
            public void afterTextChanged(Editable e){}
        });
        select(initial);
    }
    String value(){return nativeEth?SwapTokens.NATIVE:field.getText().toString().trim();}
    String swapAddress(){
        if(nativeEth)return Payment.NATIVE;
        String token=Payment.address(value());
        Payment.check(!token.equals(Payment.NATIVE),"Enter a nonzero token contract.");return token;
    }
    void select(String value){
        nativeEth=SwapTokens.NATIVE.equals(value)||Payment.NATIVE.equals(value);
        setting=true;field.setText(nativeEth?"":value);setting=false;
        refresh();
    }
    private void menu(){
        LinearLayout sheet=new LinearLayout(a);
        sheet.setOrientation(LinearLayout.VERTICAL);
        sheet.setPadding(a.ui.dp(16),0,a.ui.dp(16),0);
        EditText search=new EditText(a);search.setSingleLine(true);
        search.setHint("Search tokens");search.setContentDescription("Search name, symbol or address");
        a.ui.styleTokenSearch(search);sheet.addView(search);
        // Leave space for the search and both dialog actions, including when text is enlarged.
        ListView list=new ListView(a){
            @Override protected void onMeasure(int widthSpec,int heightSpec){
                int screenHeight=a.getResources().getConfiguration().screenHeightDp;
                int cap=a.ui.dp(Math.min(320, Math.max(96, screenHeight/3)));
                int available=View.MeasureSpec.getMode(heightSpec)==View.MeasureSpec.UNSPECIFIED
                    ?cap:Math.min(cap,View.MeasureSpec.getSize(heightSpec));
                super.onMeasure(widthSpec,View.MeasureSpec.makeMeasureSpec(available,View.MeasureSpec.AT_MOST));
            }
        };
        list.setBackgroundColor(0xfffaf9f5);sheet.addView(list);
        TextView empty=a.ui.type("No matching tokens. You can paste a Robinhood contract address.",14,WalletUi.QUIET,false);
        sheet.addView(empty);list.setEmptyView(empty);
        java.util.List<SwapTokens.Asset> matches=new java.util.ArrayList<>();
        ArrayAdapter<String> labels=new ArrayAdapter<String>(a,android.R.layout.simple_list_item_1){
            @Override public View getView(int position,View recycled,android.view.ViewGroup parent){
                TextView item=(TextView)super.getView(position,recycled,parent);
                a.ui.styleTokenResult(item);return item;
            }
        };
        list.setAdapter(labels);
        Runnable filter=()->{
            String query=search.getText().toString().trim().toLowerCase(java.util.Locale.ROOT);
            labels.clear();matches.clear();
            for(SwapTokens.Asset asset:SwapTokens.ALL){
                if(!asset.label().toLowerCase(java.util.Locale.ROOT).contains(query)
                    &&!asset.address.toLowerCase(java.util.Locale.ROOT).startsWith(query))continue;
                labels.add(asset.label()+(asset.origin.startsWith("Bridged")?" (bridged)":""));matches.add(asset);
            }
            if(matches.isEmpty()&&query.matches("0x[0-9a-f]{40}"))labels.add("Use this token address");
        };
        search.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){filter.run();}
            public void afterTextChanged(Editable e){}
        });
        filter.run();
        AlertDialog picker=new AlertDialog.Builder(a).setTitle(side).setView(sheet)
            .setNegativeButton("Cancel",null).setNeutralButton("Paste address",(d,w)->{select("");field.requestFocus();
                ((InputMethodManager)a.getSystemService(Context.INPUT_METHOD_SERVICE)).showSoftInput(field,InputMethodManager.SHOW_IMPLICIT);
            }).create();
        list.setOnItemClickListener((parent,row,pos,id)->{
            String value=pos<matches.size()?matches.get(pos).address:search.getText().toString().trim();
            picker.dismiss();select(value);
        });
        sheet.setFocusableInTouchMode(true);sheet.requestFocus();
        picker.show();a.ui.styleTokenPicker(picker,sheet);
    }
    private void display(String label,String description){
        button.setText(label+"   ▾");button.setContentDescription(side+", "+label+", select token");detail.setText(description);detail.setVisibility(description.isEmpty()?View.GONE:View.VISIBLE);
    }
    private void refresh(){
        int version=++revision;
        if(onChange!=null)onChange.run();
        if(pending!=null)field.removeCallbacks(pending);
        if(read!=null)read.cancel(false);
        addressInput.setVisibility(nativeEth||SwapTokens.find(value())!=null?View.GONE:View.VISIBLE);
        if(nativeEth){display("ETH · Ether","");return;}
        String value=value();
        if(value.isEmpty()){display("Select token","Choose from the list or paste an address.");return;}
        String token;
        try{token=swapAddress();}catch(IllegalArgumentException bad){display("Custom token","Check the address length and checksum.");return;}
        SwapTokens.Asset known=SwapTokens.find(token);
        if(known!=null){display(known.label(),"");return;}
        display("Custom token","Reading token name on Robinhood…");
        pending=()->{
            if(version!=revision||!field.isAttachedToWindow())return;
            read=reads.submit(()->{
                String name="",message;
                try{
                    String[] id=chain.tokenIdentity(token);
                    name=id[0];
                    if(!id[1].isEmpty()&&!id[1].equals(name))name=name.isEmpty()?id[1]:name+" · "+id[1];
                    message=name.isEmpty()?"Contract returned no readable token name or symbol.":"Contract-reported name · unverified address";
                }catch(Exception failed){message="Token lookup unavailable. Check the address and connection.";}
                String title=name.isEmpty()?"Custom token":name,info=message;
                a.runOnUiThread(()->{if(version==revision&&field.isAttachedToWindow())display(title,info);});
            });
        };
        field.postDelayed(pending,250);
    }
}
