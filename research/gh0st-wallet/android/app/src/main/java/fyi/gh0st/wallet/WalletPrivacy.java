package fyi.gh0st.wallet;

import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

final class WalletPrivacy {
    private WalletPrivacy() {}

    static void protectWindow(Window window) {
        if (window == null) return;
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= 31) window.setHideOverlayWindows(true);
        else window.getDecorView().setFilterTouchesWhenObscured(true);
    }

    static boolean allowsScreenshot(String screen){
        switch(screen){
            case "home":case "explore":case "activity":case "transaction":case "portfolio":
            case "receive":case "send":case "chart":case "trade-compose":case "trade-quote":
            case "allowances":case "allowance-detail":case "allowance-discovery":case "dapp-browser":
                return true;
            default:return false;
        }
    }

    static void protectSecret(View view) {
        view.setSaveEnabled(false);
        view.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        if (Build.VERSION.SDK_INT >= 29)
            view.setImportantForContentCapture(View.IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS);
        if (Build.VERSION.SDK_INT >= 34)
            view.setAccessibilityDataSensitive(View.ACCESSIBILITY_DATA_SENSITIVE_YES);
    }
}
