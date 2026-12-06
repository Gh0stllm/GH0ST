package fyi.gh0st.wallet;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyProperties;
import android.os.Build;
import java.math.BigInteger;
import java.util.Arrays;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;

final class Vault {
    private static final String ALIAS=WalletNetwork.storage("gh0st.wallet.device-wrap.v1");
    private final SharedPreferences prefs;
    private static Vault shared;
    static synchronized Vault open(Context c){
        if(shared==null)shared=new Vault(c.getApplicationContext());
        return shared;
    }
    private Vault(Context c){prefs=c.getSharedPreferences(WalletNetwork.storage("local-vault-v1"),Context.MODE_PRIVATE);}
    synchronized String publicKey(){return prefs.getString("pub","");}
    synchronized boolean allowsStrongBiometrics() {
        if(Build.VERSION.SDK_INT<30)return false;
        try {
            KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            SecretKey key=(SecretKey)ks.getKey(ALIAS,null);
            if(key==null)return publicKey().isEmpty();
            SecretKeyFactory factory=SecretKeyFactory.getInstance(key.getAlgorithm(),"AndroidKeyStore");
            KeyInfo policy=(KeyInfo)factory.getKeySpec(key,KeyInfo.class);
            return (policy.getUserAuthenticationType() & KeyProperties.AUTH_BIOMETRIC_STRONG)!=0;
        }catch(Exception e){return false;}
    }
    synchronized boolean readyToSign(){
        String pk=publicKey();
        return !pk.isEmpty() && pk.equals(prefs.getString("device.checked.v1",""));
    }
    synchronized int recoveryWordCount(){return prefs.contains("phrase.iv.v1") ? 24 : 36;}
    synchronized String pinned(int chain){return prefs.getString("account."+chain,"");}
    synchronized void replacePin(String expectedOld,String verifiedAccount) {
        Payment.check(!publicKey().isEmpty(),"Create or restore a key first");
        String account=Payment.address(verifiedAccount);
        Payment.check(!account.equals(Payment.NATIVE),"Invalid payment account");
        Payment.check(pinned(Payment.ROBINHOOD).equals(expectedOld),"Pairing changed. Review the account again.");
        Payment.check(prefs.edit().putString("account."+Payment.ROBINHOOD,account).commit(),"Could not save pairing");
    }
    synchronized String feeAddress(){return prefs.getString("fee.address.v1","");}
    synchronized String enableFeeAddress()throws Exception {
        byte[] secret=load();
        try {
            String address=FeeSigner.address(secret);
            Payment.check(prefs.edit().putString("fee.address.v1",address).commit(),"Could not save gas payer address");
            return address;
        } finally { Arrays.fill(secret,(byte)0); }
    }
    synchronized String signOuter(String expectedFeeAddress,BigInteger nonce,BigInteger gasPrice,BigInteger gasLimit,
                                  String to,byte[] data)throws Exception {
        Payment.check(readyToSign(),"Unlock your wallet to sign.");
        Payment.check(feeAddress().equals(Payment.address(expectedFeeAddress)),"Gas payer changed. Review again.");
        Payment.check(data!=null&&data.length>0&&data.length<=49152,"Invalid transaction data");
        byte[] intent=data.clone();
        FeeSigner.checkIntent(pinned(Payment.ROBINHOOD),publicKey(),to,intent);
        byte[] secret=load();
        try { return FeeSigner.sign(secret,expectedFeeAddress,nonce,gasPrice,gasLimit,to,intent); }
        finally { Arrays.fill(secret,(byte)0); }
    }
    synchronized void pin(int chain,String account){
        String old=pinned(chain);
        Payment.check(old.isEmpty()||old.equals(account),"Another account is paired on this network");
        Payment.check(prefs.edit().putString("account."+chain,account).commit(),"Could not save pairing");
    }
    private static SecretKey wrapKey(boolean create)throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);SecretKey current=(SecretKey)ks.getKey(ALIAS,null);
        if(current!=null)return current;
        if(!create)throw new IllegalStateException("Device key unavailable. Restore your wallet with your recovery words or previous backup.");
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        KeyGenParameterSpec.Builder builder=new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setKeySize(256).setUserAuthenticationRequired(true);
        if(Build.VERSION.SDK_INT>=30)builder.setUserAuthenticationParameters(45,KeyProperties.AUTH_BIOMETRIC_STRONG|KeyProperties.AUTH_DEVICE_CREDENTIAL);
        else builder.setUserAuthenticationValidityDurationSeconds(45);
        gen.init(builder.build());return gen.generateKey();
    }
    private void requireCompatibleKey(String candidate) {
        String current=publicKey();
        Payment.check(current.isEmpty()||current.equals(candidate),"This backup’s public key differs from the key on this device.");
    }
    private static byte[] decrypt(SecretKey key,byte[] iv,byte[] aad,byte[] data)throws Exception {
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,iv));
        c.updateAAD(aad);
        return c.doFinal(data);
    }
    private static byte[] phraseAAD(String pk){
        return ("GH0ST / recovery entropy v1 / "+pk).getBytes(java.nio.charset.StandardCharsets.US_ASCII);
    }
    private static void checkSecret(byte[] sk,String expectedPublic){
        byte[] pub=KeyMaterial.publicPart(sk);
        Payment.check(Payment.hex(pub).equals(expectedPublic),"Stored signing key does not match this wallet.");
        byte[] challenge=KeyMaterial.random(32);
        Payment.check(Payment.verify(pub,challenge,Payment.sign(sk,challenge)),"Device key failed its signing check.");
    }
    synchronized void createWallet()throws Exception {
        Payment.check(publicKey().isEmpty(),"This device already has a wallet.");
        byte[] entropy=KeyMaterial.random(32);
        try { storeFromWords(entropy); } finally { Arrays.fill(entropy,(byte)0); }
    }
    synchronized void restoreWords(String words)throws Exception {
        byte[] entropy=RecoveryWords.decode(words);
        try { storeFromWords(entropy); } finally { Arrays.fill(entropy,(byte)0); }
    }
    private void storeFromWords(byte[] entropy)throws Exception {
        byte[] sk=RecoveryWords.signingKey(entropy);
        try { store(sk,entropy.length==32 ? entropy : null); } finally { Arrays.fill(sk,(byte)0); }
    }
    private void store(byte[] secret,byte[] entropy)throws Exception {
        String pk=Payment.hex(KeyMaterial.publicPart(secret));
        requireCompatibleKey(pk);
        SecretKey wrapping=wrapKey(true);
        byte[] pub=Payment.unhex(pk,32);
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,wrapping);c.updateAAD(pub);byte[] blob=c.doFinal(secret);
        byte[] iv=c.getIV(), roundTrip=decrypt(wrapping,iv,pub,blob);
        try { checkSecret(roundTrip,pk); } finally { Arrays.fill(roundTrip,(byte)0); }
        SharedPreferences.Editor edit=prefs.edit().putString("pub",pk).putString("wrapped",Payment.hex(blob))
                .putString("iv",Payment.hex(iv)).putString("device.checked.v1",pk)
                .putString("fee.address.v1",FeeSigner.address(secret));
        if(entropy!=null){
            Cipher phrase=Cipher.getInstance("AES/GCM/NoPadding");
            byte[] aad=phraseAAD(pk);
            phrase.init(Cipher.ENCRYPT_MODE,wrapping);phrase.updateAAD(aad);
            byte[] encrypted=phrase.doFinal(entropy);
            byte[] check=decrypt(wrapping,phrase.getIV(),aad,encrypted);
            try { Payment.check(java.security.MessageDigest.isEqual(check,entropy),"Could not verify recovery words."); }
            finally { Arrays.fill(check,(byte)0); }
            edit.putString("phrase.iv.v1",Payment.hex(phrase.getIV())).putString("phrase.wrapped.v1",Payment.hex(encrypted));
        }
        Payment.check(edit.commit(),"Could not save wallet on this phone.");
    }
    synchronized String recoveryWords()throws Exception {
        if(recoveryWordCount()==36){
            byte[] sk=load();
            try { return RecoveryWords.legacyWords(sk); } finally { Arrays.fill(sk,(byte)0); }
        }
        byte[] entropy=decrypt(wrapKey(false),Payment.unhex(prefs.getString("phrase.iv.v1",""),12),
                phraseAAD(publicKey()),Payment.unhex(prefs.getString("phrase.wrapped.v1",""),48));
        try { return RecoveryWords.encode(entropy); } finally { Arrays.fill(entropy,(byte)0); }
    }
    synchronized void checkDeviceKey()throws Exception {
        if(readyToSign())return;
        byte[] sk=load();
        try {
            String pk=publicKey();
            checkSecret(sk,pk);
            String payer=FeeSigner.address(sk);
            Payment.check(feeAddress().isEmpty() || feeAddress().equals(payer),"Network fee address does not match this wallet.");
            Payment.check(prefs.edit().putString("fee.address.v1",payer).putString("device.checked.v1",pk).commit(),
                    "Could not save the verified device key.");
        } finally { Arrays.fill(sk,(byte)0); }
    }
    synchronized byte[] load()throws Exception {
        String pk=publicKey();Payment.check(!pk.isEmpty(),"Create or restore a key first");
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,wrapKey(false),new GCMParameterSpec(128,Payment.unhex(prefs.getString("iv",""),12)));
        c.updateAAD(Payment.unhex(pk,32));return c.doFinal(Payment.unhex(prefs.getString("wrapped",""),80));
    }
    synchronized BackupEnvelope checkRestoreFile(String json) {
        BackupEnvelope backup=BackupEnvelope.parse(json);
        requireCompatibleKey(backup.publicKeyHex());
        return backup;
    }
    synchronized void restore(BackupEnvelope backup,char[] pass)throws Exception {
        byte[] sk=backup.decrypt(pass);
        try {
          byte[] pub=KeyMaterial.publicPart(sk);
          Payment.check(backup.publicKeyHex().equals(Payment.hex(pub)),"Backup key mismatch");
          store(sk,null);
        } finally{Arrays.fill(sk,(byte)0);}
    }
}
