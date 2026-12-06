package fyi.gh0st.wallet;

import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.bouncycastle.crypto.digests.SHA256Digest;
import org.bouncycastle.crypto.generators.HKDFBytesGenerator;
import org.bouncycastle.crypto.params.ECDomainParameters;
import org.bouncycastle.crypto.params.ECPrivateKeyParameters;
import org.bouncycastle.crypto.params.HKDFParameters;
import org.bouncycastle.crypto.signers.ECDSASigner;
import org.bouncycastle.crypto.signers.HMacDSAKCalculator;
import org.bouncycastle.math.ec.ECAlgorithms;
import org.bouncycastle.math.ec.ECPoint;
import org.bouncycastle.math.ec.FixedPointCombMultiplier;
import org.bouncycastle.math.ec.custom.sec.SecP256K1Curve;

/** Local Ethereum gas payer. The smart account still verifies its own SLH-DSA payment authorization. */
final class FeeSigner {
    private static final SecP256K1Curve CURVE = new SecP256K1Curve();
    private static final BigInteger N = CURVE.getOrder();
    private static final ECDomainParameters DOMAIN = new ECDomainParameters(CURVE,
            CURVE.decodePoint(Payment.unhex("0x0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798", 33)),
            N, CURVE.getCofactor());
    private static final byte[] SALT = "GH0ST Wallet / Android fee key / v1".getBytes(StandardCharsets.UTF_8);
    private static final byte[] INFO = WalletNetwork.choose("Robinhood:4663 / secp256k1 / gas payer","Ethereum:1 / secp256k1 / gas payer").getBytes(StandardCharsets.UTF_8);
    private static final byte[] EMPTY = new byte[0];
    private static final BigInteger CHAIN = BigInteger.valueOf(Payment.ROBINHOOD);

    private FeeSigner() {}

    // HKDF-SHA256 with a versioned domain and unbiased rejection sampling. The existing encrypted
    // SLH-DSA backup fully recovers this independent gas payer, including backups made before v0.3.
    private static BigInteger derive(byte[] walletKey) {
        Payment.check(walletKey != null && walletKey.length == 64, "Invalid wallet signing key");
        byte[] candidate = new byte[32];
        byte[] info = Arrays.copyOf(INFO, INFO.length + 1);
        try {
            for (int counter = 0; counter <= 255; counter++) {
                info[INFO.length] = (byte)counter;
                HKDFBytesGenerator hkdf = new HKDFBytesGenerator(new SHA256Digest());
                hkdf.init(new HKDFParameters(walletKey, SALT, info));
                hkdf.generateBytes(candidate, 0, candidate.length);
                BigInteger key = new BigInteger(1, candidate);
                if (key.signum() > 0 && key.compareTo(N) < 0) return key;
            }
            throw new IllegalStateException("Unable to derive the gas payer");
        } finally {
            Arrays.fill(candidate, (byte)0);
        }
    }

    private static ECPoint publicPoint(BigInteger key) {
        return new FixedPointCombMultiplier().multiply(DOMAIN.getG(), key).normalize();
    }

    private static String addressOf(ECPoint point) {
        byte[] coordinates = point.getEncoded(false);
        byte[] hash = Payment.keccak(Arrays.copyOfRange(coordinates, 1, coordinates.length));
        return Payment.hex(Arrays.copyOfRange(hash, 12, 32));
    }

    static String address(byte[] walletKey) {
        return addressOf(publicPoint(derive(walletKey)));
    }

    private static byte[] callWord(byte[] data, int i) {
        int start = 4 + i * 32;
        return Arrays.copyOfRange(data, start, start + 32);
    }

    private static String callAddress(byte[] data, int i) {
        return Payment.hex(Arrays.copyOfRange(callWord(data, i), 12, 32));
    }

