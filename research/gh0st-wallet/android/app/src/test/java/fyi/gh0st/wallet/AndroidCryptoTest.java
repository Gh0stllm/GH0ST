package fyi.gh0st.wallet;

import java.util.Arrays;
import java.math.BigInteger;
import javax.crypto.Cipher;
import javax.crypto.AEADBadTagException;

public final class AndroidCryptoTest {
    static int checks;
    static void ok(boolean value) {if(!value)throw new AssertionError();checks++;}
    static void rejects(Runnable r){try{r.run();}catch(IllegalArgumentException expected){checks++;return;}throw new AssertionError("Expected rejection");}
    static void rejectsBackup(byte[] blob,char[] pass,byte[] salt,byte[] iv,byte[] pub)throws Exception {
        try{KeyMaterial.backupCrypt(Cipher.DECRYPT_MODE,blob,pass,salt,iv,pub);}
        catch(AEADBadTagException expected){checks++;return;}
        throw new AssertionError("Unexpected successful backup decryption");
    }
    public static void main(String[] args)throws Exception {
        String a="0x1111111111111111111111111111111111111111",b="0x2222222222222222222222222222222222222222";
        Payment p=new Payment(4663,a,Payment.NATIVE,b,"1000000000000000000","0","1800000000");
        ok(Payment.hex(p.digest()).equals("0x63833635bc482e319a1bbdcf2ff4118710bd2c5cb681290f234a563a062a6946"));
        ok(p.quantity().equals("1 ETH"));
        ok(Payment.nativeUnits("0.000000000000000001").equals("1"));
        ok(Payment.nativeUnits("1.25").equals("1250000000000000000"));
        String token="0x3333333333333333333333333333333333333333";
        Payment coin=Payment.fromForm(a,token,b,"123456","42","1800000000");
        ok(Payment.hex(coin.digest()).equals("0x84244d705bc9425aedaab79b2b81035e1b68fd3cd0f0011779ac0a433b4ef880"));
        ok(coin.quantity().equals("123456 token base units"));
        ok(Arrays.equals(Payment.fromForm(a,"",b,"1","0","1800000000").digest(),p.digest()));
        rejects(()->Payment.fromForm(a,Payment.NATIVE,b,"1","0","1800000000"));
        rejects(()->Payment.fromForm(a,token,b,"1.2","0","1800000000"));
        BigInteger limit=BigInteger.ONE.shiftLeft(256);
        String max=limit.subtract(BigInteger.ONE).toString();
        Payment largest=new Payment(4663,a,Payment.NATIVE,b,max,max,max);
        ok(Payment.nativeUnits(largest.quantity().replace(" ETH","")).equals(max));
        ok(largest.digest().length==32);
        rejects(()->Payment.uint256(limit.toString()));
        p.requireLive(1799999999L);
        rejects(()->p.requireLive(1800000001L));
        rejects(()->Payment.nativeUnits("0.0000000000000000001"));
        rejects(()->Payment.nativeUnits("1e3"));
        rejects(()->new Payment(1,a,Payment.NATIVE,b,"1","0","1800000000"));
        rejects(()->new Payment(4663001,a,Payment.NATIVE,b,"1","0","1800000000"));
        rejects(()->new Payment(4663,a,Payment.NATIVE,a,"1","0","1800000000"));
        rejects(()->new Payment(4663,a,Payment.NATIVE,b,"1","0","0"));
        rejects(()->new Payment(4663,a,Payment.NATIVE,b,"01","0","1800000000"));
        rejects(()->new Payment(4663,a,Payment.NATIVE,b,"-1","0","1800000000"));
        rejects(()->p.requireLive(1800000000L));
        Payment.address("0x5Aeda56215b167893e80B4fE645BA6d5Bab767DE".toLowerCase(java.util.Locale.ROOT));
        rejects(()->Payment.address("0x5Aeda56215b167893e80B4fE645BA6d5Bab767DE"));
        byte[] key=KeyMaterial.generate(),pub=KeyMaterial.publicPart(key), signature=Payment.sign(key,p.digest()); 
        ok(key.length==64 && pub.length==32 && signature.length==7856 && Payment.verify(pub,p.digest(),signature));
        byte[] changed=p.digest();changed[0]^=1;ok(!Payment.verify(pub,changed,signature));
        ok(!Payment.verify(pub,coin.digest(),signature));
        ok(!Payment.verify(pub,p.digest(),Arrays.copyOf(signature,signature.length-1)));
        ok(!Payment.verify(Arrays.copyOf(pub,31),p.digest(),signature));
        ok(!Payment.verify(pub,Arrays.copyOf(p.digest(),31),signature));
        byte[] salt=KeyMaterial.random(16),iv=KeyMaterial.random(12);char[] pass="development-only password".toCharArray(); 
        byte[] enc=KeyMaterial.backupCrypt(Cipher.ENCRYPT_MODE,key,pass,salt,iv,pub);
        byte[] restored=KeyMaterial.backupCrypt(Cipher.DECRYPT_MODE,enc,pass,salt,iv,pub);
        ok(Arrays.equals(key,restored));ok(Payment.verify(pub,p.digest(),Payment.sign(restored,p.digest())));
        char[] wrong="another development pass".toCharArray();
        rejectsBackup(enc,wrong,salt,iv,pub);
        Arrays.fill(wrong,'\0');
        byte[] otherPub=pub.clone();otherPub[0]^=1;
        rejectsBackup(enc,pass,salt,iv,otherPub);
        enc[3]^=1;rejectsBackup(enc,pass,salt,iv,pub);
        Arrays.fill(restored,(byte)0);Arrays.fill(key,(byte)0);Arrays.fill(pass,'\0');
        System.out.println(checks+" Android signing and backup assertions passed.");
    }
}
