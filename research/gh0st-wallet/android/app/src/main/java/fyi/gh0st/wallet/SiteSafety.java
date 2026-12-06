package fyi.gh0st.wallet;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.channels.FileChannel;

/** Memory-mapped APK asset: offline lookups touch only the few sorted pages needed for a host. */
final class SiteSafety {
    private static volatile DomainRisk index;
    static synchronized DomainRisk index(Context context)throws IOException{
        if(index!=null)return index;
        try(AssetFileDescriptor asset=context.getAssets().openFd("security/domain-risk.pqdb");
            FileInputStream stream=asset.createInputStream()){
            index=new DomainRisk(stream.getChannel().map(FileChannel.MapMode.READ_ONLY,asset.getStartOffset(),asset.getLength()));
        }
        return index;
    }
    static DomainRisk.Rating check(Context context,String origin){
        if(DappBrowserPolicy.origin(origin)==null)return DomainRisk.Rating.UNAVAILABLE;
        try{return index(context).check(origin);}
        catch(Exception failure){return DomainRisk.Rating.UNAVAILABLE;}
    }
    static String describe(Context context,String origin){return DomainRisk.explain(check(context,origin));}
}
