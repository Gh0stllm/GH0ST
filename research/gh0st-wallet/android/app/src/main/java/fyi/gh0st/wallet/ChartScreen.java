package fyi.gh0st.wallet;

import android.graphics.*;
import android.view.*;
import android.widget.*;
import java.math.BigDecimal;
import java.math.MathContext;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

final class ChartScreen {
    private static final int AMBER=0xfff6bd60, MOSS=0xff56c288, ROSE=0xffe98777, MUTED=0xffbbbbab;
    // A slow market feed must never lock navigation or queue behind a signing operation.
    private static final ThreadPoolExecutor NETWORK=new ThreadPoolExecutor(1,1,15,TimeUnit.SECONDS,new ArrayBlockingQueue<>(1),
        runnable->{Thread t=new Thread(runnable,"gh0st-market-read");t.setDaemon(true);return t;},new ThreadPoolExecutor.DiscardOldestPolicy());
    static { NETWORK.allowCoreThreadTimeOut(true); }
    static void open(WalletActivity a,String token,String label){load(a,ChartMarket.asset(token),label,ChartMarket.Range.DAY);}
    private static void load(WalletActivity a,String token,String name,ChartMarket.Range range){
        String title=token.equals(ChartMarket.WETH)?"Wrapped ETH":token.equals(ChartMarket.GH0ST)?"GH0ST":(name==null||name.isEmpty()?"Token":name);
        a.layout("chart",title+" chart");
        LinearLayout tabs=new LinearLayout(a);tabs.setOrientation(LinearLayout.HORIZONTAL);a.page.addView(tabs);
        for(ChartMarket.Range r:ChartMarket.Range.values()){
            Button b=a.ui.action(r.label,r==range,a.guarded(()->load(a,token,title,r)));
            b.setContentDescription("Show "+r.label+" price history");LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,1);
            lp.rightMargin=a.ui.dp(4);tabs.addView(b,lp);
        }
        TextView guide=a.ui.type("USD · Robinhood pool prices",14,WalletUi.QUIET,false);
        a.ui.gap(a.page,12);a.page.addView(guide);
        int view=a.viewToken;
        a.btn("Refresh chart",false,()->load(a,token,title,range));
        a.nav("Explore");
        a.ui.message("Loading market prices…",false);
        NETWORK.execute(()->{
            final ChartMarket.Series series;
            try{series=ChartMarket.load(token,range);}catch(Exception failure){
                a.runOnUiThread(()->{if(a.visible(view))a.ui.message(failure instanceof java.net.UnknownHostException||failure instanceof java.net.SocketTimeoutException
                    ?"Couldn’t reach the price service. Check your connection and refresh.":failure.getMessage(),true);});return;
            }
            a.runOnUiThread(()->{
            if(!a.visible(view))return;
            a.ui.message("",false);a.page.removeView(guide);
            int slot=a.page.indexOfChild(tabs)+1;
            LinearLayout content=new LinearLayout(a);content.setOrientation(LinearLayout.VERTICAL);a.page.addView(content,slot);
            ChartMarket.Candle last=series.bars.get(series.bars.size()-1);
            a.ui.gap(content,14);content.addView(a.ui.type("USD per "+title,13,WalletUi.QUIET,true));
            TextView price=a.ui.type(price(last.close),32,WalletUi.INK,true);content.addView(price);
            TextView data=a.ui.type("",13,WalletUi.QUIET,false);a.ui.gap(content,8);
            ChartView chart=new ChartView(a,series,(bar)->{
                price.setText(price(bar.close));
                data.setText(utc(bar.time)+" UTC  ·  "+series.range.step/3600+"h candle\nOpen "+price(bar.open)+"   High "+price(bar.high)+"\nLow "+price(bar.low)+"   Close "+price(bar.close));
            });content.addView(chart,new LinearLayout.LayoutParams(-1,a.ui.dp(217)));a.ui.gap(content,8);content.addView(data);
            chart.select(series.bars.size()-1);
            a.ui.line(content,"Pool",series.pool.name);
            a.ui.line(content,"Source","GeckoTerminal · "+series.bars.size()+" reported candles");
            a.ui.line(content,series.offline?"Last available update":"Updated",utc(series.fetchedAt)+" UTC");
            a.ui.line(content,"Token",token);a.ui.line(content,"Pool ID",series.pool.id);
            a.ui.gap(content,8);
            });
        });
    }
    static String price(double d){
        BigDecimal b=BigDecimal.valueOf(d).round(new MathContext(6)).stripTrailingZeros();
        return "$"+(d<1e-9||d>1e14?b.toEngineeringString():b.toPlainString());
    }
    static String utc(long sec){
        SimpleDateFormat format=new SimpleDateFormat("MMM d, HH:mm",Locale.US);format.setTimeZone(TimeZone.getTimeZone("UTC"));return format.format(new Date(sec*1000));
    }
    private interface Pick {void at(ChartMarket.Candle candle);}
    private static final class ChartView extends View {
        final ChartMarket.Series series;final Pick picked;final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        final double min,max;int index=-1;
        ChartView(WalletActivity a,ChartMarket.Series s,Pick p){super(a);series=s;picked=p;
            double lower=Double.MAX_VALUE,upper=0;
            for(ChartMarket.Candle c:s.bars){lower=Math.min(lower,c.low);upper=Math.max(upper,c.high);}
            double range=upper-lower;
            min=Math.max(0,lower-(range==0?lower*.02:range*.08));max=upper+(range==0?upper*.02:range*.08);
            setFocusable(true);setClickable(true);setContentDescription("Price candles. Swipe, or use left and right keys, to inspect prices.");}
        void select(int i){index=Math.min(Math.max(i,0),series.bars.size()-1);picked.at(series.bars.get(index));invalidate();}
        float dp(float v){return v*getResources().getDisplayMetrics().density;}
        float xx(long t){return (float)(dp(11)+(getWidth()-dp(22))*((t-series.start+series.range.step*.5)/(series.end-series.start)));}
        float yy(double value){return (float)(getHeight()-dp(29)-(getHeight()-dp(48))*((value-min)/(max-min)));}
        @Override public boolean performClick(){super.performClick();return true;}
        @Override public boolean onTouchEvent(MotionEvent e){
            if(e.getAction()==MotionEvent.ACTION_DOWN||e.getAction()==MotionEvent.ACTION_MOVE||e.getAction()==MotionEvent.ACTION_UP){
                int idx=0;float near=Float.MAX_VALUE;
                for(int i=0;i<series.bars.size();i++){float dist=Math.abs(xx(series.bars.get(i).time)-e.getX());if(dist<near){near=dist;idx=i;}}
                select(idx);
                if(e.getAction()==MotionEvent.ACTION_UP)performClick();
                return true;
            }return super.onTouchEvent(e);
        }
        @Override public boolean onKeyDown(int key,android.view.KeyEvent event){
            if(key==KeyEvent.KEYCODE_DPAD_RIGHT||key==KeyEvent.KEYCODE_DPAD_LEFT){select(index+(key==KeyEvent.KEYCODE_DPAD_RIGHT?1:-1));return true;}
            return super.onKeyDown(key,event);
        }
        @Override protected void onDraw(Canvas c){super.onDraw(c);
            paint.setColor(0xff191b17);c.drawRoundRect(0,0,getWidth(),getHeight(),dp(14),dp(14),paint);
            paint.setColor(0xff383d33);paint.setStrokeWidth(dp(1));for(int i=0;i<4;i++){float y=dp(19)+(getHeight()-dp(48))*i/3;c.drawLine(dp(10),y,getWidth()-dp(10),y,paint);}
            float half=Math.max(1,(getWidth()-dp(22))/series.range.limit*.30f);
            for(ChartMarket.Candle b:series.bars){float x=xx(b.time);paint.setColor(b.close>=b.open?MOSS:ROSE);paint.setStrokeWidth(dp(1));c.drawLine(x,yy(b.high),x,yy(b.low),paint);
                float a=yy(b.open),z=yy(b.close);c.drawRect(x-half,Math.min(a,z),x+half,Math.max(a,z)+dp(1),paint);}
            if(index>=0){float x=xx(series.bars.get(index).time);paint.setColor(AMBER);paint.setAlpha(150);c.drawLine(x,dp(11),x,getHeight()-dp(24),paint);paint.setAlpha(255);}
            paint.setColor(MUTED);paint.setTextSize(dp(11));paint.setTextAlign(Paint.Align.LEFT);c.drawText(utc(series.start),dp(10),getHeight()-dp(9),paint);
            paint.setTextAlign(Paint.Align.RIGHT);c.drawText(utc(series.end)+" UTC",getWidth()-dp(10),getHeight()-dp(9),paint);
        }
    }
}
