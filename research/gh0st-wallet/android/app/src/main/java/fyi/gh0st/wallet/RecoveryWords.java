package fyi.gh0st.wallet;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;
import org.bouncycastle.crypto.digests.SHAKEDigest;
import org.bouncycastle.crypto.params.SLHDSAKeyGenerationParameters;
import org.bouncycastle.crypto.generators.SLHDSAKeyPairGenerator;
import org.bouncycastle.crypto.params.SLHDSAPrivateKeyParameters;

/** BIP-39 word encoding of 256 random bits, with a GH0ST-specific PQ key derivation. */
final class RecoveryWords {
    private RecoveryWords() {}
    private static final byte[] DOMAIN = "GH0ST / Robinhood 4663 / SLH-DSA-SHA2-128s / words v1\0".getBytes(StandardCharsets.US_ASCII);

    static String encode(byte[] entropy) throws Exception {
        Payment.check(entropy.length == 32, "Recovery needs 256 bits of entropy");
        return encodeGroup(entropy);
    }

    static String legacyWords(byte[] signingKey) throws Exception {
        Payment.check(signingKey.length == 64, "Invalid device key");
        byte[] first = Arrays.copyOfRange(signingKey, 0, 24);
        byte[] second = Arrays.copyOfRange(signingKey, 24, 48);
        try { return encodeGroup(first) + " " + encodeGroup(second); }
        finally { Arrays.fill(first, (byte)0); Arrays.fill(second, (byte)0); }
    }

    private static String encodeGroup(byte[] entropy) throws Exception {
        int entropyBytes = entropy.length;
        int bitCount = entropyBytes * 8 + entropyBytes / 4;
        byte[] bits = Arrays.copyOf(entropy, entropyBytes + 1);
        try {
            bits[entropyBytes] = MessageDigest.getInstance("SHA-256").digest(entropy)[0];
            StringBuilder phrase = new StringBuilder();
            for (int pos = 0; pos < bitCount; pos += 11) {
                int index = 0;
                for (int i = pos; i < pos + 11; i++)
                    index = (index << 1) | ((bits[i / 8] >>> (7 - i % 8)) & 1);
                if (pos > 0) phrase.append(' ');
                phrase.append(RecoveryWordlist.ENGLISH[index]);
            }
            return phrase.toString();
        } finally { Arrays.fill(bits, (byte)0); }
    }

    static byte[] decode(String phrase) throws Exception {
        Payment.check(phrase != null && phrase.length() <= 640, "Enter the recovery words from your GH0ST wallet.");
        String[] words = phrase.trim().toLowerCase(Locale.ROOT).split("\\s+");
        if (words.length == 24) return decodeGroup(words, 0, 24);
        Payment.check(words.length == 36, "Enter all 24 or 36 GH0ST recovery words in their original order.");
        byte[] first = decodeGroup(words, 0, 18);
        try {
            byte[] second = decodeGroup(words, 18, 18);
            try {
                byte[] seeds = Arrays.copyOf(first, 48);
                System.arraycopy(second, 0, seeds, 24, 24);
                return seeds;
            } finally { Arrays.fill(second, (byte)0); }
        } finally { Arrays.fill(first, (byte)0); }
    }

    private static byte[] decodeGroup(String[] words, int start, int count) throws Exception {
        int bytes = count * 4 / 3;
        byte[] bits = new byte[bytes + 1];
        byte[] entropy = null;
        try {
            int pos = 0;
            for (int i = start; i < start + count; i++) {
                int index = Arrays.binarySearch(RecoveryWordlist.ENGLISH, words[i]);
                Payment.check(index >= 0, "Check the spelling of recovery word " + (i + 1) + ".");
                for (int shift = 10; shift >= 0; shift--, pos++)
                    bits[pos / 8] |= (byte)(((index >>> shift) & 1) << (7 - pos % 8));
            }
            entropy = Arrays.copyOf(bits, bytes);
            int checksumShift = 8 - bytes / 4;
            int checksumDifference = (MessageDigest.getInstance("SHA-256").digest(entropy)[0] ^ bits[bytes]) & 0xff;
            Payment.check((checksumDifference >>> checksumShift) == 0,
                    "The words do not match their checksum. Check the spelling and order.");
            byte[] result = entropy;
            entropy = null;
            return result;
        } finally {
            Arrays.fill(bits, (byte)0);
            if (entropy != null) Arrays.fill(entropy, (byte)0);
        }
    }

    static void validate(String words) throws Exception {
        Arrays.fill(decode(words), (byte)0);
    }

    static byte[] signingKey(byte[] entropy) {
        if (entropy.length == 48) return fromSeeds(entropy);
        Payment.check(entropy.length == 32, "Invalid GH0ST recovery seed");
        SHAKEDigest shake = new SHAKEDigest(256);
        shake.update(DOMAIN, 0, DOMAIN.length);
        shake.update(entropy, 0, entropy.length);
        byte[] seeds = new byte[48];
        try { shake.doFinal(seeds, 0, seeds.length); return fromSeeds(seeds); }
        finally { Arrays.fill(seeds, (byte)0); }
    }

    private static byte[] fromSeeds(byte[] seeds) {
        byte[] seed = Arrays.copyOfRange(seeds, 0, 16), prf = Arrays.copyOfRange(seeds, 16, 32);
        byte[] publicSeed = Arrays.copyOfRange(seeds, 32, 48);
        try {
            SLHDSAKeyPairGenerator generator = new SLHDSAKeyPairGenerator();
            generator.init(new SLHDSAKeyGenerationParameters(KeyMaterial.rng, Payment.PARAMS));
            return ((SLHDSAPrivateKeyParameters)generator.internalGenerateKeyPair(seed, prf, publicSeed).getPrivate()).getEncoded();
        } finally {
            Arrays.fill(seed, (byte)0);
            Arrays.fill(prf, (byte)0);
            Arrays.fill(publicSeed, (byte)0);
        }
    }
}
