package fyi.gh0st.wallet;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Saves a signed intent before contacting the network. Only an explicit retry can resubmit it. */
final class WalletHistory {
    private static final Object LOCK=new Object();
    private static final java.util.Set<String> SENDING=new java.util.HashSet<>();
    private final SharedPreferences db;
    WalletHistory(Context c){db=c.getSharedPreferences(WalletNetwork.storage("robinhood-transactions-v1"),Context.MODE_PRIVATE);}

    List<JSONObject> list(String key)throws Exception {
        synchronized(LOCK){
            List<JSONObject> out=new ArrayList<>();
            for(Object value:db.getAll().values()){
                JSONObject item=new JSONObject((String)value);
                if(key.equals(item.getString("key")))out.add(item);
            }
            Collections.sort(out,(a,b)->Long.compare(b.optLong("created"),a.optLong("created")));
            return out;
        }
    }
    JSONObject read(String hash)throws Exception {
        synchronized(LOCK){
            String json=db.getString(hash,null);
            Payment.check(json!=null,"Payment record unavailable.");
            return new JSONObject(json);
        }
    }
    static boolean terminal(String state){return "confirmed".equals(state)||"reverted".equals(state)||"expired".equals(state)||"discarded".equals(state)||"superseded".equals(state);}
    boolean outstanding(String key)throws Exception {
        for(JSONObject item:list(key))if(!terminal(item.getString("state")))return true;
        return false;
    }
    void add(JSONObject item,String replaceHash)throws Exception {
        synchronized(LOCK){
            String hash=item.getString("hash");
            if(replaceHash==null){
                Payment.check(!outstanding(item.getString("key")),"You already have a transaction to track. Open Activity first.");
                Payment.check(!db.contains(hash),"This transaction is already recorded.");
                save(hash,item);return;
            }
            JSONObject old=read(replaceHash);
            Payment.check(!old.getBoolean("deployment")&&!item.getBoolean("deployment")&&!old.optBoolean("everSubmitted")
                    &&"prepared".equals(old.getString("state"))&&old.getString("key").equals(item.getString("key"))
                    &&old.getString("payer").equals(item.getString("payer"))&&old.getString("nonce").equals(item.getString("nonce"))
                    &&old.getString("payment").equals(item.getString("payment")),"The previous payment cannot be replaced.");
            if(hash.equals(replaceHash)){item.put("revision",old.optLong("revision")+1);save(hash,item);return;}
            Payment.check(!db.contains(hash),"The replacement is already recorded.");
            old.put("state","superseded").put("revision",old.optLong("revision")+1).put("note","Replaced before broadcast. The new review authorizes the same recipient, amount, nonce and expiry.");
            old.remove("raw");old.remove("signature");
            Payment.check(db.edit().putString(replaceHash,old.toString()).putString(hash,item.toString()).commit(),"Could not save the new fee review.");
        }
    }
    // Shared by all Activity instances in this process. Durable everSubmitted closes the
    // discard/replace window before the first byte can leave the device.
    boolean claimBroadcast(String hash)throws Exception {
        synchronized(LOCK){
            JSONObject item=read(hash);String state=item.getString("state");
            if(SENDING.contains(hash)||!item.has("raw")||!("prepared".equals(state)||"uncertain".equals(state)))return false;
            update(hash,"submitting","Sending the signed transaction.",null,null,null);
            SENDING.add(hash);
            return true;
        }
    }
    JSONObject finishBroadcast(String hash,String status,String note)throws Exception {
        synchronized(LOCK){
            try {
                JSONObject current=read(hash);
                if(!"submitting".equals(current.getString("state")))return current;
                return update(hash,status,note,null,null,null);
            }finally{SENDING.remove(hash);}
        }
    }
    JSONObject observed(JSONObject baseline,String status,String note,String receiptHash,String block,String fee,boolean unseen)throws Exception {
        return observed(baseline,status,note,receiptHash,block,fee,unseen,null);
    }
    JSONObject observed(JSONObject baseline,String status,String note,String receiptHash,String block,String fee,boolean unseen,String actualOut)throws Exception {
        synchronized(LOCK){
            String hash=baseline.getString("hash");
            JSONObject current=read(hash);
            String currentState=current.getString("state");
            if(current.optLong("revision")!=baseline.optLong("revision")||"superseded".equals(currentState)
                    ||"discarded".equals(currentState)||"expired".equals(currentState))return current;
            if(SENDING.contains(hash)&&!("confirmed".equals(status)||"reverted".equals(status)||"pending".equals(status)))return current;
            JSONObject result=update(hash,status,note,receiptHash,block,fee);
            if(actualOut!=null){result.put("actualOut",actualOut);save(hash,result);}
            if(unseen)result.put("unseenVerified",true);
            return result;
        }
    }
    private JSONObject update(String hash,String status,String note,String receiptHash,String block,String fee)throws Exception {
        synchronized(LOCK){
            JSONObject item=read(hash);
            if("discarded".equals(item.getString("state"))||"superseded".equals(item.getString("state")))return item;
            if(terminal(item.getString("state"))&&("submitting".equals(status)||"prepared".equals(status)))return item;
            if(!"confirmed".equals(status))item.remove("actualOut");
            if("submitting".equals(status))item.put("everSubmitted",true);
            if("uncertain".equals(status)||"pending".equals(status)){
                item.remove("block");item.remove("fee");item.remove("receiptHash");
            }
            item.put("state",status).put("note",note).put("revision",item.optLong("revision")+1);
            if(receiptHash!=null)item.put("receiptHash",receiptHash);
            if(block!=null)item.put("block",block);
            if(fee!=null)item.put("fee",fee);
            if(terminal(status)){
                // A freshly mined creation can be orphaned; retain its public signed bytes for exact-hash retry.
                boolean keepCreation=item.getBoolean("deployment")&&("confirmed".equals(status)||"reverted".equals(status));
                if(!keepCreation)item.remove("raw");
                item.remove("signature");
            }
            save(hash,item);return item;
        }
    }
    JSONObject discardCreation(String hash)throws Exception {
        synchronized(LOCK){
            JSONObject item=read(hash);
            Payment.check(item.getBoolean("deployment")&&!item.optBoolean("everSubmitted")&&"prepared".equals(item.optString("state")),"This account creation may already be on the network.");
            return update(hash,"discarded","This phone discarded the creation before broadcasting it.",null,null,null);
        }
    }
    private void save(String hash,JSONObject item){
        Payment.check(db.edit().putString(hash,item.toString()).commit(),"Could not save the transaction on this phone.");
    }
}
