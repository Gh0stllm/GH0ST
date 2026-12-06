package fyi.gh0st.wallet;

import java.util.Map;
import javax.crypto.Cipher;

/** A checked snapshot of the selected encrypted file. Authentication follows credential entry. */
final class BackupEnvelope {
    private static final String[] FIELDS = {"schema", "publicKey", "salt", "iv", "ciphertext"};
    private final byte[] publicKey, salt, iv, ciphertext;

    private BackupEnvelope(Map<String, String> fields) {
        publicKey = Payment.unhex(fields.get("publicKey"), 32);
        salt = Payment.unhex(fields.get("salt"), 16);
        iv = Payment.unhex(fields.get("iv"), 12);
        ciphertext = Payment.unhex(fields.get("ciphertext"), 80);
    }

    static BackupEnvelope parse(String json) {
        try {
            Map<String, String> fields = Payload.parse(json, FIELDS, "");
            Payment.check(KeyMaterial.BACKUP.equals(fields.get("schema")), "Unknown backup format");
            return new BackupEnvelope(fields);
        } catch (Exception e) {
            throw new IllegalArgumentException("Choose an encrypted GH0ST Wallet backup. This file has an invalid or unsupported backup format.", e);
        }
    }

    String publicKeyHex() {
        return Payment.hex(publicKey);
    }

    byte[] decrypt(char[] passphrase) throws Exception {
        return KeyMaterial.backupCrypt(Cipher.DECRYPT_MODE, ciphertext, passphrase, salt, iv, publicKey);
    }
}
