import assert from 'node:assert/strict';
import { Interface, Transaction, ZeroAddress, formatEther, getAddress, keccak256 } from 'ethers';
import { art,amount,chainId,owner,verifier,verifierCodeHash,Q,save,load,exists,credentials,checkSigned,asRequest,reverted,delay,publicReport } from './common.mjs';
import { budget,commitment } from './plan.mjs';

const ti=()=>new Interface(art('CutoverDemoToken').abi);
const ci=()=>new Interface(art('CutoverMintController').abi);
const number=v=>Number(BigInt(v));
export async function canonical(rpc,tx,status,wait=true){
  const start=Date.now();do{
    const rc=await rpc('eth_getTransactionReceipt',[tx.hash]);
    if(rc){
      assert(rc.transactionHash===tx.hash&&number(rc.status)===status,'Unexpected receipt status/hash for '+tx.hash);
      assert(getAddress(rc.from)===tx.from&&((rc.to&&getAddress(rc.to))||null)===tx.to);
      const [block,child,remote]=await Promise.all([rpc('eth_getBlockByNumber',[rc.blockNumber,false]),rpc('eth_getBlockByNumber',[Q(BigInt(rc.blockNumber)+1n),false]),rpc('eth_getTransactionByHash',[tx.hash])]);
      assert(block?.hash===rc.blockHash,'Receipt no longer canonical.');
      assert(remote && remote.hash===tx.hash && remote.input.toLowerCase()===tx.data.toLowerCase() && BigInt(remote.value)===tx.value && number(remote.nonce)===tx.nonce && getAddress(remote.from)===tx.from,'Mined transaction differs from signed bytes.');
      if(child && child.parentHash===block.hash)return rc;
    }
    if(!wait)return null;
    await delay(1500);
  }while(Date.now()-start<150000);
  throw Error('Awaiting canonical receipt for '+tx.hash+'. Run execute again to reconcile the same signed bytes.');
}
function lockAttempt(tx){
  const name='attempt-'+tx.hash.slice(2);
  try{save(name,{hash:tx.hash,when:new Date().toISOString()});return true;}catch(e){if(e.code==='EEXIST')return false;throw e;}
}
async function submit(rpc,tx,status,retryHash){
  const mined=await canonical(rpc,tx,status,false);if(mined)return mined;
  const known=await rpc('eth_getTransactionByHash',[tx.hash]);
  if(!known){
    const [pending,latest,block]=await Promise.all([rpc('eth_getTransactionCount',[tx.from,'pending']),rpc('eth_getTransactionCount',[tx.from,'latest']),rpc('eth_getBlockByNumber',['latest',false])]);
    if(number(latest)!==tx.nonce){const reread=await canonical(rpc,tx,status,false);if(reread)return reread;throw Error('Nonce already consumed; reconcile '+tx.hash);}
    assert(number(pending)===tx.nonce,'A different pending transaction uses this nonce.');
    assert(BigInt(block.baseFeePerGas)<=(tx.maxFeePerGas??tx.gasPrice),'Gas exceeds signed ceiling; wait for the approved rate.');
    if(lockAttempt(tx)||retryHash===tx.hash){
      try{assert.equal((await rpc('eth_sendRawTransaction',[tx.serialized])).toLowerCase(),tx.hash.toLowerCase());}catch(e){
        if(!await rpc('eth_getTransactionByHash',[tx.hash])&&!await rpc('eth_getTransactionReceipt',[tx.hash]))throw Error('RPC has not confirmed '+tx.hash+'. Reconcile this hash before a same-bytes retry.');
      }
    }else throw Error('An earlier broadcast had an uncertain result for '+tx.hash+'. Reconcile before a same-bytes retry.');
  }
  return canonical(rpc,tx,status);
}
function row(id,rc){const gasUsed=BigInt(rc.gasUsed),price=BigInt(rc.effectiveGasPrice);return {id,hash:rc.transactionHash,from:getAddress(rc.from),to:rc.to?getAddress(rc.to):null,status:number(rc.status),blockNumber:number(rc.blockNumber),blockHash:rc.blockHash,gasUsed:Number(gasUsed),effectiveGasPriceWei:String(price),feeWei:String(gasUsed*price)};}
async function read(rpc,to,iface,name,args,tag){return iface.decodeFunctionResult(name,await rpc('eth_call',[{to,data:iface.encodeFunctionData(name,args)},tag]))[0];}
async function snapshot(rpc,p,id,tag){
  const [minter,supply,balance,nonce]=await Promise.all([read(rpc,p.token,ti(),'minter',[],tag),read(rpc,p.token,ti(),'totalSupply',[],tag),read(rpc,p.token,ti(),'balanceOf',[p.recipient],tag),id==='token'?null:read(rpc,p.controller,ci(),'nextNonce',[],tag)]);
  const exp=['token','controller'].includes(id)?0n:id==='dual'?amount*2n:amount;
  assert.equal(supply,exp);assert.equal(balance,exp);assert.equal(minter,['token','controller','baseline'].includes(id)?p.sponsor:p.controller);assert.equal(nonce,id==='token'?null:id==='dual'?1n:0n);
  return {minter,totalSupplyWei:String(supply),recipientBalanceWei:String(balance),nextNonce:nonce===null?null:String(nonce)};
}
function logs(rc,addr,iface,name){return rc.logs.filter(l=>getAddress(l.address)===addr).map(l=>{try{return iface.parseLog(l);}catch{return null;}}).filter(l=>l?.name===name);}
async function verifyStep(rpc,p,s,tx,rc){
  const tag=rc.blockNumber;
  if(s.id==='token'||s.id==='controller'){
    assert.equal(getAddress(rc.contractAddress),p[s.id]);assert.equal(keccak256(await rpc('eth_getCode',[p[s.id],tag])),p[s.id+'CodeHash']);
  }
  if(s.id==='controller'){
    for(const [prop,expected] of Object.entries({token:p.token,ownerECDSA:p.sponsor,pqPublicKey:p.pk,verifier,verifierCodeHash})){
      assert.equal(await read(rpc,p.controller,ci(),prop,[],tag),expected);
    }
  }
  if(s.id==='token'||s.id==='handoff'){
    const e=logs(rc,p.token,ti(),'MinterTransferred');assert.equal(e.length,1);assert.equal(e[0].args[0],s.id==='token'?ZeroAddress:p.sponsor);assert.equal(e[0].args[1],s.id==='token'?p.sponsor:p.controller);
  }
  if(s.id==='rejected'){
    assert.equal(rc.logs.length,0);assert.equal(s.data,p.steps.find(t=>t.id==='baseline').data);
    await reverted(rpc('eth_call',[asRequest(tx),Q(BigInt(tag)-1n)]));
  }
  if(s.id==='baseline'||s.id==='dual'){
    const e=logs(rc,p.token,ti(),'Transfer');assert.equal(e.length,1);assert.equal(e[0].args[0],ZeroAddress);assert.equal(e[0].args[1],p.recipient);assert.equal(e[0].args[2],amount);
  }
  if(s.id==='dual'){
    const e=logs(rc,p.controller,ci(),'MintAuthorized');assert.equal(e.length,1);assert.equal(e[0].args[0],p.mintDigest);assert.equal(e[0].args[1],p.recipient);assert.equal(e[0].args[2],amount);assert.equal(e[0].args[3],0n);assert.equal(e[0].args[4],p.sponsor);
  }
  return snapshot(rpc,p,s.id,tag);
}
async function stepTx(p,s,w){
  assert.equal(keccak256(s.data),s.dataHash);
  const unsigned=Transaction.from({type:2,chainId,nonce:s.nonce,to:s.to,value:0,data:s.data,gasLimit:BigInt(s.gasLimit),maxFeePerGas:BigInt(p.maxFeeWei),maxPriorityFeePerGas:0,accessList:[]});
  const k='signed-'+s.id;if(!exists(k)){try{save(k,{raw:await w.signTransaction(unsigned)});}catch(e){if(e.code!=='EEXIST')throw e;}}
  return checkSigned(load(k).raw,unsigned.unsignedSerialized,p.sponsor);
}
async function sweep(rpc,p,w,retryHash){
  const k='signed-refund',limit=BigInt(p.refundGasLimit);
  if(!exists(k)){
    const [bal,quote,code]=await Promise.all([rpc('eth_getBalance',[p.sponsor,'latest']),rpc('eth_gasPrice'),rpc('eth_getCode',[owner,'latest'])]);
    assert.equal(code,'0x','Funding wallet changed code; refund requires review.');
    const price=BigInt(quote),balance=BigInt(bal),max=BigInt(p.maxFeeWei);assert(price>0n&&price<=max,'Refund gas exceeds the approved fee cap.');
    if(balance<=price*limit)return null;
    const value=balance-price*limit, req={from:p.sponsor,to:owner,value:Q(value),data:'0x'};
    const exact=BigInt(await rpc('eth_estimateGas',[req]));assert(exact<=limit && exact>0n);
    // The exact estimate can include a small safety padding. That difference, if any, stays as published residual.
    const unsigned=Transaction.from({type:0,chainId,nonce:p.steps.length,to:owner,value:balance-exact*price,data:'0x',gasLimit:exact,gasPrice:price});
    const raw=await w.signTransaction(unsigned);
    try{save(k,{raw});}catch(e){if(e.code!=='EEXIST')throw e;}
  }
  function checkRefund(raw){
    const tx=Transaction.from(raw),price=tx.maxFeePerGas??tx.gasPrice;
    assert(tx.from===p.sponsor&&tx.to===owner&&tx.data==='0x'&&tx.value>0n&&tx.value<=BigInt(p.fundingWei)&&tx.chainId===BigInt(chainId)&&tx.nonce===p.steps.length&&tx.gasLimit<=limit&&price>0n&&price<=BigInt(p.maxFeeWei));
    return tx;
  }
  let tx=checkRefund(load(k).raw);
  const replacement='signed-refund-dynamic';
  if(!exists(replacement)&&!exists('attempt-'+tx.hash.slice(2))){
    const [block,market,latest,pending,known,mined,balance,code]=await Promise.all([
      rpc('eth_getBlockByNumber',['latest',false]),rpc('eth_gasPrice'),rpc('eth_getTransactionCount',[p.sponsor,'latest']),rpc('eth_getTransactionCount',[p.sponsor,'pending']),
      rpc('eth_getTransactionByHash',[tx.hash]),rpc('eth_getTransactionReceipt',[tx.hash]),rpc('eth_getBalance',[p.sponsor,'latest']),rpc('eth_getCode',[owner,'latest'])]);
    // Only an unbroadcast legacy quote may be superseded. Preserve it alongside the actual
    // signature. A bounded EIP-1559 reserve avoids missing every moving base-fee quote.
    if(tx.type===0&&!known&&!mined&&BigInt(market)>tx.gasPrice){
      assert.equal(code,'0x');assert.equal(Number(latest),tx.nonce);assert.equal(Number(pending),tx.nonce);
      const cap=BigInt(p.maxFeeWei), quote=BigInt(market), padded=(quote*9n+7n)/8n, ceiling=padded<cap?padded:cap;
      assert(ceiling>=BigInt(block.baseFeePerGas)&&quote<=cap,'Refund market gas exceeds reviewed fee ceiling.');
      const request={from:p.sponsor,to:owner,data:'0x',value:Q(BigInt(balance)-limit*ceiling)};
      const gas=BigInt(await rpc('eth_estimateGas',[request]));assert(gas>0n&&gas<=limit);
      const value=BigInt(balance)-gas*ceiling;assert(value>0n);
      const raw=await w.signTransaction({type:2,chainId,nonce:tx.nonce,to:owner,data:'0x',value,gasLimit:gas,maxFeePerGas:ceiling,maxPriorityFeePerGas:0n});
      assert(!exists('attempt-'+tx.hash.slice(2)),'A refund submission appeared during requote.');
      try{save(replacement,{previousUnbroadcast:tx.hash,raw});}catch(e){if(e.code!=='EEXIST')throw e;}
    }
  }
  if(exists(replacement)){
    const revision=load(replacement);assert.equal(revision.previousUnbroadcast,tx.hash);assert(!exists('attempt-'+tx.hash.slice(2)));
    tx=checkRefund(revision.raw);assert(tx.type===2&&tx.maxPriorityFeePerGas===0n);
  }
  return {tx,rc:await submit(rpc,tx,1,retryHash)};
}
export async function execute(rpc,retryHash=null,onStep=()=>{}){
  assert(exists('funding'),'Waiting for the signed funding review.');
  const p=load('plan'),w=credentials().wallet;
  assert.equal(w.address,p.sponsor);assert.equal(commitment(p),p.commitment);assert.equal(String(budget(p)),p.fundingWei);
  assert.equal(number(await rpc('eth_chainId')),chainId);assert.equal(keccak256(await rpc('eth_getCode',[verifier,'latest'])),verifierCodeHash);
  const funding=checkSigned(load('funding').raw,p.unsigned,owner);
  assert(funding.to===p.sponsor&&funding.value===budget(p)&&funding.data===p.commitment);
  const transactions=[],snapshots={};
  onStep('funding');const f=await submit(rpc,funding,1,retryHash);transactions.push(row('funding',f));
  for(const s of p.steps){
    onStep(s.id);const tx=await stepTx(p,s,w);
    if(!await rpc('eth_getTransactionReceipt',[tx.hash])){
      const req=asRequest(tx);
      if(s.id==='rejected')await reverted(rpc('eth_call',[req,'latest']));
      else{const expected=await rpc('eth_call',[req,'latest']);if(!s.to)assert.equal(keccak256(expected),p[s.id+'CodeHash']);assert(BigInt(await rpc('eth_estimateGas',[req]))<=tx.gasLimit,'Current gas exceeds the signed cap for '+s.id);}
    }
    const rc=await submit(rpc,tx,s.expectedStatus,retryHash);transactions.push(row(s.id,rc));snapshots[s.id]=await verifyStep(rpc,p,s,tx,rc);
  }
  onStep('refund');const returned=await sweep(rpc,p,w,retryHash);if(returned)transactions.push(row('refund',returned.rc));
  const last=transactions.at(-1),tag=Q(last.blockNumber),residual=BigInt(await rpc('eth_getBalance',[p.sponsor,tag]));
  const returnedWei=returned?.tx.value||0n,feeWei=transactions.reduce((n,t)=>n+BigInt(t.feeWei),0n),sponsorFees=feeWei-BigInt(transactions[0].feeWei);
  assert.equal(BigInt(p.fundingWei),returnedWei+sponsorFees+residual,'Gas escrow conservation failed; review unsolicited transfers.');
  assert.equal(keccak256(await rpc('eth_getCode',[p.token,'latest'])),p.tokenCodeHash);assert.equal(keccak256(await rpc('eth_getCode',[p.controller,'latest'])),p.controllerCodeHash);
  const proof={schemaVersion:1,chainId,status:'verified',owner,oldWallet:p.sponsor,recipient:p.recipient,token:p.token,controller:p.controller,verifier,pqPublicKey:p.pk,mintDigest:p.mintDigest,amountWei:p.amountWei,tokenSymbol:'CUTDEMO',transactions,snapshots,rejectedReason:'NotMinter()',feeWei:String(feeWei),feeEth:formatEther(feeWei),fundingWei:p.fundingWei,returnedWei:String(returnedWei),residualWei:String(residual),netMainWalletDebitWei:String(BigInt(p.fundingWei)+BigInt(transactions[0].feeWei)-returnedWei),maxMainWalletDebitEth:p.maxDebitEth,security:{regrant:'none',proxy:'none'},commitment:p.commitment,tokenCodeHash:p.tokenCodeHash,controllerCodeHash:p.controllerCodeHash};
  for(const t of transactions){const b=await rpc('eth_getBlockByNumber',[Q(t.blockNumber),false]);assert.equal(b.hash,t.blockHash);}
  publicReport('mainnet-proof',proof);onStep('verified');return proof;
}
