package fyi.gh0st.wallet;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Shared native surfaces for wallet balances, payment review and the device signer. */
final class WalletUi {
    static final int PAPER=0xfffffefa, INK=0xff202420, QUIET=0xff424b46, GOLD=0xfff7b74e;
    static final int IVORY=0xfff3f1e8, LINE=0xffe3e0d8, GREEN=0xff294f3c, ERROR=0xff8e3025;
    private static final int FILL=ViewGroup.LayoutParams.MATCH_PARENT, WRAP=ViewGroup.LayoutParams.WRAP_CONTENT;
    private final Activity activity;
    private LinearLayout shell;
    private TextView feedback;
    private ScrollView scroll;
    private FrameLayout viewport;
    private String previousTab;
    LinearLayout page;
    long homeArrival;

    private final Typeface regular,bold,mono;
    WalletUi(Activity activity){
        this.activity=activity;
        regular=Typeface.createFromAsset(activity.getAssets(),"fonts/space-grotesk.ttf");
        bold=new Typeface.Builder(activity.getAssets(),"fonts/space-grotesk.ttf")
            .setFontVariationSettings("'wght' 650").setWeight(650).build();
        mono=Typeface.createFromAsset(activity.getAssets(),"fonts/ibm-plex-mono.ttf");
    }

    int dp(int n){return Math.round(activity.getResources().getDisplayMetrics().density*n);}

