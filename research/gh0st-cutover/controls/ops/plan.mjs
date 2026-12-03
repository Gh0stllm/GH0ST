import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import ganache from 'ganache';
import {AbiCoder,Transaction,formatEther,getAddress,hexlify,id,keccak256,parseEther,toBeHex} from 'ethers';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {chainId,verifier,verifierCodeHash,digest,reverted,Q} from '../../release/common.mjs';
import {scenario,snapshot,artifacts} from './scenario.mjs';

const pad=n=>toBeHex(n,32),abi=AbiCoder.defaultAbiCoder();
const reserve=g=>(g*135n+99n)/100n;
const simulatedBalance=Q(parseEther('20'));
export function budget(p){return p.steps.reduce((sum,s)=>sum+BigInt(s.gasLimit),BigInt(p.refundGasLimit))*BigInt(p.maxFeeWei);}
export function commitment(p){
  return digest({scope:'GH0ST Cutover four-control demonstration 1',owner:p.owner,chainId,pqPublicKey:p.pqPublicKey,
    sponsor:p.sponsor,addresses:p.addresses,recipient:p.recipient,feeRecipient:p.feeRecipient,verifier,marker:p.marker,expiry:p.expiry,
    maxFeeWei:p.maxFeeWei,refundGasLimit:p.refundGasLimit,refundTo:p.owner,
    steps:p.steps.map(s=>[s.id,s.label,s.policy,s.nonce,s.to,s.dataHash,s.expectedStatus,s.rejection,s.gasLimit])});
}
export function describe(p){
  const {steps,codeHashes,scope,suite,chainId,owner,sponsor,addresses,recipient,feeRecipient,pqPublicKey,expiry,marker,verifier,quotedBlock,quotedBlockHash,
    marketWei,maxFeeWei,commitment,maxDebitEth,estimatedFeesEth,fundingGasEstimate,fundingGasLimit,refundGasEstimate,refundGasLimit}=p;
  return {schemaVersion:1,suite,scope,chainId,status:'quoted',owner,sponsor,addresses,recipient,feeRecipient,pqPublicKey,verifier,marker,expiry,
    codeHashes,quotedBlock,quotedBlockHash,marketWei,maxFeeWei,commitment,fundingEth:formatEther(p.fundingWei),
    maxDebitEth,estimatedFeesEth,fundingGasEstimate,fundingGasLimit,refundGasEstimate,refundGasLimit,
    steps:steps.map(({data,expectedState,...rest})=>rest)};
}
async function overrides(local,p,fakeKey){
  const a=await artifacts();
  const slots=new Set(a.v2.storageLayout.storage.map(x=>pad(BigInt(x.slot))));
  slots.add('0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc');
  slots.add('0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103');
  for(const name of ['balanceOf','hasMintRole']){
    const entry=a.v2.storageLayout.storage.find(s=>s.label===name);assert(entry);
    for(const addr of [p.sponsor,p.recipient,p.feeRecipient])slots.add(keccak256(abi.encode(['address','uint256'],[addr,entry.slot])));
  }
  const out={};
  for(const [key,address] of Object.entries(p.addresses)){
    let code=await local('eth_getCode',[address,'latest']);if(code==='0x')continue;
    if(key==='controller'&&fakeKey){
      assert(code.includes(p.pqPublicKey.slice(2).toLowerCase()));
      code=code.replaceAll(p.pqPublicKey.slice(2).toLowerCase(),fakeKey.slice(2).toLowerCase());
    }
    const entries=key==='proxy'?[...slots]:key==='controller'?[pad(0n)]:[];
    const stateDiff=Object.fromEntries(await Promise.all(entries.map(async slot=>{
      const raw=await local('eth_getStorageAt',[address,slot,'latest']);return [slot,pad(raw==='0x'?0n:BigInt(raw))];
    })));
    out[address]={code,stateDiff};
  }
  out[p.sponsor]={balance:simulatedBalance,nonce:await local('eth_getTransactionCount',[p.sponsor,'latest'])};
  return out;
}
export async function prepare(rpc,journal,refresh=false){
  if(journal.exists('funding')||(!refresh&&journal.exists('plan')))return journal.load('plan');
  const keys=journal.keys(),{wallet}=keys;
  const [block,price,verifierCode,latest,pending,balance]=await Promise.all([
    rpc('eth_getBlockByNumber',['latest',false]),rpc('eth_gasPrice'),rpc('eth_getCode',[verifier,'latest']),
    rpc('eth_getTransactionCount',[wallet.address,'latest']),rpc('eth_getTransactionCount',[wallet.address,'pending']),rpc('eth_getBalance',[wallet.address,'latest'])]);
  assert.equal(keccak256(verifierCode),verifierCodeHash);assert(BigInt(latest)===0n&&latest===pending&&BigInt(balance)===0n,'Unexpected demo wallet activity. Reconcile the existing journal.');
  const expiry=Number(block.timestamp)+7*86400;
  const fake=slh.keygen(randomBytes(48));
  let original, substitute;
  // Quotations use throwaway PQ approvals. Usable dual signatures remain inside the private journal before publication.
  try{original=await scenario(keys,expiry);substitute=await scenario({...keys,pqSecret:fake.secretKey,pqPublic:hexlify(fake.publicKey)},expiry);}
  finally{keys.pqSecret.fill(0);fake.secretKey.fill(0);}
  const p={...original,suite:'cutover-controls',scope:journal.scope,chainId,owner:journal.owner,quotedBlock:Number(block.number),quotedBlockHash:block.hash,
    marketWei:String(BigInt(price)),maxFeeWei:String(BigInt(price)*2n),codeHashes:{}};
  const node=ganache.provider({chain:{chainId,hardfork:'shanghai',time:new Date(Number(block.timestamp)*1000)},
    miner:{blockGasLimit:32_000_000,timestampIncrement:0},logging:{quiet:true},wallet:{accounts:[{secretKey:wallet.privateKey,balance:simulatedBalance}]}});
  const local=(m,params=[])=>node.request({method:m,params});
  try{
    await local('evm_setAccountCode',[verifier,verifierCode]);
    for(const s of p.steps){
      const remote=substitute.steps[s.nonce], request={from:p.sponsor,to:s.to||undefined,data:s.data,value:'0x0'};
      const isDual=['upgrade','grant','revoke','setFee','reopen'].includes(s.id);
      const quote={...request,data:isDual?remote.data:s.data};
      const over=await overrides(local,p,isDual?substitute.pqPublicKey:null);
      const targetParams=[quote,block.number,over];
      let rhGas;
      if(s.rejection && journal.scope==='mainnet')await reverted(rpc('eth_call',targetParams),id(s.rejection).slice(0,10));
      else if(journal.scope==='mainnet')rhGas=BigInt(await rpc('eth_estimateGas',targetParams));
      const raw=await local('eth_sendTransaction',[{...request,gas:Q(10_000_000)}]);
      const rc=await local('eth_getTransactionReceipt',[raw]);assert.equal(Number(rc.status),s.expectedStatus,s.id+' failed in isolated rehearsal');
      if(!s.to){
        const key=Object.keys(p.addresses).find(k=>p.addresses[k]===getAddress(rc.contractAddress));assert(key);
        p.codeHashes[key]=keccak256(await local('eth_getCode',[p.addresses[key],'latest']));
      }
      const localGas=BigInt(rc.gasUsed),gas=rhGas??localGas;
      s.localGas=String(localGas);s.gasEstimate=String(gas);
      s.gasBasis=journal.scope==='fixture'?'Isolated local receipt':s.rejection?'Local mined revert; matching Robinhood call checked':'Robinhood eth_estimateGas with temporary state'+(isDual?' and a disposable PQ signature':'');
      s.gasLimit=String(reserve(gas>localGas?gas:localGas)+ (s.rejection?14000n:0n));
      s.expectedState=await snapshot(local,p,s,'latest');
    }
  }finally{await node.disconnect();}
  assert.deepEqual(p.steps.find(s=>s.id==='resumeTransfer').expectedState,{
    authority:p.addresses.controller,implementation:p.addresses.v2,responder:p.sponsor,handedOff:true,paused:false,
    pauseEpoch:'1',feeBps:'50',feeRecipient:p.feeRecipient,hasMintRole:false,version:'2',supplyWei:String(parseEther('1001')),
    holderBalanceWei:String(parseEther('891')),receiverBalanceWei:String(parseEther('109.45')),feeBalanceWei:String(parseEther('0.55')),nextNonce:'5',marker:p.marker
  });
  const refund=journal.scope==='fixture'?21000n:BigInt(await rpc('eth_estimateGas',[{from:p.sponsor,to:p.owner,value:'0x1'},block.number,{[p.sponsor]:{balance:simulatedBalance}}]));
  p.refundGasEstimate=String(refund);p.refundGasLimit=String(reserve(refund));p.fundingWei=String(budget(p));
  p.commitment=commitment(p);p.ownerNonce=Number(await rpc('eth_getTransactionCount',[p.owner,'pending']));
  const request={from:p.owner,to:p.sponsor,value:Q(BigInt(p.fundingWei)),data:p.commitment};
  const funding=BigInt(await rpc('eth_estimateGas',[request]));
  p.fundingGasEstimate=String(funding);p.fundingGasLimit=String(reserve(funding));
  p.unsigned=Transaction.from({type:2,chainId,nonce:p.ownerNonce,to:p.sponsor,data:p.commitment,value:BigInt(p.fundingWei),
    gasLimit:BigInt(p.fundingGasLimit),maxPriorityFeePerGas:0,maxFeePerGas:BigInt(p.maxFeeWei)}).unsignedSerialized;
  p.maxDebitEth=formatEther(BigInt(p.fundingWei)+BigInt(p.fundingGasLimit)*BigInt(p.maxFeeWei));
  p.estimatedFeesEth=formatEther(p.steps.reduce((n,s)=>n+BigInt(s.gasEstimate),funding+refund)*BigInt(p.marketWei));
  await preflight(rpc,journal,p);journal.save('plan',p,true);journal.report('mainnet-gas-review',describe(p));return p;
}
export async function preflight(rpc,journal,p){
  assert.equal(p.owner,journal.owner);assert.equal(p.scope,journal.scope);assert.equal(p.commitment,commitment(p));assert.equal(BigInt(p.fundingWei),budget(p));
  const tx=Transaction.from(p.unsigned);
  assert(tx.chainId===4663n&&tx.type===2&&tx.data===p.commitment&&tx.to===p.sponsor&&tx.value===budget(p)&&tx.nonce===p.ownerNonce&&tx.gasLimit===BigInt(p.fundingGasLimit)&&tx.maxFeePerGas===BigInt(p.maxFeeWei)&&tx.maxPriorityFeePerGas===0n);
  const [net,latest,pending,balance,nonce,next,sap,block,vc,...codes]=await Promise.all([rpc('eth_chainId'),rpc('eth_getTransactionCount',[p.owner,'latest']),rpc('eth_getTransactionCount',[p.owner,'pending']),rpc('eth_getBalance',[p.owner,'pending']),
    rpc('eth_getTransactionCount',[p.sponsor,'latest']),rpc('eth_getTransactionCount',[p.sponsor,'pending']),rpc('eth_getBalance',[p.sponsor,'latest']),rpc('eth_getBlockByNumber',['latest',false]),rpc('eth_getCode',[verifier,'latest']),...[p.sponsor,...Object.values(p.addresses)].map(a=>rpc('eth_getCode',[a,'latest']))]);
  assert.equal(Number(net),chainId);assert.equal(keccak256(vc),verifierCodeHash);
  assert(pending===latest&&Number(latest)===p.ownerNonce,'Funding wallet nonce changed. Refresh the unsigned review.');
  assert(Number(nonce)===0&&next===nonce&&BigInt(sap)===0n&&codes.every(c=>c==='0x'),'Demo wallet or addresses have prior activity.');
  assert(BigInt(balance)>=tx.value+tx.gasLimit*tx.maxFeePerGas,'Funding wallet balance below the maximum debit.');
  assert(Number(block.timestamp)+900<p.expiry&&BigInt(block.baseFeePerGas)<=tx.maxFeePerGas,'Expiry or live price outside signed budget.');
  const g=BigInt(await rpc('eth_estimateGas',[{from:p.owner,to:p.sponsor,data:tx.data,value:Q(tx.value)}]));assert(g<=tx.gasLimit);
}
