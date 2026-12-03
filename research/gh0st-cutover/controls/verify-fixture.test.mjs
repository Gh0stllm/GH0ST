// Run against a disposable local fixture’s read-only RPC. This never accepts a remote node.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {verifyProof} from './verify-public.mjs';

const [url,proofPath]=process.argv.slice(2);assert(url&&proofPath,'Supply fixture URL and public proof file path');
const endpoint=new URL(url);assert.equal(endpoint.protocol,'http:');assert(['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname));
const load=async file=>JSON.parse(await readFile(file,'utf8'));
const proof=await load(proofPath), quote=await load(path.join(path.dirname(proofPath),'mainnet-gas-review.json'));
const allowed=new Set(['eth_chainId','eth_getBlockByNumber','eth_getTransactionByHash','eth_getTransactionReceipt','eth_getCode','eth_getBalance','eth_call']);
const cache=new Map();let n=0;
async function rpc(method,params) {
  assert(allowed.has(method));const key=JSON.stringify([method,params]);
  if(!cache.has(key))cache.set(key,(async()=>{
    const response=await fetch(endpoint,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},
      signal:AbortSignal.timeout(7000),body:JSON.stringify({jsonrpc:'2.0',id:++n,method,params})});
    assert(response.ok);return response.json();
  })());
  const j=await cache.get(key);
  if(j.error){const e=Error('Fixture RPC rejected call');e.revert=typeof j.error.data==='string'?j.error.data:j.error.data?.result;throw e;}
  return structuredClone(j.result);
}
const checks=[];const options={scope:'fixture',quote};
const result=await verifyProof(proof,rpc,options);assert.equal(result.receipts,22);checks.push('complete fixture');
async function changed(label,edit,reader=rpc){
  const altered=structuredClone(proof);edit(altered);
  await assert.rejects(()=>verifyProof(altered,reader,options));checks.push(label);
}
await assert.rejects(()=>verifyProof(proof,rpc,{scope:'mainnet',quote}));checks.push('fixture rejected in mainnet mode');
await changed('tampered gas total',p=>{p.feeWei=String(BigInt(p.feeWei)+1n);});
await changed('substituted mint grant state',p=>{p.snapshots.grant.hasMintRole=false;});
await changed('altered PQ approval evidence',p=>{p.authorizations.reopen.digest=p.authorizations.upgrade.digest;});
await changed('altered payment recipient balance',p=>{p.snapshots.feeTransfer.feeBalanceWei='0';});
const first=proof.transactions.find(r=>r.id==='deployV1');
await changed('different deployed runtime',()=>{},async(m,a)=>{
  const v=await rpc(m,a);
  return m==='eth_getCode'&&a[0]===proof.addresses.v1&&BigInt(a[1])===BigInt(first.blockNumber)?'0x00':v;
});
await changed('missing authorization event',()=>{},async(m,a)=>{
  const v=await rpc(m,a);
  if(m==='eth_getTransactionReceipt'&&a[0]===proof.transactions.find(r=>r.id==='upgrade').hash)
    v.logs=v.logs.filter(l=>l.address.toLowerCase()!==proof.addresses.controller.toLowerCase());
  return v;
});
console.log(JSON.stringify({scope:'fixture',checks},null,2));
