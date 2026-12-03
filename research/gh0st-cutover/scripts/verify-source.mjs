// Usage: node scripts/verify-source.mjs <token-deploy-tx> <controller-deploy-tx>.
// Only the two compiled public Solidity sources and compiler settings are submitted.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { AbiCoder, getAddress, isHexString } from 'ethers';
import { compile } from './compile.mjs';

const hashes=process.argv.slice(2);
assert(hashes.length===2 && hashes.every(h=>isHexString(h,32)), 'Supply both confirmed creation transaction hashes.');
const base='https://sourcify.dev/server/v2';
const rpcURL='https://rpc.mainnet.chain.robinhood.com';
const chain=4663;
const build=compile();
const kinds=['CutoverDemoToken','CutoverMintController'];
const sources=Object.fromEntries(kinds.map(name=>[`contracts/${name}.sol`,{
  content:readFileSync(new URL(`../contracts/${name}.sol`,import.meta.url),'utf8')
}]));
const stdJsonInput={language:'Solidity',sources,settings:build.settings};
async function request(url,options={}) {
  const response=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});
  const body=await response.json();
  return {status:response.status,ok:response.ok,body};
}
async function rpc(method,params) {
  const {ok,body}=await request(rpcURL,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  assert(ok && !body.error && body.result!=null,method+' requires a confirmed result.');
  return body.result;
}
async function lookup(address) {
  const {status,ok,body}=await request(`${base}/contract/${chain}/${address}`);
  if(status===404) return null;
  assert(ok,'Sourcify lookup failed, HTTP '+status);
  if(body.creationMatch!=='exact_match'||body.runtimeMatch!=='exact_match') return null;
  assert.equal(getAddress(body.address),address);
  assert.equal(Number(body.chainId),chain);
  return body;
}
async function verify(name,address,creationHash) {
  let exact=await lookup(address);
  if(!exact) {
    const submitted=await request(`${base}/verify/${chain}/${address}`,{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({stdJsonInput,
        compilerVersion:build.compiler.split('.Emscripten')[0],contractIdentifier:`contracts/${name}.sol:${name}`,
        creationTransactionHash:creationHash})});
    if(submitted.ok && submitted.body.verificationId) {
      const id=encodeURIComponent(submitted.body.verificationId);
      for(let i=0;i<45;i++){
        const job=await request(`${base}/verify/${id}`);
        assert(job.ok && !job.body.error,'Sourcify job failed: '+JSON.stringify(job.body).slice(0,600));
        if(job.body.isJobCompleted) break;
        await delay(2000);
      }
    }
    exact=await lookup(address);
    assert(exact,'Exact source match unavailable ('+name+', submission HTTP '+submitted.status+').');
  }
  return {name,address,chainId:chain,creationTransactionHash:creationHash,
    match:exact.match,creationMatch:exact.creationMatch,runtimeMatch:exact.runtimeMatch,
    verifiedAt:exact.verifiedAt,link:`https://repo.sourcify.dev/${chain}/${address}`};
}
assert.equal(Number(await rpc('eth_chainId',[])),chain);
const rows=await Promise.all(hashes.map(async (hash,index)=>{
  const name=kinds[index],file=`contracts/${name}.sol`;
  const [tx,receipt]=await Promise.all([rpc('eth_getTransactionByHash',[hash]),rpc('eth_getTransactionReceipt',[hash])]);
  assert.equal(tx.to,null);assert.equal(BigInt(tx.value),0n);
  assert.equal(Number(receipt.status),1);assert.equal(receipt.transactionHash.toLowerCase(),hash.toLowerCase());
  const block=await rpc('eth_getBlockByNumber',[receipt.blockNumber,false]);
  assert.equal(block.hash,receipt.blockHash,'Creation receipt lost canonical status.');
  const init='0x'+build.contracts[file][name].evm.bytecode.object;
  assert(tx.input.startsWith(init),'Creation bytecode differs for '+name);
  return {name,hash,address:getAddress(receipt.contractAddress),args:'0x'+tx.input.slice(init.length)};
}));
assert.equal(rows[0].args,'0x');
const [asset,,,verifier]=AbiCoder.defaultAbiCoder().decode(['address','address','bytes32','address'],rows[1].args);
assert.equal(asset,rows[0].address);
assert.equal(verifier,'0x891B273174f1F29653841Ff209111227cc3b7d72');
const evidence=await Promise.all(rows.map(r=>verify(r.name,r.address,r.hash)));
writeFileSync(new URL('../reports/mainnet-source-verification.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence,null,2));
