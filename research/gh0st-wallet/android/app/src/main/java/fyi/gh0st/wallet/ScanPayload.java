package fyi.gh0st.wallet;

import java.net.URI;
import java.net.URLDecoder;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Classifies untrusted QR text, without navigating, connecting or authorizing a payment. */
final class ScanPayload {
    enum Kind { ADDRESS, PAYMENT, SWAP, WALLETCONNECT, WEBSITE }
    final Kind kind;
    final String address, token, amount, value;
    private static final Pattern TARGET=Pattern.compile("(?i:ethereum:)(?i:pay-)?(0x[0-9a-fA-F]{40})@([0-9]+)(?:/([A-Za-z0-9_]+))?(?:\\?([^#]*))?");
    private static final Pattern PAIR=Pattern.compile("wc:([0-9a-fA-F]{64})@2\\?([^#]+)");
    private ScanPayload(Kind k,String a,String t,String n,String v){kind=k;address=a;token=t;amount=n;value=v;}
    static ScanPayload parse(String text) {
        Payment.check(text!=null&&text.length()>0&&text.length()<=4096,"Unsupported QR content.");
        for(int i=0;i<text.length();i++)Payment.check(text.charAt(i)>32&&text.charAt(i)!=127,"Invalid QR text.");
        if(text.matches("0x[0-9a-fA-F]{40}"))return new ScanPayload(Kind.ADDRESS,recipient(text),null,null,text);
        if(text.startsWith("gh0st-swap:")){
            String[] f=text.split(":",-1);
            Payment.check(f.length==8&&"1".equals(f[1])&&String.valueOf(WalletNetwork.id()).equals(f[2]),"Unsupported swap network or format.");
            String from=Payment.address(f[3]),to=Payment.address(f[4]);
            Payment.check(!from.equals(to)&&f[5].length()<=160&&f[5].matches("(0|[1-9][0-9]*)(\\.[0-9]+)?")
                &&new BigDecimal(f[5]).signum()>0,"Invalid swap amount or pair.");
            Payment.check(f[6].matches("0|[1-9][0-9]{0,3}"),"Invalid swap tolerance.");
            if(!"-".equals(f[7]))recipient(f[7]);
            return new ScanPayload(Kind.SWAP,null,null,null,text);
        }
        Matcher target=TARGET.matcher(text);
        if(target.matches()){
            Payment.check(String.valueOf(WalletNetwork.id()).equals(target.group(2)),WalletNetwork.label("Use a Robinhood mainnet payment request (chain 4663)."));
            String dest=recipient(target.group(1)),method=target.group(3);
            Map<String,String> q=query(target.group(4));
            if(method==null){
                if(q.isEmpty())return new ScanPayload(Kind.ADDRESS,dest,null,null,text);
                Payment.check(q.size()==1&&q.containsKey("value"),"Unsupported payment parameters.");
                return new ScanPayload(Kind.PAYMENT,dest,null,units(q.get("value")),text);
            }
            Payment.check("transfer".equals(method)&&q.size()==2&&q.containsKey("address")&&q.containsKey("uint256"),"Only an exact ERC-20 transfer is supported.");
            return new ScanPayload(Kind.PAYMENT,recipient(q.get("address")),dest,units(q.get("uint256")),text);
        }
        Matcher wc=PAIR.matcher(text);
        if(wc.matches()){
            Map<String,String> q=query(wc.group(2));
            Payment.check("irn".equals(q.get("relay-protocol"))&&q.containsKey("symKey")&&q.get("symKey").matches("[0-9a-fA-F]{64}"),"Invalid WalletConnect pairing.");
            return new ScanPayload(Kind.WALLETCONNECT,null,null,null,text);
        }
        if(text.startsWith("https://")){
            try {
                URI url=new URI(text);
                Payment.check(url.getHost()!=null && url.getRawUserInfo()==null && (url.getPort()==-1||url.getPort()==443),"Use a standard HTTPS website address.");
                return new ScanPayload(Kind.WEBSITE,null,null,null,text);
            }catch(java.net.URISyntaxException bad){throw new IllegalArgumentException("Invalid website QR.");}
        }
        throw new IllegalArgumentException(WalletNetwork.label("Scan a Robinhood address, an EIP-681 request with @4663, a WalletConnect invitation or an HTTPS website."));
    }
    private static String recipient(String text){
        String addr=Payment.address(text);Payment.check(!Payment.NATIVE.equals(addr),"Zero address is not a recipient.");return addr;
    }
    private static Map<String,String> query(String raw){
        Map<String,String> out=new HashMap<>();if(raw==null)return out;
        for(String pair:raw.split("&",-1)){
            int at=pair.indexOf('=');Payment.check(at>0 && at+1<pair.length(),"Malformed QR parameters.");
            try{
                String key=URLDecoder.decode(pair.substring(0,at),"UTF-8"),value=URLDecoder.decode(pair.substring(at+1),"UTF-8");
                Payment.check(!out.containsKey(key),"Duplicate QR parameter.");out.put(key,value);
            }catch(java.io.UnsupportedEncodingException impossible){throw new AssertionError(impossible);}
        }
        return out;
    }
    private static String units(String text){
        Payment.check(text.length()<=88&&text.matches("(0|[1-9][0-9]*)(\\.[0-9]+)?([eE]\\+?[0-9]{1,2})?"),"Invalid amount in QR request.");
        BigDecimal decimal=new BigDecimal(text);
        Payment.check(decimal.signum()>0&&decimal.stripTrailingZeros().scale()<=0&&decimal.precision()-decimal.scale()<=78,"QR amount is outside the supported range.");
        BigInteger n=decimal.toBigIntegerExact();Payment.check(n.bitLength()<=256,"QR amount exceeds uint256.");return n.toString();
    }
}
