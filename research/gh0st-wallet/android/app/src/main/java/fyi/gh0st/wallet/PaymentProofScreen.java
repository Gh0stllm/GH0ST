package fyi.gh0st.wallet;

import android.widget.EditText;
import android.text.InputFilter;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;

final class PaymentProofScreen {
    static void open(WalletActivity a){
        a.layout("payment-proof","Verify a GH0ST payment");
        a.ui.hint("Import the original payment and its exported signature. Verification runs on this device and works offline.");
        EditText req=input(a,"Payment request JSON","Choose payment file");
        EditText sig=input(a,"Signature JSON","Choose signature file");
        EditText pub=a.field("Expected public key (optional)","");
        pub.setSaveEnabled(false);pub.setFilters(new InputFilter[]{new InputFilter.LengthFilter(66)});
        a.btn("Verify signature",true,()->run(a,req.getText().toString(),sig.getText().toString(),pub.getText().toString().trim()));
        if(!WalletNetwork.ethereum)a.btn("Try a signed example",false,()->a.job("Checking the example offline…",()->PaymentProof.check(example(a,"payment"),example(a,"approval"),""),p->show(a,p)));
        a.nav("Explore");
    }
    private static EditText input(WalletActivity a,String label,String fileLabel){
        EditText field=a.field(label,"");
        field.setSaveEnabled(false);field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(64000)});
        a.btn(fileLabel,false,()->a.chooseProofFile(value->field.setText(value)));
        return field;
    }
    private static String example(WalletActivity a,String name)throws Exception{
        try(InputStream in=a.getAssets().open("payment-proof/"+name+".json");ByteArrayOutputStream saved=new ByteArrayOutputStream()){
            byte[] buffer=new byte[4096];int n;while((n=in.read(buffer))!=-1)saved.write(buffer,0,n);
            return new String(saved.toByteArray(),StandardCharsets.UTF_8);
        }
    }
    private static void run(WalletActivity a,String req,String sig,String pub){
        a.job("Verifying SLH-DSA signature…",()->PaymentProof.check(req,sig,pub),p->show(a,p));
    }
    private static void show(WalletActivity a,PaymentProof p){
        boolean good=p.signatureMatches&&p.signerMatches;
        a.layout("payment-proof-result",good?"Valid payment signature":"Verification failed");
        if(!p.digestMatches)a.ui.hint("The signature file names a different payment digest.");
        else if(!p.signatureMatches)a.ui.hint("The signature does not verify for these payment details and this public key.");
        else if(!p.signerMatches)a.ui.hint("The signature verifies under a different public key from the one you entered.");
        else a.ui.hint(p.hasExpectedSigner?"The expected key signed these payment terms.":"The public key in the signature file signed these payment terms. Compare it with a key obtained independently.");
        Payment t=p.terms;
        a.ui.line(a.page,"Public key in file",p.signer);
        a.ui.line(a.page,"Network",WalletNetwork.label("Robinhood · 4663"));a.ui.line(a.page,"Account in request",t.account);
        a.ui.line(a.page,"Recipient",t.recipient);a.ui.line(a.page,"Amount",t.quantity());
        if(!Payment.NATIVE.equals(t.token))a.ui.line(a.page,"Token",t.token);
        a.ui.line(a.page,"Nonce",t.nonce);
        boolean expired=new BigInteger(t.expiry).compareTo(BigInteger.valueOf(System.currentTimeMillis()/1000))<0;
        a.ui.line(a.page,"Expiry (Unix seconds)",t.expiry+(expired?" · expired":""));
        a.ui.note("Offline result","Chain execution, current nonce and the account’s registered signing key require a separate on-chain check.");
        a.btn("Verify another payment",false,()->open(a));a.nav("Explore");
    }
}
