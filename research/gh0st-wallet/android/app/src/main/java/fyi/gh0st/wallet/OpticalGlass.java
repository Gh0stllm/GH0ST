package fyi.gh0st.wallet;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RuntimeShader;
import android.view.View;

/** GPU optics for the decorative wallpaper. Text and wallet data never enter the shader. API 33+. */
final class OpticalGlass {
    private static final String SOURCE=
        "uniform float2 extent, origin, size, hot; uniform float4 shape;"+
        "float3 env(float2 p){float2 u=p/max(extent,float2(1));"+
        "float3 c=mix(float3(.985,.979,.964),float3(.903,.932,.937),clamp(u.y,0.,1.));"+
        "float amber=1.-smoothstep(.04,.88,length((u-float2(1.05,.23))*float2(.8,1.5)));"+
        "c=mix(c,float3(.97,.817,.619),amber*.66);"+
        "float tide=1.-smoothstep(.05,.94,length((u-float2(.02,.82))*float2(.85,1.55)));"+
        "c=mix(c,float3(.675,.815,.82),tide*.74);"+
        "float wave=u.y-.46+.19*sin(u.x*2.55-.72);"+
        "c=mix(c,float3(.99,.985,.97),(.21+.20*u.x)*(1.-smoothstep(.008,.045,abs(wave))));"+
        "float arc=length((u-float2(.91,1.23))*float2(.67,1.53))-.77;"+
        "return mix(c,float3(.98,.985,1.),.33*(1.-smoothstep(.002,.048,abs(arc))));}"+
        "half4 main(float2 p){if(shape.y<0.)return half4(env(p),1.);"+
        "float2 h=size*.5;float r=min(shape.x,min(h.x,h.y));"+
        "float2 q=abs(p-h)-h+r;float d=length(max(q,0.))+min(max(q.x,q.y),0.)-r;"+
        "float2 n=sign(p-h)*max(q,float2(0.));n=n/max(length(n),.001);"+
        "float bevel=max(3.,min(shape.z*10.,r*.7));float t=clamp(1.+d/bevel,0.,1.);"+
        "float2 bend=n*(t*t*bevel*1.6);float2 at=origin+p;float3 bg=env(at-bend);"+
        "float3 tint=shape.y>.5?float3(1.,.711,.235):float3(.995,.995,1.);"+
        "float3 body=mix(bg,tint,shape.y>.5?.90:.51);"+
        "float2 dir=hot-p;dir=dir/max(length(dir),1.);float shine=max(0.,dot(n,dir));"+
        "body=mix(body,float3(1.),t*t*(.10+.46*shine));"+
        "float inner=exp(-abs(d+bevel*.55)/max(shape.z,1.));body*=1.-.030*inner;"+
        "float a=(1.-smoothstep(-1.,.2,d))*(shape.y>.5?.96:.78);"+
        "return half4(body*a,a);}";
    private final RuntimeShader shader=new RuntimeShader(SOURCE);
    private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final int[] rootPos=new int[2],hostPos=new int[2];
    OpticalGlass(){paint.setShader(shader);}
    void paint(Canvas c,Rect b,View root,View host,float radius,float finish,float density,float hx,float hy){
        if(b.isEmpty())return;
        float w=b.width(),h=b.height(),x=0,y=0,rw=w,rh=h;
        if(root!=null&&host!=null){
            root.getLocationInWindow(rootPos);host.getLocationInWindow(hostPos);
            x=hostPos[0]-rootPos[0];y=hostPos[1]-rootPos[1];rw=root.getWidth();rh=root.getHeight();
        }
        shader.setFloatUniform("extent",rw,rh);shader.setFloatUniform("origin",x+b.left,y+b.top);
        shader.setFloatUniform("size",w,h);shader.setFloatUniform("hot",hx,hy);
        shader.setFloatUniform("shape",radius,finish,density,0);
        c.save();c.translate(b.left,b.top);c.drawRect(0,0,w,h,paint);c.restore();
    }
}
