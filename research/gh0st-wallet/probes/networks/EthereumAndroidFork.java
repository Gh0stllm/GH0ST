package fyi.gh0st.wallet;
import java.math.BigInteger;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONObject;

/** Host execution of the Android transaction path, exclusively against a local Anvil fork. */
public final class EthereumAndroidFork {
    static { WalletNetwork.ethereum=true; }
    private static final RobinhoodRpc rpc = new RobinhoodRpc("http://127.0.0.1:18575");
    private static final RobinhoodChain chain = new RobinhoodChain(rpc);
    static Object call(String method,Object... args)throws Exception{
        JSONArray params=new JSONArray();for(Object value:args)params.put(value);
        return rpc.request(method,params);
    }
    static void send(byte[] key,String pinned,RobinhoodChain.Quote quote)throws Exception{
        chain.recheck(quote);
        byte[] data=ChainCodec.bytes(quote.data);
        FeeSigner.checkIntent(pinned,quote.publicKey,quote.to,data);
        String raw=FeeSigner.sign(key,quote.from,quote.nonce,quote.gasPrice,quote.gasLimit,quote.to,data);
        String hash=chain.broadcast(raw);
        JSONObject receipt=receipt(hash);
        Payment.check("0x1".equals(receipt.getString("status")),"Mined transaction failed");
        System.out.println("Fork receipt "+hash);
    }
    static BigInteger balance(String token,String owner)throws Exception{
        String raw=(String)call("eth_call",new JSONObject().put("to",token).put("data","0x70a08231"+ChainCodec.addrWord(owner)),"latest");
        return new BigInteger(raw.substring(2),16);
    }
    static JSONObject receipt(String hash)throws Exception{
        for(int i=0;i<240;i++){
            Object receipt=call("eth_getTransactionReceipt",hash);
            if(receipt instanceof JSONObject)return (JSONObject)receipt;
            Thread.sleep(250);
        }
        throw new AssertionError("Missing fork receipt for "+hash);
    }
    public static void main(String[] args)throws Exception{
        WalletNetwork.ethereum=true;
        Payment.check(call("anvil_nodeInfo") instanceof JSONObject && "0x1".equals(call("eth_chainId")),"Expected a local Ethereum fork");
        byte[] key=KeyMaterial.generate();
        try{
            String pub=Payment.hex(KeyMaterial.publicPart(key)),payer=FeeSigner.address(key);
            call("anvil_setBalance",payer,"0xde0b6b3a7640000");
            RobinhoodChain.Quote deployment=chain.quoteDeployment(payer,pub,5);
            send(key,"",deployment);
            String owner=deployment.account,recipient="0x1000000000000000000000000000000000098302";
            Payment.check(chain.attest(owner,pub).version==5,"Wrong deployed account");
            call("anvil_setBalance",owner,"0x1000000000000");
            String expiry=String.valueOf(Long.parseLong(((JSONObject)call("eth_getBlockByNumber","latest",false)).getString("timestamp").substring(2),16)+3600);
            JSONObject request=new JSONObject().put("from",owner).put("to",recipient).put("chainId","0x1").put("value","0x19");
            DappEnvelope envelope=new DappEnvelope(request,owner);
            Payment payment=new Payment(1,owner,Payment.NATIVE,envelope.target,envelope.value.toString(),"0",expiry);
            send(key,owner,chain.quotePayment(payer,payment,pub,Payment.hex(Payment.sign(key,payment.digest()))));
            String donor=((JSONArray)call("eth_accounts")).getString(0);
            String weth=DexRouter.WETH, usdc=DexRouter.USDG;
            BigInteger amount=new BigInteger("1000000000000000");
            receipt((String)call("eth_sendTransaction",new JSONObject().put("from",donor).put("to",weth).put("data","0xd0e30db0").put("value","0x"+amount.toString(16))));
            receipt((String)call("eth_sendTransaction",new JSONObject().put("from",donor).put("to",weth).put("data","0xa9059cbb"+ChainCodec.addrWord(owner)+ChainCodec.uintWord(amount))));
            int nonce=1;
            for(String[] pair:new String[][]{{"0","42"},{"42","0"}}){
                WalletAction action=WalletAction.approval(owner,weth,recipient,pair[0],pair[1],String.valueOf(nonce++),expiry);
                send(key,owner,chain.quoteAction(payer,action,pub,Payment.hex(Payment.sign(key,action.digest()))));
                Payment.check(chain.allowance(weth,owner,recipient).toString().equals(pair[1]),"Incorrect ERC-20 allowance");
            }
            String minOut=DexRouter.quote(chain,weth,usdc,amount,500).multiply(BigInteger.valueOf(99)).divide(BigInteger.valueOf(100)).toString();
            WalletAction swap=WalletAction.swap(owner,DexRouter.ROUTER,weth,usdc,500,amount.toString(),minOut,"0","3",expiry);
            send(key,owner,chain.quoteAction(payer,swap,pub,Payment.hex(Payment.sign(key,swap.digest()))));
            Payment.check(balance(usdc,owner).compareTo(new BigInteger(minOut))>=0 && balance(weth,owner).signum()==0,"Incorrect swap settlement");
            Payment.check(chain.allowance(weth,owner,DexRouter.ROUTER).signum()==0,"Router allowance remained");
            System.out.println("PASS: native Android account deployment, dapp payment, approval, revocation and WETH/USDC swap.");
        }finally{Arrays.fill(key,(byte)0);}
    }
}
