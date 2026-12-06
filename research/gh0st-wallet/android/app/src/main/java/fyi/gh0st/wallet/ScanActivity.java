package fyi.gh0st.wallet;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.hardware.Camera;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.*;
import android.widget.*;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.ReaderException;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Preview frames and user-selected images stay on device. */
@SuppressWarnings("deprecation")
public final class ScanActivity extends Activity implements TextureView.SurfaceTextureListener {
    public static final String EXTRA_TEXT="fyi.gh0st.wallet.scanned";
    private static final int CAMERA_REQUEST=71,PICTURE=72;
    private final ExecutorService decoder=Executors.newSingleThreadExecutor();
    private TextureView preview;
    private TextView status;
    private Button enable;
    private Camera camera;
    private boolean resumed, processing,done;
    private long lastFrame;
    private int generation;
    @Override public void onCreate(Bundle state){
        super.onCreate(state);WalletPrivacy.protectWindow(getWindow());
        WalletUi ui=new WalletUi(this);ui.begin("Scan QR");
        FrameLayout frame=new FrameLayout(this);frame.setBackgroundColor(0xff12130f);
        preview=new TextureView(this);preview.setSurfaceTextureListener(this);frame.addView(preview,new FrameLayout.LayoutParams(-1,-1));
        View guide=new View(this){
            final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas c){paint.setColor(WalletUi.GOLD);paint.setStrokeWidth(ui.dp(3));
                float l=getWidth()*.15f,r=getWidth()-l,t=getHeight()*.18f,b=getHeight()-t,n=ui.dp(20);
                for(float x:new float[]{l,r})for(float y:new float[]{t,b}){c.drawLine(x,y,x+(x==l?n:-n),y,paint);c.drawLine(x,y,x,y+(y==t?n:-n),paint);}
            }};
        guide.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);frame.addView(guide,new FrameLayout.LayoutParams(-1,-1));
        ui.page.addView(frame,new LinearLayout.LayoutParams(-1,ui.dp(280)));ui.gap(ui.page,10);
        status=ui.type("Scan a payment, a WalletConnect invitation or a website.",15,WalletUi.QUIET,false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);ui.page.addView(status);
        enable=ui.action("Use camera",true,()->{
            if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)
                requestPermissions(new String[]{Manifest.permission.CAMERA},CAMERA_REQUEST);else startCamera();
        });ui.page.addView(enable);
        ui.button("Scan an image",false,()->{
            try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"),PICTURE);}
            catch(Exception e){status.setText("No image picker is available.");}
        });ui.button("Close scanner",false,this::finish);
    }
    @Override protected void onResume(){super.onResume();resumed=true;if(preview.isAvailable())startCamera();}
    @Override protected void onPause(){resumed=false;generation++;releaseCamera();super.onPause();}
    @Override protected void onDestroy(){decoder.shutdownNow();super.onDestroy();}
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants){
        super.onRequestPermissionsResult(request,permissions,grants);
        if(request==CAMERA_REQUEST){
            if(grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED)startCamera();
            else status.setText("To scan without a camera, choose an image.");
        }
    }
    @Override public void onSurfaceTextureAvailable(SurfaceTexture surface,int w,int h){startCamera();}
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s,int w,int h){}
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s){generation++;releaseCamera();return true;}
    @Override public void onSurfaceTextureUpdated(SurfaceTexture s){}
    private void startCamera(){
        if(done||camera!=null||!resumed||!preview.isAvailable()||checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)return;
        try{
            int count=Camera.getNumberOfCameras();if(count==0)throw new IllegalStateException();
            Camera.CameraInfo info=new Camera.CameraInfo();int id=0;
            for(int i=0;i<count;i++){Camera.getCameraInfo(i,info);if(info.facing==Camera.CameraInfo.CAMERA_FACING_BACK){id=i;break;}}
            Camera.getCameraInfo(id,info);camera=Camera.open(id);Camera.Parameters p=camera.getParameters();
            Camera.Size best=null;
            for(Camera.Size sz:p.getSupportedPreviewSizes())if(sz.width<=1280 && (best==null||Math.abs(sz.width-960)<Math.abs(best.width-960)))best=sz;
            if(best!=null)p.setPreviewSize(best.width,best.height);
            p.setPreviewFormat(ImageFormat.NV21);
            List<String> modes=p.getSupportedFocusModes();if(modes!=null&&modes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            camera.setParameters(p);
            int rotation=getWindowManager().getDefaultDisplay().getRotation()*90;
            int angle=info.facing==Camera.CameraInfo.CAMERA_FACING_FRONT?(360-((info.orientation+rotation)%360))%360:(info.orientation-rotation+360)%360;
            camera.setDisplayOrientation(angle);camera.setPreviewTexture(preview.getSurfaceTexture());
            Camera.Size size=camera.getParameters().getPreviewSize();
            camera.setPreviewCallback((bytes,device)->{
                if(camera!=device||done||processing||SystemClock.elapsedRealtime()-lastFrame<280||bytes==null||bytes.length<size.width*size.height)return;
                int epoch=generation;processing=true;lastFrame=SystemClock.elapsedRealtime();
                byte[] y=Arrays.copyOf(bytes,size.width*size.height);
                decoder.execute(()->{
                    String value=null;try{value=ScanCode.decode(new PlanarYUVLuminanceSource(y,size.width,size.height,0,0,size.width,size.height,false));}catch(ReaderException|RuntimeException ignored){}
                    final String result=value;runOnUiThread(()->{processing=false;if(resumed&&!done&&epoch==generation&&result!=null)accept(result);});
                });
            });
            camera.startPreview();enable.setVisibility(View.GONE);status.setText("Center a QR code inside the frame.");
        }catch(Exception unavailable){releaseCamera();enable.setVisibility(View.VISIBLE);status.setText("Camera unavailable. Choose an image or try again.");}
    }
    private void releaseCamera(){
        Camera old=camera;camera=null;
        if(old!=null){try{old.setPreviewCallback(null);old.stopPreview();}catch(RuntimeException ignored){}old.release();}
    }
    private void accept(String text){
        if(done||isFinishing()||isDestroyed())return;
        try{ScanPayload.parse(text);done=true;setResult(RESULT_OK,new Intent().putExtra(EXTRA_TEXT,text));finish();}
        catch(IllegalArgumentException e){status.setText(e.getMessage());}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request!=PICTURE||result!=RESULT_OK||data==null||data.getData()==null)return;
        Uri uri=data.getData();
        if(!"content".equals(uri.getScheme())){status.setText("Choose an image from the document picker.");return;}
        status.setText("Reading QR from image…");
        final int epoch=generation;
        decoder.execute(()->{
            Bitmap bitmap=null;
            try{
                ImageDecoder.Source source=ImageDecoder.createSource(getContentResolver(),uri);
                bitmap=ImageDecoder.decodeBitmap(source,(image,info,unused)->{
                    int w=info.getSize().getWidth(),h=info.getSize().getHeight();
                    if(w<=0||h<=0||w>50000||h>50000)throw new IllegalArgumentException();
                    int sample=1;while(Math.max(w,h)/sample>1700)sample*=2;
                    image.setTargetSampleSize(sample);image.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                });
                if(bitmap.getWidth()*(long)bitmap.getHeight()>3000000)throw new IllegalArgumentException();
                int w=bitmap.getWidth(),h=bitmap.getHeight();int[] rgb=new int[w*h];bitmap.getPixels(rgb,0,w,0,0,w,h);
                String value=ScanCode.decode(new RGBLuminanceSource(w,h,rgb));runOnUiThread(()->{if(resumed&&epoch==generation&&!done&&!isDestroyed())accept(value);});
            }catch(Exception bad){runOnUiThread(()->{if(resumed&&epoch==generation&&!done&&!isDestroyed())status.setText("Couldn’t read a QR code. Try the original image.");});}
            finally{if(bitmap!=null)bitmap.recycle();}
        });
    }
}
