import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import ganache from 'ganache';
import {Transaction,Wallet} from 'ethers';
import {owner,signed} from './policy.mjs';

test('local signed deployment produces a receipt-bound manifest and rejects altered evidence',async t=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const scratch=await fs.mkdtemp(path.join(root,'.guard-rehearsal-'));
  t.after(()=>fs.rm(scratch,{recursive:true,force:true}));
  const release=path.join(scratch,'release');
  await fs.mkdir(release);
  await fs.symlink(path.join(root,'artifacts'),path.join(scratch,'artifacts'),'dir');
  const fixture=Wallet.createRandom();
  // A copy, with only the PUBLIC deployer address replaced, keeps mainnet authority hardcoded.
  // The disposable key stays in memory and the test has no network transport.
  const source=await fs.readFile(new URL('./policy.mjs',import.meta.url),'utf8');
  assert.equal(source.split(owner).length,2);
  await fs.writeFile(path.join(release,'policy.mjs'),source.replace(owner,fixture.address));
  await fs.copyFile(new URL('./finalize.mjs',import.meta.url),path.join(release,'finalize.mjs'));
  const policy=await import(pathToFileURL(path.join(release,'policy.mjs')));
  const {publication}=await import(pathToFileURL(path.join(release,'finalize.mjs')));
  const chain=ganache.provider({chain:{chainId:4663,hardfork:'shanghai'},logging:{quiet:true},
    wallet:{accounts:[{secretKey:fixture.privateKey,balance:'0x100000000000000000'}]}});
  t.after(()=>chain.disconnect());
  const rpc=(method,params=[])=>chain.request({method,params});
  // Ganache's eth_call CREATE simulation derives a different child address at nonce 0.
  // Execute the exact constructor in a snapshot, take its actual runtime, then rewind.
  const snapshot=await rpc('evm_snapshot');
  const init=policy.artifacts().init;
  const trial=await fixture.signTransaction({type:2,chainId:4663,nonce:0,data:init,gasLimit:3000000,
    maxFeePerGas:4000000000n,maxPriorityFeePerGas:0n});
  const trialHash=await rpc('eth_sendRawTransaction',[trial]);
  const trialReceipt=await rpc('eth_getTransactionReceipt',[trialHash]);
  const actualRuntime=await rpc('eth_getCode',[trialReceipt.contractAddress,'latest']);
  assert.equal(await rpc('evm_revert',[snapshot]),true);
  const quoteRpc=(method,args)=>method==='eth_call' && args[0].data===init && !args[0].to ? actualRuntime : rpc(method,args);
  const plan=await policy.quote(quoteRpc);
  const raw=await fixture.signTransaction(Transaction.from(plan.unsigned)), journal={plan,raw};
  assert.equal(policy.signed(raw,plan).from,fixture.address);
  assert.throws(()=>signed(raw,plan),/differs from the frozen review/);
  const tx=Transaction.from(plan.unsigned);
  tx.maxFeePerGas+=1n;
  assert.throws(()=>policy.signed(raw,{...plan,unsigned:tx.unsignedSerialized}),/differs from the frozen review/);
  const before=await policy.reconcile(rpc,journal);
  assert.equal(before.state,'signed-unconfirmed');
  await assert.rejects(publication(rpc,journal),/canonical deployment receipt/);
  const hash=await rpc('eth_sendRawTransaction',[raw]);
  const {proof,config}=await publication(rpc,journal);
  assert.equal(hash,before.transactionHash); assert.equal(proof.transactionHash,hash); assert.equal(proof.verified,true);
  assert.equal(config.factory,plan.factory); assert.equal(config.verifier,plan.verifier); assert.equal(config.factoryCodeHash,plan.factoryHash);
  assert.equal(config.verifierCodeHash,plan.verifierHash); assert.equal(config.deploymentBlock,1);
  assert.equal(proof.valueEth,'0'); assert.equal(proof.gasUsed>0,true);
  const altered=(method,change)=>(m,p)=>m===method?Promise.resolve(rpc(m,p)).then(obj=>change(obj,p)):rpc(m,p);
  await assert.rejects(publication(altered('eth_getTransactionReceipt',v=>({...v,blockHash:'0x'+'00'.repeat(32)})),journal),/not canonical/);
  await assert.rejects(publication(altered('eth_getTransactionReceipt',v=>({...v,status:'0x0'})),journal),/successful canonical deployment/);
  await assert.rejects(publication(altered('eth_getCode',(v,[address,tag])=>address===plan.verifier && tag==='latest'?'0x':v),journal),/Current verifier runtime differs/);
  await assert.rejects(publication(altered('eth_call',(v,[,tag])=>tag==='latest'?'0x'+'00'.repeat(32):v),journal),/Current verifier address differs/);
});
