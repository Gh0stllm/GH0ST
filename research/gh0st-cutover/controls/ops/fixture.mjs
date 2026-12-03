// A disposable isolated chain and gas journal. No calls to a public chain or funding wallet.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import ganache from 'ganache';
import {Wallet,Transaction,keccak256,parseEther} from 'ethers';
import {verifier,verifierCodeHash,Q} from '../../release/common.mjs';
import {createJournal} from './journal.mjs';
import {prepare} from './plan.mjs';
import {execute} from './run.mjs';

const folder=fs.mkdtempSync(path.join(os.tmpdir(),'gh0st-controls-fixture-')),owner=Wallet.createRandom();
const journal=createJournal(folder,owner.address,'fixture');
const evm=ganache.provider({chain:{chainId:4663,hardfork:'shanghai'},miner:{blockGasLimit:32_000_000},logging:{quiet:true},wallet:{accounts:[{secretKey:owner.privateKey,balance:Q(parseEther('10'))}]}});
const verifierCode=fs.readFileSync(new URL('../../test/guard-verifier-runtime.hex',import.meta.url),'utf8').trim();
assert.equal(keccak256(verifierCode),verifierCodeHash);
const req=(method,params=[])=>evm.request({method,params});
const rpc=async(method,params=[])=>{
  try{
    if(method==='eth_getBlockByNumber'&&/^0x/.test(params[0])&&BigInt(params[0])===BigInt(await req('eth_blockNumber'))+1n)await req('evm_mine');
    return await req(method,params);
  }catch(e){e.revert=typeof e.data==='string'?e.data:e.data?.result;throw e;}
};
try{
  await req('evm_setAccountCode',[verifier,verifierCode]);
  const p=await prepare(rpc,journal);
  await assert.rejects(execute(rpc,journal),/Waiting for/);
  const fund=Transaction.from(p.unsigned);journal.save('funding',{raw:await owner.signTransaction(fund)});
  const result=await execute(rpc,journal);
  assert.equal(result.transactions.length,22);
  assert.equal(result.snapshots.resumeTransfer.version,'2');assert.equal(result.snapshots.resumeTransfer.nextNonce,'5');
  const count=await req('eth_getTransactionCount',[p.sponsor,'latest']);const recovered=await execute(rpc,journal);
  assert.equal(await req('eth_getTransactionCount',[p.sponsor,'latest']),count);
  assert.deepEqual(result,recovered);console.log('Isolated 22 receipts, refund and exact-once reconciliation passed.');
  if(process.argv.includes('--serve')){
    // Only public reads are forwarded, and no wallet routes are exposed.
    const allowed=new Set(['eth_chainId','net_version','eth_blockNumber','eth_getTransactionByHash','eth_getTransactionReceipt','eth_getBlockByHash','eth_getBlockByNumber','eth_getCode','eth_call','eth_getBalance','eth_getStorageAt','eth_getLogs','eth_getTransactionCount']);
    const server=createServer(async(request,response)=>{
      const send=(b)=>{response.writeHead(200,{'content-type':'application/json'});response.end(JSON.stringify(b));};
      if(request.socket.remoteAddress!=='127.0.0.1'||request.method!=='POST'){response.writeHead(403).end();return;}
      let body='';for await(const chunk of request){body+=chunk.toString();if(body.length>1e6){response.writeHead(413).end();return;}}
      const handle=async j=>{
        try{assert(allowed.has(j.method));return {id:j.id,jsonrpc:'2.0',result:await req(j.method,j.params??[])};}
        catch(e){return {id:j.id,jsonrpc:'2.0',error:{code:e.code||-32000,message:e.message,data:e.data}};}
      };
      try{const data=JSON.parse(body);send(Array.isArray(data)?await Promise.all(data.map(handle)):await handle(data));}catch{response.writeHead(400).end();}
    });
    await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
    console.log('Fixture proof directory',folder,'read-only RPC','http://127.0.0.1:'+server.address().port);
  }else await evm.disconnect();
}catch(e){await evm.disconnect();console.error(e.message,e.stack?.split('\n').slice(1,5).join('\n'));process.exitCode=1;}
