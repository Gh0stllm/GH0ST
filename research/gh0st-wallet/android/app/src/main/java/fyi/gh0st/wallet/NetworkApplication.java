package fyi.gh0st.wallet;
import android.app.Application;
import android.content.Context;
import android.webkit.WebView;
public final class NetworkApplication extends Application {
    @Override protected void attachBaseContext(Context base){
        super.attachBaseContext(base);
        WalletNetwork.ethereum=getProcessName().equals(getPackageName()+":ethereum");
        if(WalletNetwork.ethereum)WebView.setDataDirectorySuffix("ethereum");
    }
}
