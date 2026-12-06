package fyi.gh0st.wallet;

import android.widget.EditText;
import java.text.DateFormat;
import java.util.Date;
import java.util.Locale;

final class SafetyScreen {
    static void open(WalletActivity a){
        a.layout("site-check","Site safety");
        a.ui.hint("Check a website against the wallet’s offline phishing lists before opening it. The address stays on this device.");
        EditText input=a.field("Website address","");
        input.setHint("example.com");
        a.btn("Check website",true,()->{
            String value=input.getText().toString().trim();
            String origin=DappBrowserPolicy.origin(value.contains("://")?value:"https://"+value);
            if(origin==null){a.message("Enter a public HTTPS website address.");return;}
            DomainRisk.Rating rating=SiteSafety.check(a,origin);
            a.layout("site-result","Website check");
            a.ui.line(a.page,"Origin",origin);
            a.ui.note(rating==DomainRisk.Rating.BLOCKED?"Blocked website":rating==DomainRisk.Rating.REPORTED?"Community warning":"Check result",DomainRisk.explain(rating));
            detail(a);a.btn("Check another site",false,()->open(a));a.nav("Explore");
        });
        detail(a);a.nav("Explore");
    }
    private static void detail(WalletActivity a){
        try{
            DomainRisk index=SiteSafety.index(a);
            a.ui.line(a.page,"Local domain records",String.format(Locale.US,"%,d",index.count));
            a.ui.line(a.page,"Snapshot date",DateFormat.getDateInstance(DateFormat.MEDIUM).format(new Date(index.asOf*1000L)));
            a.ui.hint("PhishDestroy’s curated reports block access. Community reports trigger a warning. This offline snapshot updates with the app.");
        }catch(Exception e){a.ui.hint("The local security index is unavailable.");}
    }
}
