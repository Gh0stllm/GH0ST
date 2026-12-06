package fyi.gh0st.wallet;

import android.content.Context;
import android.graphics.Bitmap;
import android.widget.ImageView;
import com.google.zxing.*;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import com.google.zxing.qrcode.QRCodeWriter;
import java.util.Collections;

final class ScanCode {
    static BitMatrix matrix(String address,int size)throws WriterException {
        ScanPayload valid=ScanPayload.parse(address);
        if(valid.kind!=ScanPayload.Kind.ADDRESS||!address.startsWith("0x"))throw new IllegalArgumentException("Expected wallet address.");
        return new QRCodeWriter().encode("ethereum:"+address+"@"+WalletNetwork.id(),BarcodeFormat.QR_CODE,size,size,Collections.singletonMap(EncodeHintType.MARGIN,4));
    }
    static ImageView image(Context ctx,String address){
        try{
            int size=Math.max(192,Math.min(640,Math.round(ctx.getResources().getDisplayMetrics().density*200)));
            BitMatrix bits=matrix(address,size);int[] pixels=new int[size*size];
            for(int y=0;y<size;y++)for(int x=0;x<size;x++)pixels[y*size+x]=bits.get(x,y)?0xff000000:0xffffffff;
            Bitmap bitmap=Bitmap.createBitmap(pixels,size,size,Bitmap.Config.ARGB_8888);
            ImageView image=new ImageView(ctx);image.setImageBitmap(bitmap);image.setAdjustViewBounds(true);image.setScaleType(ImageView.ScaleType.FIT_CENTER);
            image.setMaxHeight(Math.round(ctx.getResources().getDisplayMetrics().density*218));
            image.setContentDescription("Receive QR for Robinhood Chain, "+address);return image;
        }catch(WriterException e){throw new IllegalArgumentException("Could not generate this receive QR.");}
    }
    static String decode(LuminanceSource source)throws ReaderException {
        return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(source)),Collections.singletonMap(DecodeHintType.TRY_HARDER,Boolean.TRUE)).getText();
    }
}
