package fyi.gh0st.wallet;

import java.util.Arrays;

/** Isolated JVM bridge to the two classes used by the Android application.
 * Prints only public test material and never stores or imports a wallet key. */
public final class MobileProbe {
    public static void main(String[] args) {
        if (args.length != 7) throw new IllegalArgumentException("Expected seven payment fields");
        Payment payment = new Payment(Integer.parseInt(args[0]), args[1], args[2], args[3], args[4], args[5], args[6]);
        payment.requireLive(System.currentTimeMillis()/1000L);
        byte[] secret = KeyMaterial.generate();
        try {
            byte[] pub = KeyMaterial.publicPart(secret);
            byte[] digest = payment.digest();
            byte[] signature = Payment.sign(secret, digest);
            if (!Payment.verify(pub, digest, signature)) throw new IllegalStateException("Local signature verification failed");
            System.out.println(Payment.hex(pub));
            System.out.println(Payment.hex(digest));
            System.out.println(Payment.hex(signature));
        } finally { Arrays.fill(secret, (byte)0); }
    }
}
