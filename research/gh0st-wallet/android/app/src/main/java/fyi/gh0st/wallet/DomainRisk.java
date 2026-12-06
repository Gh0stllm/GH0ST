package fyi.gh0st.wallet;

import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;

/** Read-only, sorted 128-bit domain fingerprints, with flags from the two feeds and their exception list. */
final class DomainRisk {
    enum Rating { BLOCKED, REPORTED, INTERNATIONAL, UNLISTED, UNAVAILABLE }
    private static final int HEADER=16, STRIDE=17;
    private final ByteBuffer table;
    final int count;
    final long asOf;
    DomainRisk(ByteBuffer data){
        table=data.asReadOnlyBuffer().order(ByteOrder.BIG_ENDIAN);
        if(table.remaining()<HEADER||table.getInt(0)!=0x47504431)throw new IllegalArgumentException("Invalid domain index");
        asOf=table.getLong(4);count=table.getInt(12);
        if(count<=0||asOf<=0||HEADER+(long)count*STRIDE!=table.limit())throw new IllegalArgumentException("Incomplete domain index");
    }
    int flags(String host){
        byte[] hash;
        try{hash=MessageDigest.getInstance("SHA-256").digest(host.getBytes(StandardCharsets.US_ASCII));}
        catch(NoSuchAlgorithmException missing){throw new IllegalStateException(missing);}
        int low=0,high=count-1;
        while(low<=high){
            int mid=(low+high)>>>1,offset=HEADER+STRIDE*mid,cmp=0;
            for(int i=0;i<16&&cmp==0;i++)cmp=(table.get(offset+i)&255)-(hash[i]&255);
            if(cmp==0)return table.get(offset+16)&255;
            if(cmp<0)low=mid+1;else high=mid-1;
        }
        return 0;
    }
    Rating check(String origin){
        String host;
        try{host=new URI(origin).getHost().toLowerCase(Locale.ROOT);}
        catch(Exception invalid){return Rating.UNAVAILABLE;}
        if(!host.matches("[a-z0-9-]+(?:\\.[a-z0-9-]+)+"))return Rating.UNAVAILABLE;
        String part=host;boolean reported=false;
        while(true){
            int f=flags(part);
            // More-specific reported subdomains retain their own listing on shared hosting.
            if((f&4)!=0)break;
            if((f&1)!=0)return Rating.BLOCKED;
            reported|=(f&2)!=0;
            int next=part.indexOf('.');
            if(next<0)break;
            part=part.substring(next+1);
        }
        if(reported)return Rating.REPORTED;
        if(host.startsWith("xn--")||host.contains(".xn--"))return Rating.INTERNATIONAL;
        return Rating.UNLISTED;
    }
    static boolean reject(Rating r){return r==Rating.BLOCKED||r==Rating.UNAVAILABLE;}
    static String explain(Rating r){
        switch(r){
            case BLOCKED:return "This site appears on the curated PhishDestroy phishing list. Wallet access is blocked.";
            case REPORTED:return "Community sources have reported this domain. It may impersonate another site. Check the full address before granting access.";
            case INTERNATIONAL:return "This address contains an internationalized domain name. Look-alike characters can disguise another site.";
            case UNLISTED:return "No match in the installed phishing lists. New or unreported scams can still appear.";
            default:return "The wallet could not screen this origin. Connection and signing are unavailable.";
        }
    }
}
