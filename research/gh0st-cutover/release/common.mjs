import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Wallet, Transaction, getAddress, keccak256, toUtf8Bytes, toQuantity, id, hexlify } from 'ethers';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';

export const root=fileURLToPath(new URL('../',import.meta.url));
export const privateDir=path.join(root,'private','cutover-release-4663');
export const chainId=4663, owner=getAddress('0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6');
export const verifier=getAddress('0x891B273174f1F29653841Ff209111227cc3b7d72');
export const verifierCodeHash='0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
export const amount=10n**18n, oldError=id('NotMinter()').slice(0,10);
export const Q=toQuantity;
export const file=name=>path.join(privateDir,name+'.json');
export const load=name=>JSON.parse(fs.readFileSync(file(name),'utf8'));
export const exists=name=>fs.existsSync(file(name));
export const digest=value=>keccak256(toUtf8Bytes(JSON.stringify(value)));
export function secure(){
  fs.mkdirSync(privateDir,{recursive:true,mode:0o700});const s=fs.lstatSync(privateDir);
  assert(s.isDirectory() && s.uid===process.getuid() && !(s.mode&0o077),'Private state permissions are invalid.');
}
export function save(name,value,replace=false){
  const tmp=file(randomUUID()), fd=fs.openSync(tmp,'wx',0o600);
  try{fs.writeFileSync(fd,JSON.stringify(value,null,2)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  try{if(replace)fs.renameSync(tmp,file(name));else fs.linkSync(tmp,file(name));}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
  const dir=fs.openSync(privateDir,'r');try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}
}
export function publicReport(name,v){
  const folder=path.join(root,'reports');fs.mkdirSync(folder,{recursive:true});const tmp=path.join(folder,randomUUID()+'.tmp');
  fs.writeFileSync(tmp,JSON.stringify(v,null,2)+'\n',{flag:'wx'});fs.renameSync(tmp,path.join(folder,name+'.json'));
}
export function credentials(){
  secure();if(!exists('credentials')){const w=Wallet.createRandom();try{save('credentials',{ecdsa:w.privateKey,pqseed:hexlify(randomBytes(48))});}catch(e){if(e.code!=='EEXIST')throw e;}}
  const k=load('credentials');const wallet=new Wallet(k.ecdsa), keys=slh.keygen(Buffer.from(k.pqseed.slice(2),'hex'));
  return {wallet,pk:hexlify(keys.publicKey),sk:keys.secretKey};
}
function restricted(name){const s=fs.lstatSync(name);assert(s.isFile() && !(s.mode&0o077) && s.uid===process.getuid(),'Unexpected private file permissions.');return fs.readFileSync(name,'utf8');}
export function keystore(){
  const filename=process.env.CUTOVER_ENCRYPTED_KEYSTORE || path.resolve(root,'../../recovered-model/research/v4-hook-1m/experiments/multichain-gpt2/deployments/canary-signer.json');
  const k=JSON.parse(restricted(filename)),c=k.crypto||k.Crypto;assert(k.version===3&&getAddress('0x'+k.address.replace(/^0x/i,''))===owner&&c?.cipher==='aes-128-ctr'&&/^[a-f\d]{64}$/i.test(c.ciphertext),'Encrypted wallet identity mismatch.');
  return {version:3,address:k.address,id:k.id,crypto:{cipher:c.cipher,cipherparams:c.cipherparams,ciphertext:c.ciphertext,kdf:c.kdf,kdfparams:c.kdfparams,mac:c.mac}};
}
export async function getRpc(){
  const name=path.resolve(root,'../../recovered-model/research/v4-hook-1m/.env.local');
  const preferred=process.env.ROBINHOOD_MAINNET_RPC_URL || (fs.existsSync(name)&&restricted(name).match(/^ROBINHOOD_MAINNET_RPC_URL\s*=\s*(.+)$/m)?.[1].trim().replace(/^['"]|['"]$/g,''));
  for(const url of new Set([preferred,'https://rpc.mainnet.chain.robinhood.com'].filter(Boolean))){
    assert(new URL(url).protocol==='https:');let n=0;
    async function rpc(method,params=[]){let response;try{response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:++n,method,params})});}catch{throw Error('Network unavailable for '+method);}
      if(!response.ok)throw Error('RPC '+response.status+' for '+method);
      const b=await response.json();if(b.error){const e=Error(method+' rejected ('+b.error.code+')');e.revert=typeof b.error.data==='string'?b.error.data:b.error.data?.data;e.rpcMessage=String(b.error.message||'').slice(0,200);throw e;}assert(Object.hasOwn(b,'result'));return b.result;
    }
    try{if(Number(await rpc('eth_chainId'))===chainId)return rpc;}catch{}
  }throw Error('Robinhood mainnet 4663 unavailable.');
}
// Some sequencer RPCs retain receipts after pruning historical EVM state. Only public,
// mined-block state reads may use an archive. All writes stay on the original provider.
export function withHistoricalState(primary,fetcher=fetch){
  const checked=new Map(), pinned=new Map(), archives=['https://robinhood.drpc.org','https://robinhood.api.pocket.network'];
  async function readArchive(url,method,params){
    const response=await fetcher(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
    if(!response.ok)throw Error('Archive HTTP '+response.status);
    const body=await response.json();if(body.error){const e=Error('Archive read failed');e.revert=typeof body.error.data==='string'?body.error.data:body.error.data?.data;throw e;}
    assert(Object.hasOwn(body,'result'));return body.result;
  }
  return async(method,params=[])=>{
    const historical=['eth_getBalance','eth_getCode','eth_call'].includes(method)&&params.length===2&&/^0x[0-9a-f]+$/i.test(params[1]);
    if(!historical)return primary(method,params);
    const tag=params[1];
    if(!checked.has(tag)){
      try{return await primary(method,params);}catch(e){if(!/historical state|missing trie node|state.*(pruned|unavailable)/i.test(e.rpcMessage||''))throw e;}
      const block=await primary('eth_getBlockByNumber',[tag,false]);assert(block?.hash,'Primary has no canonical block');checked.set(tag,block.hash);
    }
    for(const url of archives){
      try{
        const key=url+'@'+tag;
        if(!pinned.has(key))pinned.set(key,Promise.all([readArchive(url,'eth_chainId',[]),readArchive(url,'eth_getBlockByNumber',[tag,false])]).then(([id,block])=>{assert(Number(id)===chainId&&block?.hash===checked.get(tag),'Archive canonical block differs');}).catch(e=>{pinned.delete(key);throw e;}));
        await pinned.get(key);
        return await readArchive(url,method,params);
      }catch(e){if(e.revert?.length>=10)throw e;}
    }
    throw Error('Canonical historical state unavailable for '+method+' at '+tag);
  };
}
export function art(name){const build=JSON.parse(fs.readFileSync(path.join(root,'artifacts','compiled.json'),'utf8'));for(const [p,cs] of Object.entries(build.contracts))if(p.startsWith('contracts/')&&cs[name])return cs[name];throw Error('Missing artifact '+name);}
export function asRequest(tx){return {from:tx.from,to:tx.to||undefined,data:tx.data,value:Q(tx.value)};}
export function checkSigned(raw,unsigned,expected){const tx=Transaction.from(raw);assert(tx.isSigned()&&tx.from===expected&&tx.unsignedSerialized===unsigned&&tx.chainId===4663n,'Signed bytes do not match the reviewed transaction.');return tx;}
export const delay=ms=>new Promise(r=>setTimeout(r,ms));
export async function reverted(task,selector=oldError){try{await task;}catch(e){assert.equal(e.revert?.slice(0,10).toLowerCase(),selector.toLowerCase(),'Unexpected EVM revert data: '+String(e.revert));return;}throw Error('Expected EVM rejection, call succeeded.');}
