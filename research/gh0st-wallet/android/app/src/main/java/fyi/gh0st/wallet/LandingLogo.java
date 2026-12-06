package fyi.gh0st.wallet;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.BitmapShader;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.ComposeShader;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.PorterDuff;
import android.graphics.Shader;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.drawable.BitmapDrawable;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.SystemClock;
import android.view.Surface;
import android.view.WindowManager;
import android.widget.ImageView;

/** Light travels across the original dots. Only the two eye patches change shape. */
final class LandingLogo extends ImageView implements SensorEventListener {
    private static final Rect LEFT=new Rect(217,221,249,241), RIGHT=new Rect(271,221,299,241);
    private static final long INTRO_END=1360, IDLE_START=9400, PERIOD=11200, WINK_MS=300;
    private static Bitmap still,faceless,illuminated;
    private final long arrival;
    private final Paint shine=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
    private final Matrix lightPosition=new Matrix();
    private LinearGradient band;
    private final Runnable wake=this::invalidate;
    private final RectF destination=new RectF();
    private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
    private final SensorManager sensors;
    private final Sensor tilt;
    private boolean active,calibrated;
    private float originX,originY,dx,dy;


    LandingLogo(Context context,long arrival){
        super(context);this.arrival=arrival;
        if(still==null){
            still=((BitmapDrawable)context.getDrawable(R.drawable.wallet_logo)).getBitmap();
            faceless=still.copy(Bitmap.Config.ARGB_8888,true);
            Canvas mask=new Canvas(faceless);
            Paint clear=new Paint();
            clear.setXfermode(new android.graphics.PorterDuffXfermode(PorterDuff.Mode.CLEAR));
            mask.drawRect(LEFT,clear);mask.drawRect(RIGHT,clear);
        }
        setImageBitmap(still);setScaleType(ScaleType.FIT_CENTER);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        sensors=(SensorManager)context.getSystemService(Context.SENSOR_SERVICE);
        tilt=sensors==null?null:sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
    }
    @Override protected void onAttachedToWindow(){super.onAttachedToWindow();sync();}
    @Override protected void onDetachedFromWindow(){setActive(false);super.onDetachedFromWindow();}
    @Override public void onVisibilityAggregated(boolean visible){super.onVisibilityAggregated(visible);if(visible)sync();else setActive(false);}
    @Override public void onWindowFocusChanged(boolean focused){super.onWindowFocusChanged(focused);sync();}
    private void sync(){
        setActive(isAttachedToWindow()&&hasWindowFocus()&&isShown()&&getWindowVisibility()==VISIBLE&&ValueAnimator.areAnimatorsEnabled());
    }
    private void setActive(boolean enabled){
        if(enabled==active)return;
        active=enabled;calibrated=false;dx=0;dy=0;
        if(enabled){
            if(tilt!=null)sensors.registerListener(this,tilt,SensorManager.SENSOR_DELAY_UI);

        }else{
            if(sensors!=null)sensors.unregisterListener(this);
            removeCallbacks(wake);
        }
        invalidate();
    }
    @Override public void onSensorChanged(SensorEvent event){
        if(!active)return;
        if(!ValueAnimator.areAnimatorsEnabled()){setActive(false);return;}
        float x=event.values[0],y=event.values[1];
        switch(((WindowManager)getContext().getSystemService(Context.WINDOW_SERVICE)).getDefaultDisplay().getRotation()){
            case Surface.ROTATION_90:{float old=x;x=-y;y=old;break;}
            case Surface.ROTATION_180:x=-x;y=-y;break;
            case Surface.ROTATION_270:{float old=x;x=y;y=-old;break;}
        }
        if(!calibrated){originX=x;originY=y;calibrated=true;return;}
        float nextX=dx+.24f*(Math.max(-6f,Math.min(6f,(originX-x)*1.7f))-dx);
        float nextY=dy+.24f*(Math.max(-3f,Math.min(3f,(y-originY)*1.15f))-dy);
        if(Math.abs(nextX-dx)+Math.abs(nextY-dy)>.035f){dx=nextX;dy=nextY;invalidate();}
    }
    @Override public void onAccuracyChanged(Sensor sensor,int accuracy){}
    @Override protected void onDraw(Canvas c){
        if(!active||!ValueAnimator.areAnimatorsEnabled()){
            if(active)setActive(false);
            super.onDraw(c);return;
        }
        long age=Math.max(0,SystemClock.uptimeMillis()-arrival);
        long phase=age>=IDLE_START?(age-IDLE_START)%PERIOD:age-1020;
        float open=phase>=0&&phase<WINK_MS
            ?1f-.91f*(float)Math.pow(Math.sin(Math.PI*phase/WINK_MS),2):1f;
        float glance=age>=190&&age<1170?(float)Math.pow(Math.sin(Math.PI*(age-190)/980),2):0f;
        boolean sweep=age>=140&&age<1050;
        removeCallbacks(wake);
        if(age<INTRO_END||(age>=IDLE_START&&phase<WINK_MS))postInvalidateOnAnimation();
        else postDelayed(wake,age<IDLE_START?IDLE_START-age:PERIOD-phase);
        if(!sweep&&open==1f&&glance==0f&&Math.abs(dx)+Math.abs(dy)<.05f){super.onDraw(c);return;}
        Bitmap mark=((BitmapDrawable)getDrawable()).getBitmap();
        c.save();c.translate(getPaddingLeft(),getPaddingTop());c.concat(getImageMatrix());
        destination.set(0,0,mark.getWidth(),mark.getHeight());
        c.drawBitmap(faceless,null,destination,paint);
        if(sweep)drawLight(c,faceless,(age-140)/910f);
        eye(c,mark,LEFT,1f,glance);eye(c,mark,RIGHT,open,glance);
        c.restore();
    }
    private void drawLight(Canvas c,Bitmap mark,float fraction){
        if(band==null){
            if(illuminated==null){
                illuminated=Bitmap.createBitmap(mark.getWidth(),mark.getHeight(),Bitmap.Config.ARGB_8888);
                Paint tint=new Paint(Paint.FILTER_BITMAP_FLAG);
                tint.setColorFilter(new ColorMatrixColorFilter(new float[]{
                    1.08f,0,0,0,0, .33f,1,0,0,0, .50f,0,1,0,0, 0,0,0,1,0}));
                new Canvas(illuminated).drawBitmap(mark,null,new Rect(0,0,mark.getWidth(),mark.getHeight()),tint);
            }
            BitmapShader lit=new BitmapShader(illuminated,Shader.TileMode.CLAMP,Shader.TileMode.CLAMP);
            band=new LinearGradient(0,0,100,45,new int[]{0,Color.WHITE,0},null,Shader.TileMode.CLAMP);
            shine.setShader(new ComposeShader(lit,band,PorterDuff.Mode.DST_IN));
        }
        lightPosition.setTranslate(-135+900*fraction,0);
        band.setLocalMatrix(lightPosition);
        c.drawRect(0,0,mark.getWidth(),mark.getHeight(),shine);
    }
    private void eye(Canvas c,Bitmap mark,Rect area,float open,float glance){
        float gazeX=dx+4f*glance;
        float center=area.exactCenterY()+dy-2f*glance,half=area.height()*.5f*open;
        destination.set(area.left+gazeX,center-half,area.right+gazeX,center+half);
        c.drawBitmap(mark,area,destination,paint);
    }
}
