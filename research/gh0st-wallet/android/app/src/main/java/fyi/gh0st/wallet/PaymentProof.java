package fyi.gh0st.wallet;

import java.security.MessageDigest;
import java.util.Map;

/** Checks public exported files. No account keys, network access or submission. */
final class PaymentProof {
    final Payment terms;
    final String signer;
    final boolean digestMatches,signatureMatches,signerMatches,hasExpectedSigner;
    private PaymentProof(Payment terms,String signer,boolean digest,boolean sig,boolean match,boolean expected){
        this.terms=terms;this.signer=signer;digestMatches=digest;signatureMatches=sig;signerMatches=match;hasExpectedSigner=expected;
    }
    static PaymentProof check(String request,String envelope,String expected)throws Exception{
        Payment payment=Payload.payment(request);
        Map<String,String> e=Payload.parse(envelope,new String[]{"schema","digest","signature","publicKey"},null);
        Payment.check(Payment.SIGNATURE.equals(e.get("schema")),"Choose a GH0ST payment signature file.");
        String pub=e.get("publicKey"),sig=e.get("signature"),claimed=e.get("digest");
        Payment.check(pub.matches("0x[0-9a-fA-F]{64}")&&claimed.matches("0x[0-9a-fA-F]{64}")&&sig.matches("0x[0-9a-fA-F]{15712}"),"Invalid public key, digest or signature format.");
        Payment.check(expected.isEmpty()||expected.matches("0x[0-9a-fA-F]{64}"),"The expected public key must contain 32 bytes.");
        byte[] digest=payment.digest();
        boolean matches=MessageDigest.isEqual(digest,ChainCodec.bytes(claimed));
        boolean verified=matches&&Payment.verify(ChainCodec.bytes(pub),digest,ChainCodec.bytes(sig));
        return new PaymentProof(payment,pub,matches,verified,expected.isEmpty()||pub.equalsIgnoreCase(expected),!expected.isEmpty());
    }
}
