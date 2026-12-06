package fyi.gh0st.wallet;

import java.security.SecureRandom;
import java.util.Arrays;
import java.nio.charset.StandardCharsets;
import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import org.bouncycastle.crypto.generators.SLHDSAKeyPairGenerator;
import org.bouncycastle.crypto.params.SLHDSAKeyGenerationParameters;
import org.bouncycastle.crypto.params.SLHDSAPrivateKeyParameters;

final class KeyMaterial {
    static final int ITERATIONS=600000;
    static final String BACKUP="gh0st-wallet/android-backup-v1";
    static final SecureRandom rng=new SecureRandom();
    static byte[] generate() {
        SLHDSAKeyPairGenerator g=new SLHDSAKeyPairGenerator();
        g.init(new SLHDSAKeyGenerationParameters(rng,Payment.PARAMS));
        return ((SLHDSAPrivateKeyParameters)g.generateKeyPair().getPrivate()).getEncoded();
    }
    static byte[] publicPart(byte[] sk){Payment.check(sk.length==64,"Invalid signing key");return Arrays.copyOfRange(sk,32,64);}
    static byte[] random(int len){byte[] a=new byte[len];rng.nextBytes(a);return a;}
    static byte[] backupCrypt(int mode,byte[] raw,char[] pass,byte[] salt,byte[] iv,byte[] pub)throws Exception {
        Payment.check(pass.length>=14 && pass.length<=512,"Choose a passphrase of 14–512 characters");
        PBEKeySpec spec=new PBEKeySpec(pass,salt,ITERATIONS,256); byte[] derived=null;
        try {
            derived=SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
            Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(mode,new SecretKeySpec(derived,"AES"),new GCMParameterSpec(128,iv));
            c.updateAAD((BACKUP+"|SLH-DSA-SHA2-128s|"+Payment.hex(pub)).getBytes(StandardCharsets.UTF_8));
            return c.doFinal(raw);
        } finally {spec.clearPassword(); if(derived!=null)Arrays.fill(derived,(byte)0);}
    }
}
