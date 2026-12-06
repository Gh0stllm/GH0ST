package fyi.gh0st.wallet;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.InputStream;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import org.bouncycastle.crypto.Digest;
import org.bouncycastle.crypto.digests.*;
import org.bouncycastle.crypto.params.ParametersWithContext;
import org.bouncycastle.crypto.params.SLHDSAParameters;
import org.bouncycastle.crypto.params.SLHDSAPublicKeyParameters;
import org.bouncycastle.crypto.signers.SLHDSASigner;
import org.json.JSONObject;

/** Offline FIPS 205 verification only. No access to keys, RPC, intents or wallet storage. */
final class QuantumVectors {
    static final String[] NAMES={"sha2-128f","sha2-128s","sha2-192f","sha2-192s","sha2-256f","sha2-256s",
            "shake-128f","shake-128s","shake-192f","shake-192s","shake-256f","shake-256s"};
    private static final SLHDSAParameters[] PARAMS={SLHDSAParameters.sha2_128f,SLHDSAParameters.sha2_128s,SLHDSAParameters.sha2_192f,
            SLHDSAParameters.sha2_192s,SLHDSAParameters.sha2_256f,SLHDSAParameters.sha2_256s,SLHDSAParameters.shake_128f,
            SLHDSAParameters.shake_128s,SLHDSAParameters.shake_192f,SLHDSAParameters.shake_192s,SLHDSAParameters.shake_256f,SLHDSAParameters.shake_256s};
    // NIST Algorithm OIDs 2.16.840.1.101.3.4.2.{n}, indexed by the packer's hash algorithm table.
    private static final int[] OIDS={0,4,1,2,3,5,6,7,8,9,10,11,12};
    static class Stats {
        int done,positive,negative,mismatches;String first="";
        void add(Stats s){done+=s.done;positive+=s.positive;negative+=s.negative;mismatches+=s.mismatches;if(first.isEmpty())first=s.first;}
    }
    interface Progress {void step(int completed,int target)throws Exception;}
    private static final class RawVerifier extends SLHDSASigner {
        boolean raw(byte[] msg, byte[] signature){return internalVerifySignature(msg,signature);}
    }
    private static Digest hash(int id) {
        switch(id){
            case 1:return new SHA224Digest(); case 2:return new SHA256Digest(); case 3:return new SHA384Digest(); case 4:return new SHA512Digest();
            case 5:return new SHA512tDigest(224);case 6:return new SHA512tDigest(256);
            case 7:return new SHA3Digest(224);case 8:return new SHA3Digest(256);case 9:return new SHA3Digest(384);case 10:return new SHA3Digest(512);
            case 11:return new SHAKEDigest(128);case 12:return new SHAKEDigest(256);
            default:throw new IllegalArgumentException("Unsupported reference prehash.");
        }
    }
    private static byte[] framedPrehash(int id,byte[] ctx,byte[] msg){
        Digest ph=hash(id);
        byte[] der={6,9,0x60,(byte)0x86,0x48,1,0x65,3,4,2,(byte)OIDS[id]};
        byte[] encoded=new byte[2+ctx.length+der.length+ph.getDigestSize()];
        encoded[0]=1;encoded[1]=(byte)ctx.length;
        System.arraycopy(ctx,0,encoded,2,ctx.length);System.arraycopy(der,0,encoded,2+ctx.length,der.length);
        ph.update(msg,0,msg.length);ph.doFinal(encoded,2+ctx.length+der.length);
        return encoded;
    }
    static Stats run(InputStream input,JSONObject entry,Progress progress)throws Exception{
        String file=entry.getString("file");int index=-1;
        for(int i=0;i<NAMES.length;i++)if(file.equals(NAMES[i]+".bin"))index=i;
        Payment.check(index>=0,"Unknown reference file.");
        MessageDigest sha=MessageDigest.getInstance("SHA-256");Stats stats=new Stats();
        int target=entry.getInt("cases");Payment.check(target>0&&target<=400,"Invalid reference count.");
        try(DataInputStream src=new DataInputStream(new DigestInputStream(new BufferedInputStream(input,65536),sha))){
            for(int i=0;i<target;i++){
                if(Thread.currentThread().isInterrupted())throw new InterruptedException();
                int source=src.readUnsignedByte(),group=src.readUnsignedShort(),tc=src.readUnsignedShort(),expected=src.readUnsignedByte();
                int pkSize=src.readUnsignedByte(),ctxSize=src.readUnsignedByte(),hash=src.readUnsignedByte();
                int msgSize=src.readInt(),sigSize=src.readInt(),mode=src.readInt();
                Payment.check(source<4&&expected<=1&&pkSize==2*PARAMS[index].getN()&&msgSize>=0&&msgSize<=16384
                        &&sigSize>0&&sigSize<=50000&&mode>=0&&mode<=2&&hash<OIDS.length&&((mode==1)==(hash!=0)),"Invalid reference record.");
                byte[] pk=new byte[pkSize],ctx=new byte[ctxSize],msg=new byte[msgSize],sig=new byte[sigSize];
                src.readFully(pk);src.readFully(ctx);src.readFully(msg);src.readFully(sig);
                RawVerifier verifier=new RawVerifier();
                SLHDSAPublicKeyParameters publicKey=new SLHDSAPublicKeyParameters(PARAMS[index],pk);
                boolean valid;
                if(mode==0){
                    verifier.init(false,new ParametersWithContext(publicKey,ctx));
                    valid=verifier.verifySignature(msg,sig);
                }else{
                    verifier.init(false,publicKey);
                    valid=verifier.raw(mode==1?framedPrehash(hash,ctx,msg):msg,sig);
                }
                stats.done++;
                if(expected==1)stats.positive++;else stats.negative++;
                if(valid!=(expected==1)){
                    stats.mismatches++;
                    if(stats.first.isEmpty())stats.first=entry.getString("name")+", source "+(source+1)+", group "+group+", case "+tc;
                }
                if(progress!=null)progress.step(i+1,target);
            }
            Payment.check(src.read()==-1,"Unexpected extra reference data.");
        }
        Payment.check(Payment.hex(sha.digest()).substring(2).equals(entry.getString("sha256")),"Reference file integrity check failed.");
        return stats;
    }
    private QuantumVectors(){}
}
