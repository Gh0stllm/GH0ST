package fyi.gh0st.wallet;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Locale;

final class ChainCodec {
    static final String ZERO_WORD = uintWord(BigInteger.ZERO);
    static final String VERIFIER = WalletNetwork.choose("0x891b273174f1f29653841ff209111227cc3b7d72","0xc4cb2307c77cb3962cd68d0d8cd5045313dff7fb");
    static final String VERIFIER_HASH = "0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700";
    static final String WALLET_HASH = "0x9799ed783bf694f595a4d98781706127cec646cda43f69b3428ed46a49efef51";
    static final String PAID_TOPIC = Payment.hex(Payment.hashText("Paid(bytes32,uint256,address,address,uint256)"));
    static final String PAYMENT_TUPLE = "(address,address,uint256,uint256,uint256)";

    static byte[] bytes(String hex) {
        boolean valid = hex != null && hex.startsWith("0x") && (hex.length() & 1) == 0;
        Payment.check(valid && hex.length() <= 262146, "Invalid hexadecimal data.");
        byte[] out = new byte[(hex.length() - 2) / 2];
        for (int i=0; i<out.length; i++) {
            char a=hex.charAt(2+i*2), b=hex.charAt(3+i*2);
            int high=Character.digit(a,16), low=Character.digit(b,16);
            Payment.check(a<128 && b<128 && high>=0 && low>=0,"Invalid hexadecimal data.");
            out[i]=(byte)(high*16+low);
        }
        return out;
    }
    static String hash(String hex) { return Payment.hex(Payment.keccak(bytes(hex))); }
    static String selector(String signature) { return Payment.hex(Payment.hashText(signature)).substring(0,10); }
    static String uintWord(BigInteger n) {
        Payment.check(n!=null && n.signum()>=0 && n.bitLength()<=256, "Invalid integer for contract.");
        return Payment.hex(Payment.word(n.toString())).substring(2);
    }
    static String word(String hex) {
        Payment.unhex(hex,32);
        return hex.substring(2).toLowerCase(Locale.ROOT);
    }
    static String addrWord(String address) { return Payment.hex(Payment.wordAddr(Payment.address(address))).substring(2); }
    static String tuple(Payment p) {
        return addrWord(p.token)+addrWord(p.recipient)+uintWord(new BigInteger(p.amount))+uintWord(new BigInteger(p.nonce))+uintWord(new BigInteger(p.expiry));
    }
    static String encodePayment(Payment p,String signature) {
        byte[] sig=Payment.unhex(signature,7856);
        // Five static tuple words and a dynamic offset, followed by length and padded SLH-DSA bytes.
        String padding=uintWord(BigInteger.ZERO).substring(0,((32-sig.length%32)%32)*2);
        return selector("executePayment("+PAYMENT_TUPLE+",bytes)")+tuple(p)+uintWord(BigInteger.valueOf(6*32))+
                uintWord(BigInteger.valueOf(sig.length))+signature.substring(2).toLowerCase(Locale.ROOT)+padding;
    }
    static String deployment(String publicKey) {
        return deployment(publicKey,1);
    }
    static String deployment(String publicKey,int version) {
        Payment.check(version==1||version==2||version==4||version==5,"Unsupported wallet version.");
        String primary = word(publicKey);
        Payment.check(!primary.equals(ZERO_WORD), "A nonzero device signing key is required.");
        // Fixed single-signer policy, no second key and no spending limits.
        return (version==5?(WalletNetwork.ethereum?EthereumCreationV5.CODE:WalletCreationV5.CODE):version==4?WalletCreationV4.CODE:version==1?WalletCreation.CODE:WalletCreationV2.CODE)+addrWord(VERIFIER)+primary+ZERO_WORD+ZERO_WORD+uintWord(BigInteger.valueOf(5*32))+ZERO_WORD;
    }
    static String createAddress(String from,BigInteger nonce) {
        byte[] address=Payment.unhex(Payment.address(from),20);
        Payment.check(nonce.signum()>=0 && nonce.bitLength()<=256, "Invalid fee-account nonce.");
        byte[] number=nonce.toByteArray();
        if(number[0]==0) number=Arrays.copyOfRange(number,1,number.length);
        boolean single=number.length==1 && (number[0]&255)<128;
        int payload=21+number.length+(single?0:1);
        byte[] encoded=new byte[payload+1];
        encoded[0]=(byte)(0xc0+payload);
        encoded[1]=(byte)0x94;
        System.arraycopy(address,0,encoded,2,20);
        int offset=22;
        if(!single)encoded[offset++]=(byte)(0x80+number.length);
        System.arraycopy(number,0,encoded,offset,number.length);
        return Payment.hex(Arrays.copyOfRange(Payment.keccak(encoded),12,32));
    }
    static final class Keys {
        final String verifier,primary,second,threshold;
        final int version;
        Keys(String verifier,String primary,String second,String threshold,int version) {
            this.version=version;this.verifier=verifier; this.primary=primary; this.second=second; this.threshold=threshold;
        }
    }
    private static String immutable(byte[] code,byte[] masked,int... locations) {
        byte[] expected=Arrays.copyOfRange(code,locations[0],locations[0]+32);
        for(int offset:locations) {
            Payment.check(Arrays.equals(expected,Arrays.copyOfRange(code,offset,offset+32)), "Inconsistent account keys.");
            Arrays.fill(masked,offset,offset+32,(byte)0);
        }
        return Payment.hex(expected);
    }
    static Keys decodeWallet(String runtime) {
        boolean v5=runtime!=null&&runtime.length()==2+(WalletNetwork.ethereum?EthereumCreationV5.RUNTIME_BYTES:WalletCreationV5.RUNTIME_BYTES)*2;
        boolean v4=!WalletNetwork.ethereum&&runtime!=null&&runtime.length()==2+WalletCreationV4.RUNTIME_BYTES*2;
        boolean v2=!WalletNetwork.ethereum&&runtime!=null&&runtime.length()==2+WalletCreationV2.RUNTIME_BYTES*2;
        Payment.check(v5||v4||v2||!WalletNetwork.ethereum&&runtime!=null&&runtime.length()==2+3765*2,"This address has no recognized GH0ST smart account.");
        byte[] code=bytes(runtime), masked=code.clone();
        String verifier=immutable(code,masked,v5?(WalletNetwork.ethereum?EthereumCreationV5.VERIFIER_OFFSETS:WalletCreationV5.VERIFIER_OFFSETS):v4?WalletCreationV4.VERIFIER_OFFSETS:v2?WalletCreationV2.VERIFIER_OFFSETS:new int[]{876,3425});
        String primary=immutable(code,masked,v5?(WalletNetwork.ethereum?EthereumCreationV5.PRIMARY_OFFSETS:WalletCreationV5.PRIMARY_OFFSETS):v4?WalletCreationV4.PRIMARY_OFFSETS:v2?WalletCreationV2.PRIMARY_OFFSETS:new int[]{736,2288});
        String second=immutable(code,masked,v5?(WalletNetwork.ethereum?EthereumCreationV5.SECOND_OFFSETS:WalletCreationV5.SECOND_OFFSETS):v4?WalletCreationV4.SECOND_OFFSETS:v2?WalletCreationV2.SECOND_OFFSETS:new int[]{442,678,1122});
        String threshold=immutable(code,masked,v5?(WalletNetwork.ethereum?EthereumCreationV5.THRESHOLD_OFFSETS:WalletCreationV5.THRESHOLD_OFFSETS):v4?WalletCreationV4.THRESHOLD_OFFSETS:v2?WalletCreationV2.THRESHOLD_OFFSETS:new int[]{620,1192});
        Payment.check(Payment.hex(Payment.keccak(masked)).equals(v5?(WalletNetwork.ethereum?EthereumCreationV5.RUNTIME_HASH:WalletCreationV5.RUNTIME_HASH):v4?WalletCreationV4.RUNTIME_HASH:v2?WalletCreationV2.RUNTIME_HASH:WALLET_HASH) && verifier.startsWith("0x000000000000000000000000"),
                "Account code differs from the supported GH0ST release.");
        Payment.check(!primary.equals("0x"+ZERO_WORD) && !primary.equals(second) && second.equals("0x"+ZERO_WORD)==threshold.equals("0x"+ZERO_WORD),
                "Invalid account key configuration.");
        return new Keys("0x"+verifier.substring(26),primary,second,threshold,v5?5:v4?4:v2?2:1);
    }
    static String symbol(String encoded) {
        byte[] data=bytes(encoded);
        int start=0, length=data.length;
        if(length!=32) {
            if(length<64 || !new BigInteger(1,Arrays.copyOfRange(data,0,32)).equals(BigInteger.valueOf(32))) return "Token";
            BigInteger n=new BigInteger(1,Arrays.copyOfRange(data,32,64));
            if(n.bitLength()>5 || n.intValue()>data.length-64) return "Token";
            start=64; length=n.intValue();
        } else {
            while(length>0 && data[length-1]==0) length--;
        }
        String symbol=new String(data,start,length,StandardCharsets.US_ASCII);
        // Never let token metadata impersonate UI or introduce control characters.
        return symbol.matches("[A-Za-z0-9._-]{1,16}")?symbol:"Token";
    }
    static String tokenName(String encoded){
        // ERC-20 metadata may use a dynamic string or a legacy bytes32.
        if(encoded==null||encoded.length()>386)return "";
        byte[] data=bytes(encoded);
        int offset=0,size=data.length;
        if(size==32){
            while(size>0&&data[size-1]==0)size--;
        }else{
            if(size<64||!BigInteger.valueOf(32).equals(new BigInteger(1,Arrays.copyOfRange(data,0,32))))return "";
            BigInteger length=new BigInteger(1,Arrays.copyOfRange(data,32,64));
            if(length.compareTo(BigInteger.valueOf(128))>0||length.intValue()>size-64)return "";
            offset=64;size=length.intValue();
        }
        String name=new String(data,offset,size,StandardCharsets.UTF_8).trim();
        return name.matches("[\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N} .,&'’()_+/$•:–-]{0,63}")?name:"";
    }
    private ChainCodec() {}
}
