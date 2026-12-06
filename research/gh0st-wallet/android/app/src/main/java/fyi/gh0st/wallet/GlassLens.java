package fyi.gh0st.wallet;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.GradientDrawable;

/** A translucent face with a narrow bevel. The two light edges follow the actual control bounds. */
final class GlassLens extends GradientDrawable {
    enum Finish { CLEAR, AMBER, SMOKE }
    private final android.graphics.Path reflected=new android.graphics.Path(),clip=new android.graphics.Path();
    private final Paint sheen=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint rim=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF outline=new RectF();
    private final float radius, thickness,density;
    private final Finish finish;
    private final android.view.View backdrop;
    private OpticalGlass optics;
    private boolean shaderUnavailable;
    private float hotX=-1,hotY=-1;


    GlassLens(float radius,float density,Finish finish,android.view.View backdrop){
        super(Orientation.TL_BR,colors(finish));
        this.radius=radius;this.density=density;this.finish=finish;this.backdrop=backdrop;
        thickness=Math.max(1f,density*.90f);
        setCornerRadius(radius);
        rim.setStyle(Paint.Style.STROKE);
        rim.setStrokeWidth(thickness);
        setDither(true);
    }
    private static int[] colors(Finish finish){
        switch(finish){
            case AMBER:return new int[]{0xffffe6a8,0xfff9c362,0xffefab43,0xffffd486};
            case SMOKE:return new int[]{0xff373633,0xff252824,0xff1b1e1c,0xff121513};
            default:return new int[]{0xcaffffff,0x64fffcf4,0x70f1f8fa,0xaaffffff};
        }
    }
    @Override protected void onBoundsChange(Rect b){
        super.onBoundsChange(b);
        if(b.isEmpty())return;
        outline.set(b);clip.reset();clip.addRoundRect(outline,radius,radius,android.graphics.Path.Direction.CW);
        reflected.reset();
        if(b.height()>thickness*49){
            reflected.moveTo(b.left,b.top);reflected.lineTo(b.right,b.top);
            reflected.lineTo(b.right,b.top+b.height()*.28f);
            reflected.cubicTo(b.left+b.width()*.68f,b.top+b.height()*.06f,
                b.left+b.width()*.33f,b.top+b.height()*.30f,b.left,b.top+b.height()*.40f);
            reflected.close();
            sheen.setShader(new LinearGradient(b.left,b.top,b.right,b.top+b.height()*.25f,0x14ffffff,0x00ffffff,Shader.TileMode.CLAMP));
        }
        outline.inset(thickness/2,thickness/2);
        rim.setShader(new LinearGradient(b.left,b.top,b.right,b.bottom,
            new int[]{0xf2ffffff,0xc8ffffff,0x22777166,0x94ffffff,0x47736a5e},
            new float[]{0,.24f,.53f,.82f,1},Shader.TileMode.CLAMP));
    }
    @Override public void setHotspot(float x,float y){
        super.setHotspot(x,y);hotX=x;hotY=y;invalidateSelf();
    }
    @Override public void draw(Canvas canvas){
        android.graphics.drawable.Drawable.Callback host=getCallback();
        while(host instanceof android.graphics.drawable.Drawable)host=((android.graphics.drawable.Drawable)host).getCallback();
        boolean refracted=false;
        if(android.os.Build.VERSION.SDK_INT>=33&&canvas.isHardwareAccelerated()&&finish!=Finish.SMOKE
            &&!shaderUnavailable&&host instanceof android.view.View){
            try{
                if(optics==null)optics=new OpticalGlass();
                Rect b=getBounds();
                optics.paint(canvas,b,backdrop,(android.view.View)host,radius,finish==Finish.AMBER?1:0,density,
                    hotX<0?b.width()*.16f:hotX,hotY<0?-b.height()*.4f:hotY);
                refracted=true;
            }catch(IllegalArgumentException unavailable){shaderUnavailable=true;}
        }
        if(!refracted)super.draw(canvas);
        if(!refracted&&!reflected.isEmpty()){
            canvas.save();canvas.clipPath(clip);sheen.setAlpha(getAlpha());canvas.drawPath(reflected,sheen);canvas.restore();
        }
        rim.setAlpha(getAlpha());rim.setColorFilter(getColorFilter());
        canvas.drawRoundRect(outline,radius-thickness/2,radius-thickness/2,rim);
    }
}