    /** Accept only this signer's deployment or canonical, SLH-authorized payment to its paired account. */
    static void checkIntent(String pinnedAccount, String publicKey, String to, byte[] data) {
        if (to == null) {
            if(WalletNetwork.ethereum){
                Payment.check(Arrays.equals(data, ChainCodec.bytes(ChainCodec.deployment(publicKey,5))),"Expected the Ethereum V5 deployment.");
                return;
            }
            Payment.check(Arrays.equals(data, ChainCodec.bytes(ChainCodec.deployment(publicKey)))
                    || Arrays.equals(data, ChainCodec.bytes(ChainCodec.deployment(publicKey,2)))
                    || Arrays.equals(data, ChainCodec.bytes(ChainCodec.deployment(publicKey,4)))
                    || Arrays.equals(data, ChainCodec.bytes(ChainCodec.deployment(publicKey,5))),
                    "Deployment differs from this wallet’s reviewed contract");
            return;
        }
        String account = Payment.address(to);
        Payment.check(account.equals(pinnedAccount), "Only the paired payment account can be called");
        if(WalletAction.checkCall(account,publicKey,data))return;
        int signatureOffset = 4 + 7 * 32;
        int signatureLength = 7856;
        int paddedLength = ((signatureLength + 31) / 32) * 32;
        Payment.check(data != null && data.length == signatureOffset + paddedLength,
                "Only a GH0ST payment can be submitted");
        Payment payment = new Payment(Payment.ROBINHOOD, account, callAddress(data, 0), callAddress(data, 1),
                new BigInteger(1, callWord(data, 2)).toString(), new BigInteger(1, callWord(data, 3)).toString(),
                new BigInteger(1, callWord(data, 4)).toString());
        byte[] signature = Arrays.copyOfRange(data, signatureOffset, signatureOffset + signatureLength);
        Payment.check(Arrays.equals(data, ChainCodec.bytes(ChainCodec.encodePayment(payment, Payment.hex(signature)))),
                "Payment calldata differs from the wallet format");
        Payment.check(Payment.verify(Payment.unhex(publicKey, 32), payment.digest(), signature),
                "Payment lacks a valid post-quantum authorization from this wallet");
    }

    /** EIP-155 legacy envelope on 4663. All allowed outer transactions have zero ETH value. */
    static String sign(byte[] walletKey, String expectedPayer, BigInteger nonce, BigInteger gasPrice,
                       BigInteger gasLimit, String to, byte[] data) {
        Payment.check(nonce != null && nonce.signum() >= 0 && nonce.bitLength() <= 64
                && !nonce.equals(BigInteger.ONE.shiftLeft(64).subtract(BigInteger.ONE)), "Invalid fee payer nonce");
        Payment.check(gasPrice != null && gasPrice.signum() > 0 && gasLimit != null
                && gasLimit.compareTo(BigInteger.valueOf(21000)) >= 0 && gasLimit.bitLength() <= 64
                && gasPrice.bitLength() <= 256 && gasPrice.multiply(gasLimit).bitLength() <= 256, "Invalid network fee");
        Payment.check(data != null && data.length > 0 && data.length <= 49152, "Invalid transaction data");
        String payer = Payment.address(expectedPayer);
        BigInteger key = derive(walletKey);
        ECPoint pub = publicPoint(key);
        Payment.check(addressOf(pub).equals(payer), "Gas payer differs from the reviewed address");
        byte[][] fields = {integer(nonce), integer(gasPrice), integer(gasLimit),
                to == null ? EMPTY : Payment.unhex(Payment.address(to), 20), EMPTY, Arrays.copyOf(data, data.length),
                integer(CHAIN), EMPTY, EMPTY};
        byte[] digest = Payment.keccak(list(fields));
        ECDSASigner signer = new ECDSASigner(new HMacDSAKCalculator(new SHA256Digest()));
        signer.init(true, new ECPrivateKeyParameters(key, DOMAIN));
        BigInteger[] signature = signer.generateSignature(digest);
        BigInteger r = signature[0];
        BigInteger s = signature[1].min(N.subtract(signature[1]));
        // Recover the public nonce point from public signature information, using the canonical low S.
        BigInteger inverseS = s.modInverse(N);
        ECPoint noncePoint = ECAlgorithms.sumOfTwoMultiplies(DOMAIN.getG(),
                new BigInteger(1, digest).multiply(inverseS).mod(N), pub, r.multiply(inverseS).mod(N)).normalize();
        Payment.check(!noncePoint.isInfinity() && noncePoint.getAffineXCoord().toBigInteger().equals(r),
                "Could not encode this transaction signature");
        int parity = noncePoint.getAffineYCoord().testBitZero() ? 1 : 0;
        fields[6] = integer(CHAIN.shiftLeft(1).add(BigInteger.valueOf(35 + parity)));
        fields[7] = integer(r);
        fields[8] = integer(s);
        return Payment.hex(list(fields));
    }

    private static byte[] integer(BigInteger n) {
        if (n.signum() == 0) return EMPTY;
        byte[] bytes = n.toByteArray();
        return bytes[0] == 0 ? Arrays.copyOfRange(bytes, 1, bytes.length) : bytes;
    }

    private static void rlp(ByteArrayOutputStream out, int tag, byte[] value) {
        if (tag == 0x80 && value.length == 1 && (value[0] & 255) < 128) {
            out.write(value[0]);
            return;
        }
        if (value.length <= 55) {
            out.write(tag + value.length);
        } else {
            byte[] size = integer(BigInteger.valueOf(value.length));
            out.write(tag + 55 + size.length);
            out.write(size, 0, size.length);
        }
        out.write(value, 0, value.length);
    }

    private static byte[] list(byte[][] fields) {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        for (byte[] field : fields) rlp(body, 0x80, field);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        rlp(out, 0xc0, body.toByteArray());
        return out.toByteArray();
    }
}
