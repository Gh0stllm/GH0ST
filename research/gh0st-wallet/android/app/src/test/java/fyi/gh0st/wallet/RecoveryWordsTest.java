package fyi.gh0st.wallet;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;

/** Public incremental-byte test vectors cross-checked with @scure/bip39 and @noble/post-quantum. */
public final class RecoveryWordsTest {
    private static int passed;
    private static void check(boolean value) {
        if (!value) throw new AssertionError("Recovery check " + (passed + 1) + " failed");
        passed++;
    }
    private static void reject(String phrase) throws Exception {
        try { RecoveryWords.validate(phrase); }
        catch (IllegalArgumentException expected) { passed++; return; }
        throw new AssertionError("Invalid recovery words accepted");
    }
    public static void main(String[] args) throws Exception {
        String modern = "abandon amount liar amount expire adjust cage candy arch gather drum bullet absurd math era live bid rhythm alien crouch range attend journey unaware";
        String legacy = "abandon amount liar amount expire adjust cage candy arch gather drum bullet absurd math era live bid rib blossom silver man deal spin auto letter cattle case cancel end exact little never protect mad comfort ladder";
        String dictionary = String.join("\n",RecoveryWordlist.ENGLISH) + "\n";
        check(Payment.hex(MessageDigest.getInstance("SHA-256").digest(dictionary.getBytes(StandardCharsets.US_ASCII))).equals("0x2f5eed53a4727b4bf8880d8f3f199efc90e58503646d9ff8eff3a2ed3b24dbda"));
        for (String phrase : new String[]{modern,legacy}) {
            boolean newFormat = phrase.equals(modern);
            byte[] source = new byte[newFormat ? 32 : 48];
            for (int i=0; i<source.length; i++) source[i]=(byte)i;
            check(Arrays.equals(source,RecoveryWords.decode(phrase)));
            byte[] sk=RecoveryWords.signingKey(source);
            check((newFormat ? RecoveryWords.encode(source) : RecoveryWords.legacyWords(sk)).equals(phrase));
            String expected = newFormat ? "93afe72802a50b9129b055197a05111321fda4b787585b46b6f421291be849ac" : "202122232425262728292a2b2c2d2e2f990ce6298792b128846a8e4a3a68954c";
            check(Payment.hex(KeyMaterial.publicPart(sk)).equals("0x"+expected));
            check(Arrays.equals(source,RecoveryWords.decode("  "+phrase.toUpperCase(java.util.Locale.ROOT).replace(" ","\n ")+" ")));
            reject(phrase.replace("liar","invalidword"));
            reject(phrase.substring(phrase.indexOf(" ")+1));
        }
        reject(modern.replace("unaware","abandon"));
        reject(legacy.replace("ladder","abandon"));
        reject(legacy.replace(" rib "," abandon "));
        reject("");
        // The original version generated three random SLH-DSA seeds. Its full 64-byte key must round-trip.
        byte[] original=KeyMaterial.generate();
        check(Arrays.equals(original,RecoveryWords.signingKey(RecoveryWords.decode(RecoveryWords.legacyWords(original)))));
        for(int i=0;i<50;i++){
            byte[] entropy=KeyMaterial.random(32);
            check(Arrays.equals(entropy,RecoveryWords.decode(RecoveryWords.encode(entropy))));
        }
        System.out.println(passed+" recovery checks passed");
    }
}