    private GradientDrawable rounded(int color,int radius,int stroke){
        GradientDrawable bg=new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(radius));
        if(stroke!=0) bg.setStroke(dp(1),stroke);
        return bg;
    }

    private GradientDrawable lens(int radius,boolean gold){
        return new GlassLens(dp(radius),activity.getResources().getDisplayMetrics().density,
            gold?GlassLens.Finish.AMBER:GlassLens.Finish.CLEAR,shell);
    }

    private GradientDrawable smokedGlass(int radius){
        return new GlassLens(dp(radius),activity.getResources().getDisplayMetrics().density,GlassLens.Finish.SMOKE,shell);
    }

    private void followTouch(View control){
        control.setOnTouchListener((v,event)->{
            if(!android.animation.ValueAnimator.areAnimatorsEnabled())return false;
            android.graphics.drawable.Drawable face=v.getBackground();
            if(face instanceof RippleDrawable&&((RippleDrawable)face).getNumberOfLayers()>0)
                face=((RippleDrawable)face).getDrawable(0);
            if(face instanceof GlassLens){
                int action=event.getActionMasked();
                boolean released=action==android.view.MotionEvent.ACTION_UP||action==android.view.MotionEvent.ACTION_CANCEL;
                face.setHotspot(released?-1:event.getX(),released?-1:event.getY());
            }
            return false;
        });
    }

    private void enter(View view,int distance){
        if(!android.animation.ValueAnimator.areAnimatorsEnabled())return;
        view.setTranslationY(dp(distance));
        view.setAlpha(.84f);
        view.animate().alpha(1f).translationY(0f).setDuration(190)
            .setInterpolator(new android.view.animation.PathInterpolator(.2f,.72f,.2f,1f)).start();
    }

    void enterPage(){enter(page,8);}

    private void pad(View v,int h,int vpad){v.setPadding(dp(h),dp(vpad),dp(h),dp(vpad));}
    private LinearLayout group(boolean vertical){
        LinearLayout box=new LinearLayout(activity);
        box.setOrientation(vertical?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);
        if(!vertical) box.setGravity(Gravity.CENTER_VERTICAL);
        return box;
    }
    private LinearLayout.LayoutParams lp(int width,int height){return new LinearLayout.LayoutParams(width,height);}
    private LinearLayout.LayoutParams flex(){return new LinearLayout.LayoutParams(0,WRAP,1f);}
    void gap(LinearLayout box,int height){View v=new View(activity);box.addView(v,lp(1,dp(height)));}
    private void divider(LinearLayout box){View v=new View(activity);v.setBackgroundColor(LINE);box.addView(v,lp(FILL,dp(1)));}

    TextView type(String value,int sp,int color,boolean bold){
        TextView t=new TextView(activity);
        t.setText(value);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setIncludeFontPadding(false);
        t.setTypeface(bold?this.bold:regular);
        return t;
    }
    private TextView mono(String value,int size,int color){
        TextView t=type(value,size,color,false);
        t.setTypeface(mono);
        return t;
    }

    private ImageView logo(String description){
        ImageView iv=new ImageView(activity);
        iv.setImageResource(R.drawable.wallet_logo);
        iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
        iv.setContentDescription(description);
        if(description==null) iv.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return iv;
    }

    void begin(String title){
        shell=group(true);
        shell.setBackground(new WalletGlass());
        shell.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            return i;
        });
        activity.setContentView(shell);
        if(android.os.Build.VERSION.SDK_INT>=30){
            android.view.WindowInsetsController systemBars=activity.getWindow().getInsetsController();
            if(systemBars!=null){
                int darkIcons=android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                systemBars.setSystemBarsAppearance(darkIcons,darkIcons);
            }
        }
        LinearLayout header=group(false);
        pad(header,20,12);
        shell.addView(header,lp(FILL,WRAP));
        ImageView mark=logo(null);

        header.addView(mark,lp(dp(39),dp(39)));
        LinearLayout brand=group(true);
        brand.setPadding(dp(9),0,dp(8),0);
        TextView word=type("GH0ST",22,INK,true);
        word.setLetterSpacing(-.055f);
        brand.addView(word);
        TextView subtitle=type(activity.getString(R.string.wallet_subtitle),12,0xff705117,true);
        brand.addView(subtitle);
        header.addView(brand,flex());
        LinearLayout network=group(false);
        network.setBackground(lens(18,false));pad(network,9,5);
        View dot=new View(activity);dot.setBackground(rounded(0xff839d46,8,0));
        network.addView(dot,lp(dp(7),dp(7)));
        TextView chain=type(WalletNetwork.label("Robinhood"),13,INK,true);chain.setPadding(dp(5),0,0,0);network.addView(chain);
        network.measure(View.MeasureSpec.UNSPECIFIED,View.MeasureSpec.UNSPECIFIED);
        // Keep both the full name and the network legible at large system font sizes.
        int available=dp(activity.getResources().getConfiguration().screenWidthDp-40-39-17)-network.getMeasuredWidth();
        if(available>=Math.ceil(subtitle.getPaint().measureText(subtitle.getText().toString()))){
            header.addView(network,lp(WRAP,WRAP));
        }else{
            gap(brand,4);
            brand.addView(network,lp(WRAP,WRAP));
        }

        feedback=type("",14,INK,true);
        feedback.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        feedback.setVisibility(View.GONE);
        pad(feedback,20,8);
        shell.addView(feedback,lp(FILL,WRAP));
        scroll=new ScrollView(activity);
        scroll.setFillViewport(true);scroll.setVerticalScrollBarEnabled(false);
        viewport=new FrameLayout(activity);shell.addView(viewport,new LinearLayout.LayoutParams(FILL,0,1f));
        viewport.addView(scroll,new FrameLayout.LayoutParams(FILL,FILL));
        page=group(true);
        page.setFocusableInTouchMode(true);
        page.setPadding(dp(20),dp(7),dp(20),dp(20));
        scroll.addView(page,new ScrollView.LayoutParams(FILL,WRAP));
        if(!title.isEmpty()){
            TextView heading=type(title,30,INK,true);heading.setLetterSpacing(-.045f);heading.setAccessibilityHeading(true);
            page.addView(heading,lp(FILL,WRAP));gap(page,14);
        }
    }

    int scrollY(){return scroll==null?0:scroll.getScrollY();}
    void restoreScroll(int y){
        if(scroll==null||y<=0)return;
        final ScrollView target=scroll;
        target.post(()->target.scrollTo(0,y));
    }

    void message(String text,boolean error){
        feedback.setVisibility(text.isEmpty()?View.GONE:View.VISIBLE);
        feedback.setBackgroundColor(error?0xfff9eae3:IVORY);
        feedback.setTextColor(error?ERROR:INK);
        feedback.setText(text);
    }
    void heading(String title){
        gap(page,20);
        TextView heading=type(title,19,INK,true);
        heading.setLetterSpacing(-.035f);
        if(android.os.Build.VERSION.SDK_INT>=28)heading.setAccessibilityHeading(true);
        page.addView(heading);gap(page,4);
    }
    void hint(String value){
        TextView t=type(value,14,QUIET,false);t.setPadding(0,dp(8),0,dp(8));page.addView(t);
    }
    void signerCard(String paired){
        LinearLayout card=group(false);
        card.setBackground(smokedGlass(20));card.setClipToOutline(true);card.setMinimumHeight(dp(174));pad(card,14,11);
        page.addView(card,lp(FILL,WRAP));
        LinearLayout copy=group(true);copy.setPadding(dp(5),0,0,0);
        card.addView(copy,new LinearLayout.LayoutParams(0,WRAP,1.05f));
        TextView label=mono("OFFLINE SIGNER",11,0xffffdaa0);label.setLetterSpacing(.05f);copy.addView(label);
        gap(copy,8);TextView main=type("Main signer",30,Color.WHITE,true);main.setLetterSpacing(-.055f);copy.addView(main);
        gap(copy,24);copy.addView(type("Paired account",12,0xffcecbbf,false));
        gap(copy,3);copy.addView(mono(paired.isEmpty()?"Not paired":shortAddress(paired),13,0xffeeeadd));
        ImageView art=logo(null);
        card.addView(art,new LinearLayout.LayoutParams(0,dp(145),1f));
    }
    static String shortAddress(String a){
        if(TextUtils.isEmpty(a)||a.length()<13)return a==null?"":a;
        return a.substring(0,6)+"…"+a.substring(a.length()-4);
    }

    void welcomeCard(){
        FrameLayout hero=new EngravedCard();
        hero.setBackground(smokedGlass(26));hero.setClipToOutline(true);
        page.addView(hero,lp(FILL,WRAP));

        boolean stacked=activity.getResources().getConfiguration().fontScale>=1.45f;
        LinearLayout content=group(stacked);
        content.setGravity(stacked?Gravity.START:Gravity.CENTER_VERTICAL);
        pad(content,21,stacked?14:24);
        content.setMinimumHeight(dp(stacked?145:204));
        hero.addView(content,new FrameLayout.LayoutParams(FILL,WRAP));
        LinearLayout copy=group(true);
        content.addView(copy,stacked?lp(FILL,WRAP):new LinearLayout.LayoutParams(0,WRAP,1.23f));
        TextView title=type("Your wallet",34,Color.WHITE,true);
        title.setLetterSpacing(-.052f);title.setAccessibilityHeading(true);
        copy.addView(title);
        gap(copy,10);
        TextView subtitle=type("Your keys stay on this device.",15,0xffe6e6db,false);
        subtitle.setIncludeFontPadding(true);subtitle.setBreakStrategy(android.text.Layout.BREAK_STRATEGY_SIMPLE);
        copy.addView(subtitle,lp(FILL,WRAP));
        LandingLogo art=new LandingLogo(activity,homeArrival);
        art.setContentDescription(null);art.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        if(stacked){
            gap(content,5);
            content.addView(art,lp(dp(48),dp(48)));
        }else{
            content.addView(art,new LinearLayout.LayoutParams(0,dp(154),1f));
        }
        gap(page,9);
    }

    /** Fine engraved lines frame the original mark and stay behind the reading area. */
    private final class EngravedCard extends FrameLayout{
        private final Paint line=new Paint(Paint.ANTI_ALIAS_FLAG);
        EngravedCard(){super(activity);line.setStyle(Paint.Style.STROKE);}
        @Override protected void dispatchDraw(Canvas c){
            float w=getWidth(),h=getHeight();c.save();c.rotate(-28,w*.82f,h*.57f);
            line.setStrokeWidth(Math.max(1f,activity.getResources().getDisplayMetrics().density*.65f));
            for(int i=0;i<8;i++){
                float r=.29f+i*.067f;
                line.setColor(i==4?0x56eac690:0x24d5ceb9);
                c.drawOval(w*(.86f-r*.53f),h*(.52f-r),w*(.86f+r*.53f),h*(.52f+r),line);
            }
            c.restore();super.dispatchDraw(c);
        }
    }

    void amountCard(String title,String balance,String account,String detail){
        amountCard(title,balance,account,detail,false);
    }
    void amountCard(String title,String balance,String account,String detail,boolean animatedLogo){
        FrameLayout card=new FrameLayout(activity);
        card.setBackground(smokedGlass(23));card.setClipToOutline(true);
        page.addView(card,lp(FILL,WRAP));

        // Keep the original artwork at its native aspect, with empty space for the amount.
        LinearLayout artLayer=group(false);artLayer.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        card.addView(artLayer,new FrameLayout.LayoutParams(FILL,FILL));
        artLayer.addView(new View(activity),new LinearLayout.LayoutParams(0,1,1.35f));
        ImageView art=animatedLogo?new LandingLogo(activity,homeArrival):logo(null);
        art.setPadding(0,dp(9),dp(6),dp(9));
        artLayer.addView(art,new LinearLayout.LayoutParams(0,FILL,1f));

        LinearLayout foreground=group(true);foreground.setMinimumHeight(dp(190));pad(foreground,17,17);
        card.addView(foreground,new FrameLayout.LayoutParams(FILL,WRAP));
        TextView label=mono(title,11,0xffffdfa7);label.setLetterSpacing(.075f);foreground.addView(label);
        gap(foreground,7);
        LinearLayout valueLine=group(false);foreground.addView(valueLine,lp(FILL,WRAP));
        String value=TextUtils.isEmpty(balance)?"—":balance;
        boolean aggregate="TOTAL ETH".equals(title);
        TextView amount=type(value,value.length()>14?22:33,0xfffffbed,true);
        amount.setContentDescription(TextUtils.isEmpty(balance)||"—".equals(value)?"Ether balance unavailable":value);
        amount.setLetterSpacing(-.045f);amount.setBreakStrategy(android.text.Layout.BREAK_STRATEGY_SIMPLE);
        if(aggregate && value.length()>14){
            // Let a long ETH amount use the card width, below the artwork's brightest area.
            amount.setShadowLayer(dp(3),0,0,0xff28291f);
            valueLine.addView(amount,lp(FILL,WRAP));
        }else{
            valueLine.addView(amount,new LinearLayout.LayoutParams(0,WRAP,1.28f));
            valueLine.addView(new View(activity),new LinearLayout.LayoutParams(0,1,1f));
        }
        foreground.addView(new View(activity),new LinearLayout.LayoutParams(1,dp(18),1f));
        if(!TextUtils.isEmpty(account))foreground.addView(mono(shortAddress(account),13,0xfff2efdc));
        if(!TextUtils.isEmpty(detail)){
            gap(foreground,3);
            LinearLayout detailLine=group(false);foreground.addView(detailLine,lp(FILL,WRAP));
            TextView detailText=type(detail,12,0xffd6d0be,false);
            detailLine.addView(detailText,new LinearLayout.LayoutParams(0,WRAP,1.35f));
            detailLine.addView(new View(activity),new LinearLayout.LayoutParams(0,1,1f));
        }
    }

    void browserEntry(java.util.function.Consumer<String> visit){
        LinearLayout card=group(true);pad(card,16,15);card.setBackground(smokedGlass(19));page.addView(card,lp(FILL,WRAP));
        LinearLayout titleRow=group(false);card.addView(titleRow,lp(FILL,WRAP));
        TextView label=type("Dapp browser",20,PAPER,true);titleRow.addView(label,flex());
        titleRow.addView(new Symbol("Explore",GOLD),lp(dp(26),dp(26)));
        gap(card,12);
        LinearLayout bar=group(false);pad(bar,8,4);bar.setBackground(rounded(PAPER,12,0));card.addView(bar,lp(FILL,WRAP));
        android.widget.EditText url=new android.widget.EditText(activity);
        url.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);
        url.setSingleLine(true);url.setTypeface(mono);url.setTextSize(13);url.setTextColor(INK);url.setHintTextColor(QUIET);
        url.setHint("Enter website address");url.setContentDescription("Dapp website address");url.setBackgroundColor(Color.TRANSPARENT);
        url.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);url.setMinimumHeight(dp(48));bar.addView(url,flex());
        Runnable go=()->visit.accept(url.getText().toString().trim());
        Button open=action("Open",true,go);open.setMinWidth(dp(62));open.setMinimumWidth(dp(62));bar.addView(open,lp(WRAP,WRAP));
        url.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_GO);
        url.setOnEditorActionListener((v,action,e)->{if(action==android.view.inputmethod.EditorInfo.IME_ACTION_GO){go.run();return true;}return false;});
    }
    void walletActions(Runnable send,Runnable receive,Runnable swap,Runnable scan){
        gap(page,12);
        LinearLayout row=group(false);page.addView(row,lp(FILL,WRAP));
        walletAction(row,"Send",send,true);
        walletAction(row,"Receive",receive,false);
        walletAction(row,"Swap",swap,false);
        walletAction(row,"Scan",scan,false);
    }

    private void walletAction(LinearLayout row,String title,Runnable run,boolean primary){
        LinearLayout button=group(true);pad(button,4,9);button.setGravity(Gravity.CENTER);button.setMinimumHeight(dp(58));
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(0x201a160c),lens(28,primary),null));
        followTouch(button);button.setContentDescription(title);button.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        button.setFocusable(run!=null);button.setEnabled(run!=null);
        if(run!=null)button.setOnClickListener(v->run.run());else button.setAlpha(.48f);
        Symbol glyph=new Symbol(title,INK);button.addView(glyph,lp(dp(18),dp(18)));gap(button,3);
        TextView caption=type(title,13,INK,true);caption.setGravity(Gravity.CENTER);
        caption.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);button.addView(caption);
        LinearLayout.LayoutParams item=flex();if(row.getChildCount()>0)item.leftMargin=dp(7);
        row.addView(button,item);
    }

    void assetRow(String symbol,String name,String balance,Runnable open){
        LinearLayout row=listItem(open);
        View tile;
        if("ETH".equals(symbol)){tile=new EtherIcon();}
        else if("GH0ST".equalsIgnoreCase(symbol)){
            tile=logo(null);
        }else{
            TextView token=type(TextUtils.isEmpty(symbol)?"◇":symbol.substring(0,Math.min(3,symbol.length())),13,GREEN,true);
            token.setGravity(Gravity.CENTER);token.setBackground(rounded(0xffe4eadc,13,0));tile=token;
        }
        tile.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        row.addView(tile,lp(dp(41),dp(41)));
        LinearLayout copy=group(true);pad(copy,11,0);
        copy.addView(type(name,15,INK,true));gap(copy,2);copy.addView(type(symbol,12,QUIET,false));
        row.addView(copy,new LinearLayout.LayoutParams(0,WRAP,1f));
        TextView amount=type(TextUtils.isEmpty(balance)?"—":balance,15,INK,true);
        amount.setGravity(Gravity.END);amount.setBreakStrategy(android.text.Layout.BREAK_STRATEGY_SIMPLE);
        row.addView(amount,new LinearLayout.LayoutParams(0,WRAP,1f));
        page.addView(row,lp(FILL,WRAP));divider(page);
    }

    void accountBalanceRow(String title,String address,String balance,String status,Runnable select){
        LinearLayout row=listItem(select);row.setOrientation(LinearLayout.VERTICAL);
        pad(row,12,9);
        LinearLayout top=group(false);top.setGravity(Gravity.CENTER_VERTICAL);row.addView(top,lp(FILL,WRAP));
        top.addView(type(title,15,INK,true),flex());
        boolean active="Selected".equals(status);
        TextView action=type(select==null?status:status+"  ›",12,active?GREEN:INK,true);
        pad(action,9,3);action.setBackground(rounded(active?0xffe3ecd9:select!=null?0xffffe2a4:IVORY,12,0));
        top.addView(action,lp(WRAP,WRAP));
        gap(row,3);
        LinearLayout lower=group(false);lower.setGravity(Gravity.CENTER_VERTICAL);row.addView(lower,lp(FILL,WRAP));
        lower.addView(mono(shortAddress(address),12,QUIET),lp(WRAP,WRAP));
        TextView amount=type(balance,14,INK,true);amount.setGravity(Gravity.END);
        amount.setPadding(dp(8),0,0,0);amount.setBreakStrategy(android.text.Layout.BREAK_STRATEGY_SIMPLE);
        lower.addView(amount,flex());
        row.setContentDescription(title+". "+address+". "+("—".equals(balance)?"Balance unavailable":balance)+". "+status);
        if(android.os.Build.VERSION.SDK_INT>=28)row.setScreenReaderFocusable(true);
        page.addView(row,lp(FILL,WRAP));divider(page);
    }

    void activityRow(String title,String detail,String state,Runnable open){
        LinearLayout row=listItem(open);
        Symbol mark=new Symbol("Activity",QUIET);mark.setBackground(rounded(IVORY,12,0));
        row.addView(mark,lp(dp(38),dp(38)));
        LinearLayout copy=group(true);pad(copy,10,0);row.addView(copy,flex());
        copy.addView(type(title,15,INK,true));
        if(!TextUtils.isEmpty(detail)){gap(copy,3);copy.addView(type(detail,12,QUIET,false));}
        if(!TextUtils.isEmpty(state)){
            int color=QUIET,background=IVORY;
            if("Confirmed".equalsIgnoreCase(state)){color=GREEN;background=0xffedf3e8;}
            else if("Failed".equalsIgnoreCase(state)||"Reverted".equalsIgnoreCase(state)){color=ERROR;background=0xfffaece5;}
            else if("Pending".equalsIgnoreCase(state)){color=0xff715213;background=0xfffff0cc;}
            TextView status=type(state,12,color,true);status.setGravity(Gravity.CENTER);pad(status,8,4);
            status.setMaxWidth(dp(90));status.setBackground(rounded(background,12,0));row.addView(status);
        }
        page.addView(row,lp(FILL,WRAP));divider(page);
    }

    private LinearLayout listItem(Runnable open){
        LinearLayout row=group(false);row.setMinimumHeight(dp(63));pad(row,0,8);
        if(open!=null){
            row.setOnClickListener(v->open.run());row.setFocusable(true);
            row.setBackground(new RippleDrawable(ColorStateList.valueOf(0x1118130a),lens(12,false),null));
        }
        return row;
    }

    void addressCard(String label,String address,Runnable copy){
        LinearLayout card=group(true);pad(card,16,15);card.setBackground(lens(19,false));page.addView(card,lp(FILL,WRAP));
        card.addView(type(label,13,QUIET,true));gap(card,8);
        TextView value=mono(address,17,INK);value.setTextIsSelectable(true);
        value.setBreakStrategy(android.text.Layout.BREAK_STRATEGY_SIMPLE);card.addView(value,lp(FILL,WRAP));
        if(copy!=null){gap(card,10);Button b=action("Copy address",false,copy);b.setBackground(new RippleDrawable(
                ColorStateList.valueOf(0x1419140a),lens(12,false),null));card.addView(b,lp(FILL,WRAP));}
    }

    Button action(String title,boolean primary,Runnable run){
        Button b=new Button(activity);
        b.setAllCaps(false);b.setText(title);b.setTypeface(bold);
        b.setTextSize(15);b.setTextColor(INK);b.setMinHeight(dp(48));b.setMinimumHeight(dp(48));b.setStateListAnimator(null);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x201a160c),lens(28,primary),null));pad(b,9,11);
        followTouch(b);b.setOnClickListener(v->run.run());return b;
    }
    void balanceChip(Button chip,boolean enabled,boolean selected){
        chip.setEnabled(enabled);
        chip.setSelected(selected);
        chip.setTextColor(enabled?INK:0xff65706a);
        chip.setBackground(new RippleDrawable(ColorStateList.valueOf(0x201a160c),
            selected?lens(23,true):rounded(enabled?0xadfffdf7:0x65fffdf7,17,0x60ffffff),null));
        chip.setAlpha(1f);
    }
    void actionRow(Runnable prepare,Runnable review){
        gap(page,12);
        LinearLayout row=group(false);page.addView(row,lp(FILL,WRAP));
        row.addView(action("Prepare",true,prepare),flex());
        View spacer=new View(activity);row.addView(spacer,lp(dp(8),1));
        row.addView(action("Review request",false,review),flex());
    }
    Button button(String label,boolean primary,Runnable run){
        Button button=action(label,primary,run);
        gap(page,8);page.addView(button,lp(FILL,WRAP));return button;
    }
    void row(String symbol,String label,String sub,Runnable run){
        LinearLayout row=group(false);row.setMinimumHeight(dp(63));pad(row,8,9);
        row.setOnClickListener(v->run.run());row.setFocusable(true);
        row.setBackground(new RippleDrawable(ColorStateList.valueOf(0x151a221e),rounded(0x53fffef9,15,0),null));
        row.setContentDescription(label+". "+sub);
        View tile;
        if("protocol".equals(symbol))tile=logo(null);
        else if("ether".equals(symbol))tile=new EtherIcon();
        else{
            tile=new Symbol(symbol,"walletconnect".equals(symbol)?0xff2156a8:0xff514737);
            tile.setBackground(rounded("walletconnect".equals(symbol)?0xffe6efff:0xccfaf6ed,12,0));
        }
        tile.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        row.addView(tile,lp(dp(38),dp(38)));
        LinearLayout copy=group(true);pad(copy,11,0);row.addView(copy,flex());
        copy.addView(type(label,15,INK,true));gap(copy,3);copy.addView(type(sub,13,QUIET,false));
        row.addView(new Symbol("chevron",QUIET),lp(dp(22),dp(22)));
        LinearLayout.LayoutParams space=lp(FILL,WRAP);space.topMargin=dp(4);
        page.addView(row,space);
    }
    void nav(String selected,String[] titles,Runnable[] actions){
        FrameLayout dock=new FrameLayout(activity);
        dock.setBackground(lens(36,false));dock.setElevation(dp(6));dock.setOutlineSpotShadowColor(0xff565952);
        dock.setClickable(true);dock.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        FrameLayout.LayoutParams floating=new FrameLayout.LayoutParams(FILL,WRAP,Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
        floating.setMargins(dp(14),0,dp(14),dp(8));viewport.addView(dock,floating);
        ScrollView contentScroll=scroll;
        dock.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            int reserved=b-t+dp(14);
            FrameLayout.LayoutParams space=(FrameLayout.LayoutParams)contentScroll.getLayoutParams();
            if(space.bottomMargin!=reserved){space.bottomMargin=reserved;contentScroll.setLayoutParams(space);}
        });
        LinearLayout nav=group(false);pad(nav,4,4);
        java.util.List<String> tabs=java.util.Arrays.asList(titles);
        int to=tabs.indexOf(selected),from=tabs.indexOf(previousTab);
        previousTab=selected;
        if(to>=0){
            View selection=new View(activity);
            selection.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            selection.setBackground(rounded(0xcffff5de,28,0x9affffff));
            dock.addView(selection,new FrameLayout.LayoutParams(1,1));
            nav.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
                View target=nav.getChildAt(to);if(target==null||target.getWidth()==0)return;
                FrameLayout.LayoutParams params=(FrameLayout.LayoutParams)selection.getLayoutParams();
                if(params.width==target.getWidth()&&params.height==target.getHeight()&&r-l==or-ol)return;
                params.width=target.getWidth();params.height=target.getHeight();params.topMargin=target.getTop();
                selection.setLayoutParams(params);
                boolean slide=or==ol&&from>=0&&from!=to&&android.animation.ValueAnimator.areAnimatorsEnabled();
                selection.setTranslationX(slide?nav.getChildAt(from).getLeft():target.getLeft());
                if(slide)selection.animate().translationX(target.getLeft()).setDuration(225)
                    .setInterpolator(new android.view.animation.PathInterpolator(.18f,.83f,.21f,1f)).start();
            });
        }
        dock.addView(nav,new FrameLayout.LayoutParams(FILL,WRAP));
        for(int i=0;i<titles.length;i++){
            boolean active=titles[i].equals(selected);
            LinearLayout item=group(true);item.setGravity(Gravity.CENTER);item.setMinimumHeight(dp(49));
            final Runnable action=actions[i];item.setOnClickListener(v->action.run());item.setFocusable(true);
            item.setSelected(active);item.setContentDescription(titles[i]);
            View icon=new Symbol(titles[i],active?0xff6d4209:QUIET);

            item.addView(icon,lp(dp(38),dp(21)));gap(item,2);
            TextView caption=type(titles[i],12,active?INK:QUIET,active);caption.setGravity(Gravity.CENTER);
            caption.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);item.addView(caption);nav.addView(item,flex());
        }
    }
    void line(LinearLayout container,String label,String value){
        android.content.res.Configuration cfg=activity.getResources().getConfiguration();
        TextView caption=type(label,14,QUIET,false);
        TextView data=type(value,15,INK,true);
        boolean machine=value.startsWith("0x")||value.matches("[0-9]{15,}");
        if(machine){data.setTypeface(mono);data.setTextSize(13);}
        int available=container.getWidth()>dp(48)?container.getWidth()-container.getPaddingLeft()-container.getPaddingRight()
            :dp(cfg.screenWidthDp-40);
        boolean stack=cfg.fontScale>=1.3f||machine
            ||caption.getPaint().measureText(label)+data.getPaint().measureText(value)+dp(22)>available;
        LinearLayout row=group(stack);row.setGravity(Gravity.TOP);pad(row,0,11);
        row.addView(caption,stack?lp(FILL,WRAP):lp(WRAP,WRAP));
        if(stack)gap(row,5);
        else row.addView(new View(activity),lp(dp(12),1));
        data.setGravity(stack?Gravity.START:Gravity.END);
        data.setTextIsSelectable(true);data.setBreakStrategy(android.text.Layout.BREAK_STRATEGY_SIMPLE);
        row.addView(data,stack?lp(FILL,WRAP):flex());
        container.addView(row,lp(FILL,WRAP));divider(container);
    }
    void valueCard(Payment p){
        boolean nativeCoin=Payment.NATIVE.equals(p.token);
        LinearLayout box=group(false);box.setBackground(lens(18,false));pad(box,14,15);page.addView(box,lp(FILL,WRAP));
        View badge;
        if(nativeCoin)badge=new EtherIcon();else{
            TextView token=type("T",21,0xff66512d,true);token.setGravity(Gravity.CENTER);badge=token;
            badge.setBackground(rounded(0xffebe1c9,25,0));
        }
        badge.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        box.addView(badge,lp(dp(44),dp(44)));
        LinearLayout amountBox=group(true);amountBox.setPadding(dp(12),0,0,0);box.addView(amountBox,flex());
        amountBox.addView(type("You send",13,QUIET,true));gap(amountBox,3);
        String value=p.quantity();
        TextView amount=type(value,value.length()<=15?29:18,INK,true);
        amount.setLetterSpacing(-.035f);amount.setTextIsSelectable(true);amountBox.addView(amount);
    }
    void note(String label,String content){
        gap(page,8);LinearLayout box=group(true);box.setBackground(rounded(0xfff1f5ee,12,0xffd5e0d3));pad(box,12,11);
        box.addView(type(label,14,GREEN,true));gap(box,3);box.addView(type(content,13,QUIET,false));page.addView(box,lp(FILL,WRAP));
    }
    android.widget.EditText swapAmount(LinearLayout card,String initial){
        android.widget.EditText amount=new android.widget.EditText(activity);
        amount.setId(View.generateViewId());amount.setSingleLine(true);
        amount.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        amount.setInputType(android.text.InputType.TYPE_CLASS_NUMBER|android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL);
        amount.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        amount.setText(initial);amount.setHint("0.00");amount.setContentDescription("Amount you pay");
        amount.setTypeface(bold);amount.setTextSize(31);amount.setLetterSpacing(-.025f);
        amount.setTextColor(INK);amount.setHintTextColor(0xff68746c);
        amount.setMinimumHeight(dp(52));amount.setSelectAllOnFocus(false);
        android.graphics.drawable.StateListDrawable state=new android.graphics.drawable.StateListDrawable();
        state.addState(new int[]{android.R.attr.state_focused},rounded(0xe8fffef8,12,0xff806222));
        state.addState(new int[0],rounded(0x88fffef8,12,0x80ffffff));
        amount.setBackground(state);pad(amount,10,5);
        LinearLayout.LayoutParams place=lp(FILL,WRAP);place.topMargin=dp(7);card.addView(amount,place);
        return amount;
    }

    Button switchSwapTokens(){
        LinearLayout row=group(false);row.setGravity(Gravity.CENTER);
        Button button=action("⇅",false,()->{});
        button.setContentDescription("Switch tokens");button.setTextSize(20);
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(0x16171712),lens(24,false),null));
        pad(button,0,0);row.addView(button,lp(dp(48),dp(48)));
        page.addView(row,lp(FILL,WRAP));return button;
    }
    Button swapSelector(LinearLayout card,String label,Runnable open){
        LinearLayout header=group(false);
        TextView title=type(label,14,QUIET,true);
        boolean stacked=activity.getResources().getConfiguration().fontScale>=1.35f;
        if(stacked)header.setOrientation(LinearLayout.VERTICAL);
        header.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        header.addView(title,stacked?lp(FILL,WRAP):new LinearLayout.LayoutParams(0,WRAP,.7f));
        if(stacked)gap(header,7);
        Button token=action("Select token",false,open);
        token.setSingleLine(false);
        token.setBackground(new RippleDrawable(ColorStateList.valueOf(0x16171712),lens(24,false),null));
        header.addView(token,stacked?lp(FILL,WRAP):new LinearLayout.LayoutParams(0,WRAP,1.3f));
        card.addView(header);
        return token;
    }
    void styleTokenSearch(android.widget.EditText search){
        search.setTypeface(regular);search.setTextSize(16);search.setTextColor(INK);search.setHintTextColor(QUIET);
        search.setMinimumHeight(dp(48));search.setBackground(rounded(0xfffffdf7,14,LINE));pad(search,13,8);
    }

    void styleTokenResult(TextView item){
        item.setTypeface(regular);item.setTextColor(INK);item.setTextSize(16);
        item.setMinHeight(dp(52));item.setSingleLine(false);pad(item,12,10);
    }
    void styleTokenPicker(android.app.AlertDialog dialog,View content){
        android.view.Window window=dialog.getWindow();
        if(window!=null){
            GradientDrawable surface=new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{Color.WHITE,0xfff9f5eb,0xffeff3ef});
            surface.setCornerRadius(dp(24));surface.setStroke(dp(1),Color.WHITE);
            window.setBackgroundDrawable(new android.graphics.drawable.InsetDrawable(surface,dp(7)));
            boolean blur=android.os.Build.VERSION.SDK_INT>=31&&activity.getWindowManager().isCrossWindowBlurEnabled();
            if(blur){
                surface.setColors(new int[]{0xfbffffff,0xfcf7f5ef,0xfcf0f4f2});
                window.setBackgroundBlurRadius(dp(24));
            }
            window.setDimAmount(blur?.2f:.34f);
        }
        enter(content,5);
    }

    void swapEstimate(String amount){
        LinearLayout card=group(true);
        GradientDrawable surface=smokedGlass(21);
        pad(card,19,19);card.setBackground(surface);page.addView(card,lp(FILL,WRAP));
        card.addView(type("You receive · estimated",13,0xfff4dfb7,true));gap(card,4);
        TextView value=type(amount,amount.length()>23?21:27,Color.WHITE,true);
        value.setBreakStrategy(android.text.Layout.BREAK_STRATEGY_SIMPLE);
        value.setLetterSpacing(-.025f);value.setTextIsSelectable(true);card.addView(value);
    }
    LinearLayout swapCard(){
        LinearLayout card=group(true);
        card.setBackground(lens(21,false));card.setElevation(dp(4));card.setOutlineSpotShadowColor(0xff84725b);
        pad(card,15,13);
        page.addView(card,lp(FILL,WRAP));
        return card;
    }
    LinearLayout details(){return details("Transaction details");}
    LinearLayout details(String label){return details(page,label);}
    LinearLayout details(LinearLayout parent,String label){
        LinearLayout content=group(true);
        Button toggle=action("+  "+label,false,()->{});
        toggle.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        toggle.setOnClickListener(v->{boolean show=content.getVisibility()!=View.VISIBLE;
            toggle.setText((show?"−  ":"+  ")+label);
            content.animate().cancel();content.setAlpha(1f);content.setTranslationY(0);
            content.setVisibility(show?View.VISIBLE:View.GONE);
            if(show)enter(content,4);});
        gap(parent,8);parent.addView(toggle,lp(FILL,WRAP));content.setVisibility(View.GONE);parent.addView(content,lp(FILL,WRAP));return content;
    }
    private final class EtherIcon extends View {
        private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        EtherIcon(){super(activity);}
        private void tri(Canvas c,int color,float... v){
            Path path=new Path();path.moveTo(v[0],v[1]);path.lineTo(v[2],v[3]);path.lineTo(v[4],v[5]);path.close();
            paint.setColor(color);c.drawPath(path,paint);
        }
        @Override protected void onDraw(Canvas c){
            float scale=Math.min(getWidth(),getHeight())/48f;c.save();c.scale(scale,scale);
            paint.setColor(0xffebe1c9);c.drawCircle(24,24,24,paint);
            tri(c,0xffac8447,24,6,14,24,24,30);tri(c,0xff70522f,24,6,34,24,24,30);
            tri(c,0xffa37d40,14,27,24,33,24,42);tri(c,0xff624b2e,34,27,24,33,24,42);
            c.restore();
        }
    }

    private final class Symbol extends View {
        private final String name;
        private final Paint stroke=new Paint(Paint.ANTI_ALIAS_FLAG);
        Symbol(String name,int color){super(activity);this.name=name;stroke.setColor(color);
            stroke.setStyle(Paint.Style.STROKE);stroke.setStrokeWidth(1.7f);
            stroke.setStrokeCap(Paint.Cap.ROUND);stroke.setStrokeJoin(Paint.Join.ROUND);
            setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);}
        private void path(Canvas canvas,float... xy){
            Path shape=new Path();shape.moveTo(xy[0],xy[1]);
            for(int i=2;i<xy.length;i+=2)shape.lineTo(xy[i],xy[i+1]);canvas.drawPath(shape,stroke);
        }
        @Override protected void onDraw(Canvas canvas){
            super.onDraw(canvas);
            int side=Math.min(Math.min(getWidth(),getHeight()),dp(21));float s=side/24f;
            canvas.save();canvas.translate((getWidth()-side)/2f,(getHeight()-side)/2f);canvas.scale(s,s);
            switch(name.toLowerCase(java.util.Locale.ROOT)){
                case "send":path(canvas,5,19,19,5);path(canvas,8,5,19,5,19,16);break;
                case "swap":path(canvas,3,8,20,8,16,4);path(canvas,21,16,4,16,8,20);break;
                case "scan":
                    path(canvas,3,9,3,3,9,3);path(canvas,15,3,21,3,21,9);
                    path(canvas,21,15,21,21,15,21);path(canvas,9,21,3,21,3,15);path(canvas,6,12,18,12);break;
                case "walletconnect":path(canvas,2,11,7,16,12,11,17,16,22,11);
                    canvas.drawArc(4,5,20,20,217,106,false,stroke);break;
                case "chart":path(canvas,3,4,3,20,21,20);path(canvas,6,15,11,10,14,12,21,5);break;
                case "explore":canvas.drawCircle(12,12,9,stroke);path(canvas,16,8,13,13,8,16,11,11,16,8);break;
                case "receive":path(canvas,19,5,5,19);path(canvas,5,8,5,19,16,19);break;
                case "settings":
                    path(canvas,3,7,8,7);path(canvas,14,7,21,7);canvas.drawCircle(11,7,3,stroke);
                    path(canvas,3,17,12,17);path(canvas,18,17,21,17);canvas.drawCircle(15,17,3,stroke);break;
                case "◎":{Path eye=new Path();eye.moveTo(2,12);eye.cubicTo(7,3,17,3,22,12);
                    eye.cubicTo(17,21,7,21,2,12);canvas.drawPath(eye,stroke);canvas.drawCircle(12,12,2.8f,stroke);break;}
                case "chevron":path(canvas,9,6,15,12,9,18);break;
                case "+":path(canvas,5,12,19,12);path(canvas,12,5,12,19);break;
                case "↻":canvas.drawArc(4,4,20,20,-60,290,false,stroke);path(canvas,18,3,18,8,13,8);break;
                case "◇":path(canvas,12,3,21,12,12,21,3,12,12,3);break;
                case "↩":path(canvas,9,5,3,11,9,17);path(canvas,3,11,15,11,20,16,20,20);break;
                case "↗":path(canvas,5,19,19,5);path(canvas,8,5,19,5,19,16);break;
                case "keys":case "key":canvas.drawCircle(8,9,4.5f,stroke);path(canvas,11,12,18.5f,19.5f,21,17,18,14);break;
                case "requests":canvas.drawRoundRect(5,3,19,21,2,2,stroke);path(canvas,8,8,16,8);path(canvas,8,12,16,12);path(canvas,8,16,13,16);break;
                case "activity":case "history":canvas.drawCircle(12,12,8.5f,stroke);path(canvas,12,7,12,12,16,14);break;
                default:canvas.drawRoundRect(3,6,21,19,2.5f,2.5f,stroke);path(canvas,4,6,17,3,17,6);canvas.drawRoundRect(15,10,21,15,1.5f,1.5f,stroke);break;
            }
            canvas.restore();
        }
    }
}
