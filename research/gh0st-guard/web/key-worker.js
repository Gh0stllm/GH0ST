import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import { getBytes, hexlify, isHexString } from 'ethers';
import { backupAAD, publicProof, readPayment } from './protocol.js';

const iterations=600000, kdf={name:'PBKDF2',hash:'SHA-256',iterations};
let unlocked,expires=0;
function clear(){unlocked?.secretKey.fill(0);unlocked=undefined;expires=0;}
function active(){if(!unlocked||Date.now()>=expires){clear();throw Error('Unlock your encrypted backup again.');}return unlocked;}
async function passwordKey(pass,salt){
  const raw=new TextEncoder().encode(pass);
  try{const material=await crypto.subtle.importKey('raw',raw,'PBKDF2',false,['deriveKey']);return await crypto.subtle.deriveKey({...kdf,salt},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
  finally{raw.fill(0);}
}
async function work(op,data){
  if(op==='ready')return true;
  if(op==='lock'){clear();return true;}
  if(op==='generate'){
    if(typeof data.pass!=='string'||data.pass.length<14)throw Error('Use a passphrase of at least 14 characters.');
    const seed=crypto.getRandomValues(new Uint8Array(48)),salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));let keys;
    try{keys=slh.keygen(seed);const key=await passwordKey(data.pass,salt);const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:backupAAD},key,seed));
      return {format:'gh0st-guard/backup-v1',algorithm:'SLH-DSA-SHA2-128s',kdf:'PBKDF2-SHA256',iterations,cipher:'AES-256-GCM',salt:hexlify(salt),iv:hexlify(iv),ciphertext:hexlify(ciphertext),publicKey:hexlify(keys.publicKey)};
    }finally{seed.fill(0);keys?.secretKey.fill(0);}
  }
  if(op==='unlock'){
    clear();const b=data.file;
    if(!b||b.format!=='gh0st-guard/backup-v1'||b.algorithm!=='SLH-DSA-SHA2-128s'||b.kdf!=='PBKDF2-SHA256'||b.iterations!==iterations||b.cipher!=='AES-256-GCM'||!isHexString(b.salt,16)||!isHexString(b.iv,12)||!isHexString(b.ciphertext,64)||!isHexString(b.publicKey,32))throw Error('Invalid encrypted Guard key file.');
    const k=await passwordKey(data.pass,getBytes(b.salt));let seed,keys;
    try{
      seed=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:getBytes(b.iv),additionalData:backupAAD},k,getBytes(b.ciphertext)));keys=slh.keygen(seed);
      if(hexlify(keys.publicKey)!==b.publicKey.toLowerCase())throw Error();
      unlocked=keys;expires=Date.now()+300000;return hexlify(keys.publicKey);
    }catch{keys?.secretKey.fill(0);throw Error('Unable to unlock. Check the backup and passphrase.');}finally{seed?.fill(0);}
  }
  if(op==='export-public'){
    const keys=active();return {format:'gh0st-guard/public-v1',publicKey:hexlify(keys.publicKey),proof:hexlify(slh.sign(publicProof,keys.secretKey))};
  }
  if(op==='import-public'){
    const v=data.file;
    if(!v||v.format!=='gh0st-guard/public-v1'||!isHexString(v.publicKey,32)||!isHexString(v.proof,7856)||!slh.verify(getBytes(v.proof),publicProof,getBytes(v.publicKey)))throw Error('Invalid Guard public key or proof of possession.');
    return v.publicKey.toLowerCase();
  }
  if(op==='verify'||op==='sign'){
    const v=readPayment(data.file,true);
    if(op==='verify'){
      if(!v.pqSignature||!slh.verify(getBytes(v.pqSignature),getBytes(v.digest),getBytes(v.pqPublicKey)))throw Error('The post-quantum signature is invalid.');
      return true;
    }
    if(BigInt(v.payment.expiry)<=BigInt(Math.floor(Date.now()/1000)))throw Error('This payment has expired.');
    const keys=active();
    if(hexlify(keys.publicKey)!==v.pqPublicKey)throw Error('This vault uses a different second key.');
    return hexlify(slh.sign(getBytes(v.digest),keys.secretKey));
  }
  throw Error('Unknown key operation.');
}
self.onmessage=async({data})=>{try{self.postMessage({id:data.id,result:await work(data.op,data)});}catch(error){self.postMessage({id:data.id,error:error.message||'Key operation failed.'});}};
