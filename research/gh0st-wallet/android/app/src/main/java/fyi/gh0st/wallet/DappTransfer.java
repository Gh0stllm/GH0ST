package fyi.gh0st.wallet;

import java.math.BigInteger;
import org.json.JSONObject;

/** The two operations representable by all versions of the Robinhood wallet account. */
final class DappTransfer {
    final String from,token,recipient,amount;
    private DappTransfer(String from,String token,String recipient,BigInteger amount){
        Payment.check(!from.equals(recipient)&&!Payment.NATIVE.equals(recipient),"Choose another nonzero recipient.");
        Payment.check(amount.signum()>0,"The payment must have a positive amount.");
        this.from=from;this.token=token;this.recipient=recipient;this.amount=amount.toString();
    }
    static DappTransfer decode(JSONObject tx,String expected)throws Exception{
        return decode(new DappEnvelope(tx,expected));
    }
    static DappTransfer decode(DappEnvelope env){
        if("0x".equals(env.data))return new DappTransfer(env.from,Payment.NATIVE,env.target,env.value);
        Payment.check(env.calls("0xa9059cbb"),"This request is not an ETH or ERC-20 transfer.");
        env.exactWords(2);
        return new DappTransfer(env.from,env.target,env.address(0),env.number(1));
    }
}
