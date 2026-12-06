package fyi.gh0st.wallet;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Locale;
import org.bouncycastle.crypto.digests.KeccakDigest;
import org.bouncycastle.crypto.params.SLHDSAParameters;
import org.bouncycastle.crypto.params.SLHDSAPrivateKeyParameters;
import org.bouncycastle.crypto.params.SLHDSAPublicKeyParameters;
import org.bouncycastle.crypto.signers.SLHDSASigner;
import org.bouncycastle.crypto.params.ParametersWithRandom;
import java.security.SecureRandom;

final class Payment {
    static final int ROBINHOOD=WalletNetwork.id();
    static final String SCHEMA="gh0st-wallet/payment-v1", SIGNATURE="gh0st-wallet/signature-v1";
    static final String NATIVE="0x0000000000000000000000000000000000000000";
    static final SLHDSAParameters PARAMS=SLHDSAParameters.sha2_128s;
    final int chainId;
    final String account, token, recipient, amount, nonce, expiry;

    Payment(int network,String account,String token,String recipient,String amount,String nonce,String expiry) {
        check(network==ROBINHOOD,"Unsupported network");
        this.chainId=network; this.account=address(account); this.token=address(token); this.recipient=address(recipient);
        check(!this.account.equals(NATIVE) && !this.recipient.equals(NATIVE),"Zero account or recipient");
        check(!this.account.equals(this.recipient),"Recipient must differ from this account");
        this.amount=uint256(amount); this.nonce=uint256(nonce); this.expiry=uint256(expiry);
        check(!this.amount.equals("0") && !this.expiry.equals("0"),"Amount and expiry must be positive");
    }
    static Payment fromForm(String account,String token,String recipient,String amount,String nonce,String expiry){
        boolean nativeAsset=token.isEmpty();
        check(nativeAsset||!NATIVE.equals(address(token)),"Leave the token field empty for native ETH");
        return new Payment(ROBINHOOD,account,nativeAsset?NATIVE:token,recipient,nativeAsset?nativeUnits(amount):amount,nonce,expiry);
    }
    void requireLive(long now) {check(new BigInteger(expiry).compareTo(BigInteger.valueOf(now))>0,"Request expired");}
    String network(){return WalletNetwork.label("Robinhood Chain");}
    String quantity(){return token.equals(NATIVE)?new BigDecimal(new BigInteger(amount),18).stripTrailingZeros().toPlainString()+" ETH":amount+" token base units";}
    byte[] digest() {
        byte[] domain=keccak(hashText("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),hashText("GH0ST Wallet"),hashText("1"),word(""+chainId),wordAddr(account));
        byte[] body=keccak(hashText("Payment(address token,address recipient,uint256 amount,uint256 nonce,uint256 expiry)"),wordAddr(token),wordAddr(recipient),word(amount),word(nonce),word(expiry));
        return keccak(new byte[]{0x19,0x01},domain,body);
    }
    static byte[] sign(byte[] secret,byte[] digest) {
        check(secret.length==64 && digest.length==32,"Invalid signer or digest");
        SLHDSASigner sig=new SLHDSASigner(); sig.init(true,new ParametersWithRandom(new SLHDSAPrivateKeyParameters(PARAMS,secret),new SecureRandom()));
        return sig.generateSignature(digest);
    }
    static boolean verify(byte[] pub,byte[] digest,byte[] signature) {
        if(pub==null || pub.length!=32 || digest==null || digest.length!=32 || signature==null || signature.length!=7856)return false;
        SLHDSASigner v=new SLHDSASigner(); v.init(false,new SLHDSAPublicKeyParameters(PARAMS,pub));
        return v.verifySignature(digest,signature);
    }
    static String address(String input) {
        check(input!=null && input.matches("0x[0-9a-fA-F]{40}"),"Invalid 20-byte address");
        String s=input.substring(2),lower=s.toLowerCase(Locale.ROOT);
        if(!s.equals(lower) && !s.equals(s.toUpperCase(Locale.ROOT))) {
            String hash=hex(hashText(lower)).substring(2);
            for(int i=0;i<s.length();i++) if(lower.charAt(i)>='a')
                check(Character.isUpperCase(s.charAt(i))==(Character.digit(hash.charAt(i),16)>=8),"Invalid address checksum");
        }
        return "0x"+lower;
    }
    static String nativeUnits(String value) {
        check(value!=null && value.length()<=80 && value.matches("(0|[1-9][0-9]*)(\\.[0-9]{1,18})?"),"Enter ETH with up to 18 decimal places");
        return uint256(new BigDecimal(value).movePointRight(18).toBigIntegerExact().toString());
    }
    static String uint256(String x){check(x!=null && x.matches("0|[1-9][0-9]{0,77}") && new BigInteger(x).bitLength()<=256,"Use a whole unsigned value in decimal");return x;}
    static byte[] word(String x){byte[] b=new BigInteger(x).toByteArray(),r=new byte[32];int n=Math.min(32,b.length);System.arraycopy(b,b.length-n,r,32-n,n);return r;}
    static byte[] wordAddr(String s){byte[] b=unhex(s,20),r=new byte[32];System.arraycopy(b,0,r,12,20);return r;}
    static byte[] hashText(String text){return keccak(text.getBytes(StandardCharsets.UTF_8));}
    static byte[] keccak(byte[]... values){KeccakDigest d=new KeccakDigest(256);for(byte[] v:values)d.update(v,0,v.length);byte[] out=new byte[32];d.doFinal(out,0);return out;}
    static String hex(byte[] b){char[] out=new char[b.length*2+2];out[0]='0';out[1]='x';char[] c="0123456789abcdef".toCharArray();for(int i=0;i<b.length;i++){out[2+i*2]=c[(b[i]&255)>>4];out[3+i*2]=c[b[i]&15];}return new String(out);}
    static byte[] unhex(String s,int len){check(s!=null && s.length()==len*2+2 && s.matches("0x[0-9a-fA-F]+"),"Malformed hexadecimal value");byte[] v=new byte[len];for(int i=0;i<len;i++)v[i]=(byte)Integer.parseInt(s.substring(2+i*2,4+i*2),16);return v;}
    static void check(boolean ok,String msg){if(!ok)throw new IllegalArgumentException(msg);}
}
