import {readFile, writeFile} from 'node:fs/promises';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {getBytes,hexlify} from 'ethers';
import {paymentDigest} from '../core/payment.mjs';
import {build} from '../extension/node_modules/esbuild/lib/main.js';
const out=new URL('../site/wallet/assets/',import.meta.url);
const fixture=new URL('example-payment.json',out);
try {await readFile(fixture);} catch(e) {
  if(e.code!=='ENOENT')throw e;
  const payment={schema:'gh0st-wallet/payment-v1',chainId:4663,account:'0x1111111111111111111111111111111111111111',token:'0x0000000000000000000000000000000000000000',recipient:'0x2222222222222222222222222222222222222222',amount:'10000000000000000',nonce:'0',expiry:'1'};
  const {publicKey,secretKey}=slh.keygen();
  const signature=slh.sign(getBytes(paymentDigest(payment)),secretKey);
  secretKey.fill(0);
  await writeFile(fixture,JSON.stringify({payment,signature:hexlify(signature),publicKey:hexlify(publicKey)}));
}
await build({entryPoints:[new URL('./example-verifier.mjs',import.meta.url).pathname],bundle:true,minify:true,format:'esm',platform:'browser',outfile:new URL('verify-example.js',out).pathname,legalComments:'eof'});
