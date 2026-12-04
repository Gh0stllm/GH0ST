import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {getBytes,hexlify} from 'ethers';
import {digest} from '../protocol.mjs';
self.onmessage=({data})=>{
 let keys;
 try{
  keys=slh.keygen();const key=hexlify(keys.publicKey),msg=getBytes(digest(data,key));
  const sig=slh.sign(msg,keys.secretKey);
  if(!slh.verify(sig,msg,keys.publicKey))throw Error('Signature self-check failed');
  self.postMessage({key,signature:hexlify(sig)});
 }catch{self.postMessage({error:'Could not prepare the post-quantum signature.'})}
 finally{keys?.secretKey.fill(0);self.close()}
};
