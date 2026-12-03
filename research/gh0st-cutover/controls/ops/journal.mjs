import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Wallet,getBytes,hexlify} from 'ethers';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {owner} from '../../release/common.mjs';

export const root=fileURLToPath(new URL('../',import.meta.url));
export function createJournal(dir=path.join(root,'private','controls-4663'),fundingAddress=owner,scope='mainnet'){
  assert(scope==='fixture'||(dir===path.join(root,'private','controls-4663')&&fundingAddress===owner));
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const s=fs.lstatSync(dir);
  assert(s.isDirectory()&&s.uid===process.getuid()&&!(s.mode&0o077),'Unsafe controls journal directory');
  function file(name){assert(/^[a-zA-Z0-9-]+$/.test(name));return path.join(dir,name+'.json');}
  function exists(name){return fs.existsSync(file(name));}
  function load(name){const target=file(name),stat=fs.lstatSync(target);assert(stat.isFile()&&!(stat.mode&0o077)&&stat.uid===process.getuid());return JSON.parse(fs.readFileSync(target,'utf8'));}
  function save(name,data,replace=false){
    const tmp=file(randomUUID());const fd=fs.openSync(tmp,'wx',0o600);
    try{fs.writeFileSync(fd,JSON.stringify(data,null,2)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    try{if(replace)fs.renameSync(tmp,file(name));else fs.linkSync(tmp,file(name));}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
    const directory=fs.openSync(dir,'r');try{fs.fsyncSync(directory);}finally{fs.closeSync(directory);}
  }
  function putOnce(name,data){try{save(name,data);return true;}catch(e){if(e.code==='EEXIST')return false;throw e;}}
  function keys(){
    if(!exists('demo-keys')){
      // The operator is deliberately separate from the original Cutover mint demonstration.
      putOnce('demo-keys',{operator:Wallet.createRandom().privateKey,seed:hexlify(randomBytes(48)),receiver:Wallet.createRandom().privateKey,feeReceiver:Wallet.createRandom().privateKey});
    }
    const data=load('demo-keys'),pq=slh.keygen(getBytes(data.seed));
    return {wallet:new Wallet(data.operator),pqSecret:pq.secretKey,pqPublic:hexlify(pq.publicKey),receiver:new Wallet(data.receiver).address,feeReceiver:new Wallet(data.feeReceiver).address};
  }
  function report(name,value){
    const out=scope==='mainnet'?path.join(root,'reports'):dir;
    fs.mkdirSync(out,{recursive:true});
    const tmp=path.join(out,randomUUID()+'.tmp');
    fs.writeFileSync(tmp,JSON.stringify(value,null,2)+'\n',{mode:scope==='fixture'?0o600:0o644,flag:'wx'});
    fs.renameSync(tmp,path.join(out,name+'.json'));
  }
  return {dir,owner:fundingAddress,scope,exists,load,save,putOnce,keys,report};
}
