// The secret seed and signing key are created and destroyed entirely in the dedicated worker.
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {getBytes,hexlify,isHexString} from 'ethers';
import {requireValue,readRequest,chainId,possessionDigest} from './keys.mjs';
import {prepareOperation} from './keys-operations.mjs';
const format='cutover/encrypted-key-v1', algorithm='SLH-DSA-SHA2-128s', iterations=600000;
const aad=new TextEncoder().encode(format+'|'+algorithm);
async function passwordKey(pass,salt) {
  requireValue(typeof pass==='string' && pass.length<=4096,'Enter the backup passphrase.');
  const bytes=new TextEncoder().encode(pass);
  try {
    const key=await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveKey']);
    return await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  } finally {bytes.fill(0);}
}
export async function generateBackup(pass) {
  requireValue(typeof pass==='string' && pass.length>=14,'Use a passphrase of at least 14 characters.');
  const seed=crypto.getRandomValues(new Uint8Array(48)),salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  let keys;
  try {
    keys=slh.keygen(seed);
    const key=await passwordKey(pass,salt);
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,seed);
    return {format,algorithm,kdf:'PBKDF2-SHA256',iterations,cipher:'AES-256-GCM',salt:hexlify(salt),iv:hexlify(iv),ciphertext:hexlify(new Uint8Array(ciphertext)),publicKey:hexlify(keys.publicKey)};
  } finally {keys?.secretKey.fill(0);seed.fill(0);}
}
async function withRestoredKey(file,pass,action) {
  requireValue(file?.format===format && file.algorithm===algorithm && file.kdf==='PBKDF2-SHA256' && file.iterations===iterations &&
    file.cipher==='AES-256-GCM' && isHexString(file.salt,16) && isHexString(file.iv,12) && isHexString(file.ciphertext,64) &&
    isHexString(file.publicKey,32),'Choose an encrypted Cutover key backup.');
  const key=await passwordKey(pass,getBytes(file.salt));
  let seed,keys;
  try {
    try {seed=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:getBytes(file.iv),additionalData:aad},key,getBytes(file.ciphertext)));}
    catch {throw Error('Could not unlock this backup. Check the file and passphrase.');}
    keys=slh.keygen(seed);
    requireValue(hexlify(keys.publicKey)===file.publicKey.toLowerCase(),'Backup public key does not match the restored key.');
    return action(keys);
  } finally {seed?.fill(0);keys?.secretKey.fill(0);}
}
export async function keyWork(op,data) {
  if(op==='generate') return generateBackup(data.pass);
  if(op==='prove') {
    const request=readRequest(data.request);
    return withRestoredKey(data.backup,data.pass,keys=>{
      const pqPublicKey=hexlify(keys.publicKey);
      const pqProof=hexlify(slh.sign(getBytes(possessionDigest(request,pqPublicKey)),keys.secretKey));
      return {...request,format:'cutover/key-response-v1',chainId,pqPublicKey,pqProof};
    });
  }
  requireValue(op==='operation','Unknown signing operation.');
  const action=prepareOperation(data.draft);
  requireValue(action.digest && action.digest===data.reviewedDigest,'The reviewed operation changed.');
  requireValue(BigInt(action.payload.expiry)>=BigInt(Math.floor(Date.now()/1000)),'This operation has expired.');
  return withRestoredKey(data.backup,data.pass,keys=>{
    requireValue(hexlify(keys.publicKey)===data.expectedKey.toLowerCase(),'The backup belongs to a different controller.');
    return {scheme:algorithm,digest:action.digest,signature:hexlify(slh.sign(getBytes(action.digest),keys.secretKey))};
  });
}
if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope) self.onmessage=async({data})=>{
  try {self.postMessage({result:await keyWork(data.op,data)});}
  catch(error){self.postMessage({error:error.message});}
};
