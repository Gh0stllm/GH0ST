// Isolate the operator journal, network transport, and BOTH authority keys. Test only.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Wallet,parseEther,toQuantity,Transaction} from 'ethers';
import ganache from 'ganache';
const real=fileURLToPath(new URL('../',import.meta.url));
test('one funding review runs all six steps, refunds and reconciles idempotently on an isolated EVM',async()=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'cutover-offline-')),funding=Wallet.createRandom();
 const env=ganache.provider({logging:{quiet:true},wallet:{accounts:[{secretKey:funding.privateKey,balance:toQuantity(parseEther('10'))}]},chain:{chainId:4663,hardfork:'shanghai'}});
 const local=(method,params=[])=>env.request({method,params});
 try{
  for(const name of ['release','reports'])await fs.mkdir(path.join(folder,name));
  for(const name of ['scripts','node_modules','artifacts'])await fs.symlink(path.join(real,name),path.join(folder,name));
  for(const name of ['plan','run','common']){
    let code=await fs.readFile(path.join(real,'release',name+'.mjs'),'utf8');
    if(name==='common'){code=code.replace('0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6',funding.address);}
    await fs.writeFile(path.join(folder,'release',name+'.mjs'),code);
  }
  const module=n=>import(pathToFileURL(path.join(folder,'release',n+'.mjs')).href);
  const C=await module('common'),P=await module('plan'),R=await module('run');
  assert.equal(C.owner,funding.address);
  const source=(await fs.readFile(path.join(real,'test/guard-verifier-runtime.hex'),'utf8')).trim();
  await local('evm_setAccountCode',[C.verifier,source]);
  async function rpc(method,params=[]){
    if(method==='debug_traceCall')throw Error('trace unavailable in offline test');
    if(method==='eth_gasPrice'&&C.exists('signed-refund'))return toQuantity(BigInt(await local(method))*11n/10n);
    if(method==='eth_getBlockByNumber'&&params[0]!=='latest'&&params[0]!=='pending'){
      const b=await local(method,params);if(!b&&BigInt(params[0])===BigInt(await local('eth_blockNumber'))+1n)await local('evm_mine');return b||local(method,params);
    }
    const overrides=['eth_estimateGas','eth_call'].includes(method)?params[2]:undefined;
    const checkpoint=overrides?await local('evm_snapshot'):null;
    try{
      if(overrides)for(const [address,state] of Object.entries(overrides)){
        if(state.code)await local('evm_setAccountCode',[address,state.code]);if(state.balance)await local('evm_setAccountBalance',[address,state.balance]);if(state.nonce)await local('evm_setAccountNonce',[address,state.nonce]);
        for(const[k,v] of Object.entries(state.stateDiff||{}))await local('evm_setAccountStorageAt',[address,k,v]);
      }
      return await local(method,overrides?[params[0],'latest']:params);
    }catch(e){if(e.code===-32000||e.code===-32015||e.data)e.revert=typeof e.data==='string'?e.data:e.data?.result;throw e;}
    finally{if(checkpoint)await local('evm_revert',[checkpoint]);}
  }
  const p=await P.prepare(rpc);assert.equal(p.steps.length,6);assert.equal(Transaction.from(p.unsigned).data,P.commitment(p));
  await assert.rejects(R.execute(rpc),/Waiting for/);
  C.save('funding',{raw:await funding.signTransaction(Transaction.from(p.unsigned))});
  const proof=await R.execute(rpc);assert.deepEqual(proof.transactions.map(r=>r.status),[1,1,1,1,1,0,1,1]);
  assert.equal(proof.snapshots.dual.totalSupplyWei,String(2n*10n**18n));assert.equal(proof.rejectedReason,'NotMinter()');
  assert.equal(BigInt(proof.netMainWalletDebitWei),BigInt(proof.feeWei)+BigInt(proof.residualWei));
  const original=Transaction.from(C.load('signed-refund').raw),revision=C.load('signed-refund-dynamic'),settled=Transaction.from(revision.raw);
  assert.equal(revision.previousUnbroadcast,original.hash);assert.equal(C.exists('attempt-'+original.hash.slice(2)),false);
  assert.equal(settled.hash,proof.transactions.at(-1).hash);assert.equal(settled.nonce,original.nonce);assert.equal(settled.to,funding.address);
  assert(settled.maxFeePerGas<=BigInt(p.maxFeeWei)&&settled.gasLimit<=BigInt(p.refundGasLimit));
  assert.equal((await R.execute(rpc)).transactions.at(-1).hash,proof.transactions.at(-1).hash);
 }finally{await env.disconnect();await fs.rm(folder,{recursive:true,force:true});}
});
