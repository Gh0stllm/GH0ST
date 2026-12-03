import assert from 'node:assert/strict';
import {Transaction,formatEther,getAddress,id,keccak256} from 'ethers';
import {canonical} from '../../release/run.mjs';
import {chainId,verifier,verifierCodeHash,checkSigned,Q,reverted} from '../../release/common.mjs';
import {budget,commitment} from './plan.mjs';
import {snapshot,artifacts} from './scenario.mjs';

function row(id,label,policy,receipt){
  const gas=BigInt(receipt.gasUsed),price=BigInt(receipt.effectiveGasPrice);
  return {id,label,policy,hash:receipt.transactionHash,from:getAddress(receipt.from),to:receipt.to?getAddress(receipt.to):null,status:Number(receipt.status),
    blockNumber:Number(receipt.blockNumber),blockHash:receipt.blockHash,gasUsed:Number(gas),effectiveGasPriceWei:String(price),feeWei:String(gas*price)};
}
async function settle(rpc,journal,tx,status,resumeHash){
  const settled=await canonical(rpc,tx,status,false);if(settled)return settled;
  if(!await rpc('eth_getTransactionByHash',[tx.hash])){
    const [confirmed,pending,block]=await Promise.all([rpc('eth_getTransactionCount',[tx.from,'latest']),rpc('eth_getTransactionCount',[tx.from,'pending']),rpc('eth_getBlockByNumber',['latest',false])]);
    if(Number(confirmed)!==tx.nonce){
      const reread=await canonical(rpc,tx,status,false);if(reread)return reread;
      throw Error('Nonce consumed, reconcile '+tx.hash);
    }
    assert.equal(Number(pending),tx.nonce,'Unknown pending nonce; awaiting reconciliation');
    assert(BigInt(block.baseFeePerGas)<=tx.maxFeePerGas,'Market gas exceeds the signed ceiling');
    const name='attempt-'+tx.hash.slice(2),first=journal.putOnce(name,{hash:tx.hash,at:new Date().toISOString()});
    assert(first||resumeHash===tx.hash,'Uncertain earlier attempt. Reconcile '+tx.hash+' before resubmitting the identical bytes.');
    try{assert.equal(await rpc('eth_sendRawTransaction',[tx.serialized]),tx.hash);}
    catch{
      const [known,mined]=await Promise.all([rpc('eth_getTransactionByHash',[tx.hash]),rpc('eth_getTransactionReceipt',[tx.hash])]);
      assert(known||mined,'Awaiting acknowledgement of '+tx.hash+'. Do not create another transfer.');
    }
  }
  return canonical(rpc,tx,status);
}
async function signed(journal,name,w,unsigned){
  if(!journal.exists(name))journal.putOnce(name,{raw:await w.signTransaction(unsigned)});
  return checkSigned(journal.load(name).raw,Transaction.from(unsigned).unsignedSerialized,w.address);
}
async function refund(rpc,journal,p,w,resumeHash){
  const name='signed-refund',limit=BigInt(p.refundGasLimit),cap=BigInt(p.maxFeeWei);
  if(!journal.exists(name)){
    const [balance,price,block,code]=await Promise.all([rpc('eth_getBalance',[p.sponsor,'latest']),rpc('eth_gasPrice'),rpc('eth_getBlockByNumber',['latest',false]),rpc('eth_getCode',[p.owner,'latest'])]);
    assert.equal(code,'0x','The original funding wallet now has code; reconcile the refund manually.');
    const funds=BigInt(balance),market=BigInt(price);
    assert(market>0n&&market<=cap&&BigInt(block.baseFeePerGas)<=cap,'Refund quote exceeds the reviewed ceiling');
    if(funds<=limit*cap)return null;
    const quote=BigInt(await rpc('eth_estimateGas',[{from:p.sponsor,to:p.owner,value:Q(funds-limit*cap),data:'0x'}]));assert(quote>0n&&quote<=limit);
    // Keep room for the batch posting fee. Any remaining dust is reflected in the public report.
    const maxPrice=market*5n/4n<cap?market*5n/4n:cap;
    assert(maxPrice>=BigInt(block.baseFeePerGas));
    const raw=await w.signTransaction({type:2,chainId,nonce:p.steps.length,to:p.owner,value:funds-limit*maxPrice,gasLimit:limit,maxFeePerGas:maxPrice,maxPriorityFeePerGas:0,data:'0x'});
    journal.putOnce(name,{raw});
  }
  const tx=Transaction.from(journal.load(name).raw);
  assert(tx.from===p.sponsor&&tx.to===p.owner&&tx.type===2&&tx.data==='0x'&&tx.value>0n&&tx.value<=BigInt(p.fundingWei)&&
    tx.chainId===4663n&&tx.nonce===p.steps.length&&tx.gasLimit===limit&&tx.maxFeePerGas<=cap&&tx.maxPriorityFeePerGas===0n);
  return {tx,receipt:await settle(rpc,journal,tx,1,resumeHash)};
}
export async function execute(rpc,journal,resumeHash=null,onStep=()=>{}){
  assert(journal.exists('funding'),'Waiting for the four-control funding signature.');
  const p=journal.load('plan'),keys=journal.keys();keys.pqSecret.fill(0);
  assert.equal(keys.wallet.address,p.sponsor);assert.equal(p.owner,journal.owner);assert.equal(p.scope,journal.scope);assert.equal(p.commitment,commitment(p));assert.equal(budget(p),BigInt(p.fundingWei));
  assert.equal(Number(await rpc('eth_chainId')),chainId);assert.equal(keccak256(await rpc('eth_getCode',[verifier,'latest'])),verifierCodeHash);
  const funding=checkSigned(journal.load('funding').raw,p.unsigned,p.owner);
  assert(funding.to===p.sponsor&&funding.data===p.commitment&&funding.value===budget(p)&&funding.maxFeePerGas===BigInt(p.maxFeeWei));
  onStep('funding');const f=await settle(rpc,journal,funding,1,resumeHash);
  const transactions=[row('funding','Fund the dedicated demo wallet','gas',f)],snapshots={};
  const a=await artifacts(),authorizations={};
  for(const s of p.steps){
    onStep(s.id);
    assert.equal(keccak256(s.data),s.dataHash);
    const tx=await signed(journal,'signed-'+s.id,keys.wallet,{type:2,chainId,nonce:s.nonce,to:s.to,data:s.data,value:0,
      maxFeePerGas:BigInt(p.maxFeeWei),maxPriorityFeePerGas:0,gasLimit:BigInt(s.gasLimit)});
    const rc=await settle(rpc,journal,tx,s.expectedStatus,resumeHash);
    if(!s.to){
      const key={deployV1:'v1',deployV2:'v2',deployProxy:'proxy',deployController:'controller'}[s.id];
      assert.equal(getAddress(rc.contractAddress),p.addresses[key]);
      assert.equal(keccak256(await rpc('eth_getCode',[p.addresses[key],rc.blockNumber])),p.codeHashes[key]);
    }
    if(s.rejection){
      assert.equal(rc.logs.length,0);
      await reverted(rpc('eth_call',[{from:p.sponsor,to:s.to,data:s.data},Q(BigInt(rc.blockNumber)-1n)]),id(s.rejection).slice(0,10));
    }
    if(s.to===p.addresses.controller){
      const logs=rc.logs.filter(l=>getAddress(l.address)===s.to).map(l=>a.controller.iface.parseLog(l)).filter(l=>l?.name==='Authorized');
      assert.equal(logs.length,1);const [digest,action,nonce]=logs[0].args;
      const actionFor={upgrade:0,grant:1,revoke:1,setFee:2,reopen:3};
      assert.equal(Number(action),actionFor[s.id]);assert.equal(Number(nonce),Object.keys(authorizations).length);
      authorizations[s.id]={digest,action:Number(action),nonce:String(nonce)};
    }
    const state=await snapshot(rpc,p,s,rc.blockNumber);
    assert.deepEqual(state,s.expectedState,'Unexpected state for '+s.id);
    if(state)snapshots[s.id]=state;
    transactions.push(row(s.id,s.label,s.policy,rc));
  }
  onStep('refund');const ret=await refund(rpc,journal,p,keys.wallet,resumeHash);
  if(ret)transactions.push(row('refund','Return unused ETH to the funding wallet','gas',ret.receipt));
  const residual=BigInt(await rpc('eth_getBalance',[p.sponsor,Q(transactions.at(-1).blockNumber)])),returned=ret?.tx.value??0n;
  const fee=transactions.reduce((n,t)=>n+BigInt(t.feeWei),0n),fundingFee=BigInt(transactions[0].feeWei);
  assert.equal(fee-fundingFee+residual+returned,BigInt(p.fundingWei),'Gas account reconciliation failed');
  for(const t of transactions)assert.equal((await rpc('eth_getBlockByNumber',[Q(t.blockNumber),false])).hash,t.blockHash);
  const report={schemaVersion:1,suite:p.suite,scope:p.scope,chainId,status:'verified',addresses:p.addresses,owner:p.owner,sponsor:p.sponsor,
    recipient:p.recipient,feeRecipient:p.feeRecipient,pqPublicKey:p.pqPublicKey,verifier,marker:p.marker,expiry:p.expiry,codeHashes:p.codeHashes,
    commitment:p.commitment,transactions,snapshots,authorizations,feeWei:String(fee),feeEth:formatEther(fee),fundingWei:p.fundingWei,
    residualWei:String(residual),returnedWei:String(returned),netMainWalletDebitWei:String(BigInt(p.fundingWei)+fundingFee-returned),maxMainWalletDebitEth:p.maxDebitEth};
  journal.report('mainnet-proof',report);onStep('verified');return report;
}
