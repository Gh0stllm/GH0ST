package fyi.gh0st.wallet;

import android.util.JsonReader;
import android.util.JsonToken;
import java.io.StringReader;
import java.util.HashMap;
import java.util.Map;
import java.util.Arrays;
import java.util.HashSet;
import org.json.JSONObject;

final class Payload {
    static Map<String,String> parse(String json,String[] expected,String numericName)throws Exception {
        Payment.check(json.length()<=64000,"File too large");Map<String,String> m=new HashMap<>();
        HashSet<String> allowed=new HashSet<>(Arrays.asList(expected));
        try(JsonReader r=new JsonReader(new StringReader(json))){
            r.setLenient(false);r.beginObject();
            while(r.hasNext()){
                String k=r.nextName();Payment.check(allowed.contains(k),"Unexpected field in wallet file");
                Payment.check(!m.containsKey(k),"Duplicate field: "+k);
                Payment.check(r.peek()==(k.equals(numericName)?JsonToken.NUMBER:JsonToken.STRING),"Wrong field type: "+k);
                m.put(k,r.nextString());
            }
            r.endObject();Payment.check(r.peek()==JsonToken.END_DOCUMENT,"Trailing file content");
        }
        Payment.check(m.keySet().equals(allowed),"Unexpected or missing fields");
        return m;
    }
    static Payment payment(String json)throws Exception {
        Map<String,String> x=parse(json,new String[]{"schema","chainId","account","token","recipient","amount","nonce","expiry"},"chainId");
        Payment.check(Payment.SCHEMA.equals(x.get("schema")),"Unknown payment format");
        return new Payment(Integer.parseInt(x.get("chainId")),x.get("account"),x.get("token"),x.get("recipient"),x.get("amount"),x.get("nonce"),x.get("expiry"));
    }
    static String paymentJson(Payment p)throws Exception{return new JSONObject().put("schema",Payment.SCHEMA).put("chainId",p.chainId).put("account",p.account).put("token",p.token).put("recipient",p.recipient).put("amount",p.amount).put("nonce",p.nonce).put("expiry",p.expiry).toString(2);}
    static String signature(Payment p,byte[] pub,byte[] sig)throws Exception{return new JSONObject().put("schema",Payment.SIGNATURE).put("publicKey",Payment.hex(pub)).put("digest",Payment.hex(p.digest())).put("signature",Payment.hex(sig)).toString(2);}
}
