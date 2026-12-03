import assert from 'node:assert/strict';
import test from 'node:test';
import { Wallet, Transaction, getCreateAddress, keccak256, hexlify, randomBytes } from 'ethers';
import { checkSigned, oldError, reverted, owner, verifier, withHistoricalState } from './common.mjs';
import { budget, commitment } from './plan.mjs';
import { canonical } from './run.mjs';

const w=Wallet.createRandom();
test('archive fallback pins the canonical block and handles historical state reads only',async()=>{
 const methods=[];const primary=async(method,params)=>{
   if(method==='eth_getBlockByNumber')return {hash:'0xaaa'};
   if(method==='eth_call'&&params[1]==='0x5'){const e=Error();e.rpcMessage='historical state is not available';throw e;}
   return 'primary';
 };
 const transport=async(url,{body})=>{const {method}=JSON.parse(body);methods.push(method);
   const result=method==='eth_chainId'?'0x1237':method==='eth_getBlockByNumber'?{hash:url.includes('drpc')?'0xbbb':'0xaaa'}:'archived';
   return {ok:true,json:async()=>({result})};};
 const rpc=withHistoricalState(primary,transport);
 assert.equal(await rpc('eth_call',[{},'latest']),'primary');assert.equal(await rpc('eth_sendRawTransaction',['0x00']),'primary');assert.deepEqual(methods,[]);
 assert.equal(await rpc('eth_call',[{},'0x5']),'archived');assert.equal(methods.filter(m=>m==='eth_call').length,1);
});
const plan={sponsor:w.address,pk:hexlify(randomBytes(32)),token:getCreateAddress({from:w.address,nonce:0}),controller:getCreateAddress({from:w.address,nonce:1}),recipient:w.address,expiry:86400,maxFeeWei:'100',refundGasLimit:'22000',steps:[{id:'baseline',to:w.address,dataHash:keccak256('0xab'),gasLimit:'80',expectedStatus:1}]};
test('funding commitment binds the spender, asset, keys, action, amount policy and fee ceilings',()=>{
 const a=commitment(plan);assert.equal(budget(plan),2208000n);
 for(const change of [{pk:hexlify(randomBytes(32))},{recipient:owner},{maxFeeWei:'101'},{expiry:86401},{controller:verifier},{refundGasLimit:'22001'},{steps:[{...plan.steps[0],expectedStatus:0}]},{steps:[{...plan.steps[0],dataHash:keccak256('0xac')}]}])assert.notEqual(commitment({...plan,...change}),a);
});
test('signed byte matching rejects alternate recipient, value and signer',async()=>{
 const tx=Transaction.from({chainId:4663,type:2,nonce:0,to:plan.sponsor,value:101n,data:commitment(plan),maxPriorityFeePerGas:0,maxFeePerGas:1n,gasLimit:30000n}),raw=await w.signTransaction(tx);
 assert.equal(checkSigned(raw,tx.unsignedSerialized,w.address).from,w.address);
 assert.throws(()=>checkSigned(raw,tx.unsignedSerialized,owner));
 for(const change of [{value:102n},{to:owner},{chainId:1}]){const altered=tx.clone();for(const[k,v]of Object.entries(change))altered[k]=v;assert.throws(()=>checkSigned(raw,altered.unsignedSerialized,w.address));}
});
test('failure evidence requires the actual role-rejection selector',async()=>{
 const rejected=r=>{const e=Error('fixture');e.revert=r;return Promise.reject(e);};
 await reverted(rejected(oldError));await assert.rejects(reverted(Promise.resolve('0x')));await assert.rejects(reverted(rejected('0x')));
});
test('accepts only canonical receipt with its successor, matching status, sender and calldata',async()=>{
 const unsigned=Transaction.from({type:2,chainId:4663,nonce:0,to:owner,value:0,gasLimit:70000n,maxFeePerGas:12n,maxPriorityFeePerGas:0,data:'0x1234'}),tx=Transaction.from(await w.signTransaction(unsigned));
 const rc={transactionHash:tx.hash,from:w.address,to:owner,status:'0x0',blockNumber:'0x5',blockHash:'a'};
 const state={next:{parentHash:'a'},current:{hash:'a'},target:{hash:tx.hash,input:tx.data,value:'0x0',nonce:'0x0',from:w.address}};
 const rpc=async(m,p)=>m==='eth_getTransactionReceipt'?rc:m==='eth_getBlockByNumber'?(p[0]==='0x5'?state.current:state.next):state.target;
 assert.deepEqual(await canonical(rpc,tx,0,false),rc);
 await assert.rejects(canonical(rpc,tx,1,false));
 state.next=null;assert.equal(await canonical(rpc,tx,0,false),null);state.next={parentHash:'a'};state.target.input='0x99';await assert.rejects(canonical(rpc,tx,0,false));
 state.target.input=tx.data;state.current.hash='b';await assert.rejects(canonical(rpc,tx,0,false));
});
