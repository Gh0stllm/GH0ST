package fyi.gh0st.wallet;

import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;

/** Stationary light and a curved glass edge behind the native controls. */
final class WalletGlass extends Drawable {
    private final Paint base=new Paint(), amber=new Paint(), mist=new Paint();
    private final Paint ribbon=new Paint(Paint.ANTI_ALIAS_FLAG), rim=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path fold=new Path(), edge=new Path();
    private final Paint lowerFold=new Paint(Paint.ANTI_ALIAS_FLAG);

    @Override protected void onBoundsChange(Rect bounds){
        float w=bounds.width(),h=bounds.height();
        if(w<=0||h<=0)return;
        base.setShader(new LinearGradient(0,0,w,h,0xfffaf5ed,0xffe2edf0,Shader.TileMode.CLAMP));
        amber.setShader(new RadialGradient(w*.98f,h*.28f,w*.89f,0xaaf0cfa1,0x00ebab51,Shader.TileMode.CLAMP));
        mist.setShader(new RadialGradient(w*.06f,h*.82f,w*1.15f,0xb1a8ced0,0x0095c6c2,Shader.TileMode.CLAMP));
        edge.reset();
        edge.moveTo(w*1.28f,h*.07f);
        edge.cubicTo(w*1.38f,h*.47f,w*.40f,h*.21f,-w*.22f,h*.62f);
        fold.set(edge);
        fold.cubicTo(w*.56f,h*.26f,w*1.40f,h*.52f,w*1.28f,h*.07f);
        fold.close();
        ribbon.setShader(new LinearGradient(0,h*.60f,w,h*.26f,0x45ffffff,0x91ffffff,Shader.TileMode.CLAMP));
        lowerFold.setStyle(Paint.Style.STROKE);
        lowerFold.setStrokeWidth(w*.09f);
        lowerFold.setShader(new LinearGradient(0,h*.78f,w,h*.92f,new int[]{0x15ffffff,0x9affffff,0x4dffffff},null,Shader.TileMode.CLAMP));
        rim.setStyle(Paint.Style.STROKE);
        rim.setStrokeWidth(Math.max(1,w/410));
        rim.setColor(0xb8ffffff);
    }
    private OpticalGlass optics;
    private boolean shaderUnavailable;
    @Override public void draw(Canvas canvas){
        if(android.os.Build.VERSION.SDK_INT>=33&&canvas.isHardwareAccelerated()&&!shaderUnavailable){
            try{
                if(optics==null)optics=new OpticalGlass();
                optics.paint(canvas,getBounds(),null,null,0,-1,1,0,0);return;
            }catch(IllegalArgumentException unavailable){shaderUnavailable=true;}
        }
        canvas.save();
        canvas.translate(getBounds().left,getBounds().top);
        int w=getBounds().width(),h=getBounds().height();
        canvas.drawRect(0,0,w,h,base);
        canvas.drawRect(0,0,w,h,amber);
        canvas.drawRect(0,0,w,h,mist);
        canvas.save();
        canvas.rotate(-24,w*.6f,h*.83f);
        canvas.drawOval(-w*.39f,h*.63f,w*1.46f,h*1.11f,lowerFold);
        canvas.restore();
        canvas.drawPath(fold,ribbon);
        canvas.drawPath(edge,rim);
        canvas.restore();
    }
    @Override public void setAlpha(int alpha){base.setAlpha(alpha);amber.setAlpha(alpha);mist.setAlpha(alpha);invalidateSelf();}
    @Override public void setColorFilter(ColorFilter filter){base.setColorFilter(filter);amber.setColorFilter(filter);mist.setColorFilter(filter);invalidateSelf();}
    @Override public int getOpacity(){return PixelFormat.TRANSLUCENT;}
}
