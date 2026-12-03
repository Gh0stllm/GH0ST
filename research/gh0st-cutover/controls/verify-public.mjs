// Reconstruct the public four-control demonstration without access to a signing journal.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import solc from 'solc';
import { Interface, TypedDataEncoder, ZeroAddress, concat, getAddress, getBytes, getCreateAddress, hexlify,
  id, keccak256, parseEther, toQuantity, toUtf8Bytes, verifyTypedData, zeroPadValue } from 'ethers';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import { domain, types, MINTER_ROLE } from './typed.mjs';

const chainId=4663;
const fundingWallet='0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6';
const verifier='0x891B273174f1F29653841Ff209111227cc3b7d72';
const verifierHash='0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
const addresses=['v1','v2','proxy','controller'];
const steps=['deployV1','deployV2','deployProxy','deployController','handoff','rejectUpgrade','upgrade','rejectGrant','grant','mint','revoke','rejectMint','rejectFee','setFee','feeTransfer','pause','rejectPausedTransfer','rejectReopen','reopen','resumeTransfer'];
const errors={rejectUpgrade:'NotAuthority()',rejectGrant:'NotAuthority()',rejectMint:'NotMinter()',rejectFee:'NotAuthority()',rejectPausedTransfer:'TransfersPaused()',rejectReopen:'NotAuthority()'};
const dualIds=['upgrade','grant','revoke','setFee','reopen'];
const actionTypes=['Upgrade','MintRole','MintRole','Fee','Reopen'];
const actionKinds=[0,1,1,2,3];
const equalMoney=(value,actual)=>assert.equal(BigInt(value),BigInt(actual));
const addr=(a,b)=>assert.equal(getAddress(a),getAddress(b));
const eqhex=(a,b)=>assert.equal(a.toLowerCase(),b.toLowerCase());
const json=async url=>JSON.parse(await readFile(url,'utf8'));

let compiled;
async function artifacts() {
  if(compiled)return compiled;
  const sources={};
  for(const name of ['ControlsDemo','ControlsController']){
    const file='contracts/'+name+'.sol';sources[file]={content:await readFile(new URL(file,import.meta.url),'utf8')};
  }
  const settings={optimizer:{enabled:true,runs:200},viaIR:true,evmVersion:'shanghai',outputSelection:{'*':{
    '':['ast'],'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences']}}};
  const out=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings})));
  assert.match(solc.version(),/^0\.8\.30\+commit\.73712a01/);
  assert(!out.errors?.some(e=>e.severity==='error'),'Recompilation failed');
  const names=new Map();
  for(const f of Object.values(out.sources))for(const c of f.ast.nodes)for(const n of c.nodes||[])
    if(n.mutability==='immutable')names.set(String(n.id),n.name);
  compiled={};
  const classNames=['ControlsTokenV1','ControlsTokenV2','ControlsProxy','ControlsController'];
  for(const [i,k] of addresses.entries()){
    const file=k==='controller'?'ControlsController':'ControlsDemo';
    const a=out.contracts['contracts/'+file+'.sol'][classNames[i]];
    compiled[k]={iface:new Interface(a.abi),init:'0x'+a.evm.bytecode.object,
      runtime:'0x'+a.evm.deployedBytecode.object,
      fields:Object.entries(a.evm.deployedBytecode.immutableReferences).map(([key,offsets])=>[names.get(key),offsets])};
  }
  return compiled;
}

function fullRuntime(a,values) {
  const bytes=getBytes(a.runtime);
  for(const [key,offsets] of a.fields){
    assert(Object.hasOwn(values,key),'Unexpected immutable '+key);
    const encoded=getBytes(zeroPadValue(values[key],32));
    for(const {start,length} of offsets){assert.equal(length,32);bytes.set(encoded,start);}
  }
  return hexlify(bytes);
}

function checkedQuote(p,q,scope){
  assert(['fixture','mainnet'].includes(scope));
  assert.equal(p.status,'verified');assert.equal(q.status,'quoted');
  for(const key of ['scope','suite','chainId','schemaVersion','owner','sponsor','addresses','recipient','feeRecipient','pqPublicKey','verifier','marker','expiry','codeHashes','commitment'])
    assert.deepEqual(p[key],q[key],'Proof/quote mismatch: '+key);
  assert.equal(p.scope,scope);assert.equal(p.suite,'cutover-controls');assert.equal(p.chainId,chainId);assert.equal(p.schemaVersion,1);
  if(scope==='mainnet')addr(p.owner,fundingWallet);
  addr(p.verifier,verifier);assert.equal(p.marker,id('GH0ST Cutover Controls V2 release 1'));
  assert.equal(new Set([p.owner,p.sponsor,p.feeRecipient,p.recipient,...Object.values(p.addresses)].map(getAddress)).size,8);
  addresses.forEach((k,i)=>addr(p.addresses[k],getCreateAddress({from:p.sponsor,nonce:i})));
  assert.deepEqual(q.steps.map(s=>s.id),steps);
  const commitment={scope:'GH0ST Cutover four-control demonstration 1',owner:q.owner,chainId,pqPublicKey:q.pqPublicKey,
    sponsor:q.sponsor,addresses:q.addresses,recipient:q.recipient,feeRecipient:q.feeRecipient,verifier,marker:q.marker,expiry:q.expiry,
    maxFeeWei:q.maxFeeWei,refundGasLimit:q.refundGasLimit,refundTo:q.owner,
    steps:q.steps.map(s=>[s.id,s.label,s.policy,s.nonce,s.to,s.dataHash,s.expectedStatus,s.rejection,s.gasLimit])};
  assert.equal(keccak256(toUtf8Bytes(JSON.stringify(commitment))),p.commitment);
  const cap=BigInt(q.maxFeeWei);
  const funding=q.steps.reduce((n,s)=>n+BigInt(s.gasLimit),BigInt(q.refundGasLimit))*cap;
  equalMoney(funding,p.fundingWei);equalMoney(funding,parseEther(q.fundingEth));
  equalMoney(funding+BigInt(q.fundingGasLimit)*cap,parseEther(q.maxDebitEth));
  equalMoney(parseEther(p.maxMainWalletDebitEth),parseEther(q.maxDebitEth));
}

function getEvents(rc,address,iface,name){
  const topic=iface.getEvent(name).topicHash;
  return rc.logs.filter(l=>getAddress(l.address)===getAddress(address)&&l.topics[0]===topic)
    .map(l=>[...iface.parseLog(l).args]);
}
function oneEvent(rc,address,iface,name,args){
  assert.deepEqual(getEvents(rc,address,iface,name),[args],name+' event');
}

function expectedState(p,step){
  const at=steps.indexOf(step),after=s=>at>=steps.indexOf(s),old=p.sponsor,{proxy,v1,v2,controller}=p.addresses;
  assert(at>=2&&proxy);
  const amount=s=>parseEther(s).toString();
  return {authority:after('handoff')?controller:old,implementation:after('upgrade')?v2:v1,responder:old,
    handedOff:after('handoff'),paused:after('pause')&&!after('reopen'),
    pauseEpoch:after('pause')?'1':'0',feeBps:after('setFee')?'50':'0',feeRecipient:after('setFee')?p.feeRecipient:old,
    hasMintRole:after('grant')&&!after('revoke'),version:after('upgrade')?'2':'1',supplyWei:amount(after('mint')?'1001':'1000'),
    holderBalanceWei:amount(after('resumeTransfer')?'891':after('feeTransfer')?'901':after('mint')?'1001':'1000'),
    receiverBalanceWei:amount(after('resumeTransfer')?'109.45':after('feeTransfer')?'99.5':'0'),
    feeBalanceWei:amount(after('resumeTransfer')?'.55':after('feeTransfer')?'.5':'0'),
    nextNonce:step==='deployProxy'?null:String(dualIds.filter(after).length),marker:after('upgrade')?p.marker:null};
}
async function verifyState(p,r,rpc,abis) {
  const expected=expectedState(p,r.id);assert.deepEqual(p.snapshots[r.id],expected,'Reported state at '+r.id);
  const tag=toQuantity(r.blockNumber),pairs=[
    ['authority','proxy','authority'],['implementation','proxy','implementation'],['responder','proxy','responder'],
    ['handedOff','proxy','handedOff'],['paused','proxy','paused'],['pauseEpoch','proxy','pauseEpoch'],
    ['feeBps','proxy','feeBps'],['feeRecipient','proxy','feeRecipient'],['hasMintRole','proxy','hasMintRole',[p.sponsor]],
    ['version','v1','version'],['supplyWei','v1','totalSupply'],['holderBalanceWei','v1','balanceOf',[p.sponsor]],
    ['receiverBalanceWei','v1','balanceOf',[p.recipient]],['feeBalanceWei','v1','balanceOf',[p.feeRecipient]]];
  if(expected.nextNonce!==null)pairs.push(['nextNonce','controller','nextNonce']);
  if(expected.marker)pairs.push(['marker','v2','v2Marker']);
  // Bounded concurrent eth_call reads avoid exhausting shared public gateways.
  for(let i=0;i<pairs.length;i+=4)await Promise.all(pairs.slice(i,i+4).map(async([key,k,fn,args=[]])=>{
    const target=k==='controller'?p.addresses.controller:p.addresses.proxy;
    const iface=abis[k].iface,data=iface.encodeFunctionData(fn,args);
    const res=await rpc('eth_call',[{to:target,data},tag]);
    const value=iface.decodeFunctionResult(fn,res)[0];assert.equal(typeof value==='bigint'?String(value):value,expected[key],r.id+' '+key);
  }));
}

function validateAction(p,s,tx,rc,block,a,init,codeHash){
  const i=dualIds.indexOf(s.id);const primary=actionTypes[i],kind=actionKinds[i],nonce=BigInt(i),expiry=BigInt(p.expiry);
  const {proxy,controller,v2}=p.addresses;addr(tx.to,controller);
  const fn={Upgrade:'executeUpgrade',MintRole:'executeMintRole',Fee:'executeFee',Reopen:'executeReopen'}[primary];
  const decoded=a.controller.iface.decodeFunctionData(fn,tx.input);
  let args,extra;
  if(primary==='Upgrade'){args=[v2,codeHash,init];extra={implementation:v2,codeHash,initHash:keccak256(init)};}
  if(primary==='MintRole'){const enabled=s.id==='grant';args=[p.sponsor,enabled];extra={role:MINTER_ROLE,account:p.sponsor,enabled};}
  if(primary==='Fee'){args=[50,p.feeRecipient];extra={feeBps:50,recipient:p.feeRecipient};}
  if(primary==='Reopen'){args=[1];extra={pauseEpoch:1};}
  const ecdsa=decoded[decoded.length-2],pq=decoded[decoded.length-1];
  assert.equal(tx.input,a.controller.iface.encodeFunctionData(fn,[...args,nonce,expiry,ecdsa,pq]));
  const fields={target:proxy,...extra,nonce,expiry},defs={[primary]:types[primary]},d=domain(chainId,controller);
  const digest=TypedDataEncoder.hash(d,defs,fields);
  addr(verifyTypedData(d,defs,fields,ecdsa),p.sponsor);
  assert(slh.verify(getBytes(pq),getBytes(digest),getBytes(p.pqPublicKey)),'SLH-DSA signature failed');
  assert(BigInt(block.timestamp)<=expiry);
  oneEvent(rc,controller,a.controller.iface,'Authorized',[digest,BigInt(kind),nonce]);
  assert.deepEqual(p.authorizations[s.id],{digest,action:kind,nonce:String(nonce)});
}

function expectedCalls(p,a,init){
  const {controller,v1,v2}=p.addresses, original=p.sponsor;
  const fx=(k,n,args)=>a[k].iface.encodeFunctionData(n,args);
  const ctor=(k,args)=>concat([a[k].init,a[k].iface.encodeDeploy(args)]);
  return {deployV1:ctor('v1',[]),deployV2:ctor('v2',[]),deployProxy:ctor('proxy',[v1,original,original]),
    deployController:ctor('controller',[p.addresses.proxy,original,p.pqPublicKey,verifier]),
    handoff:fx('proxy','handoff',[controller]),rejectUpgrade:fx('proxy','upgradeToAndCall',[v2,init]),
    rejectGrant:fx('proxy','setMintRole',[original,true]),mint:fx('v1','mint',[original,parseEther('1')]),
    rejectMint:fx('v1','mint',[original,parseEther('1')]),rejectFee:fx('proxy','setFee',[50,p.feeRecipient]),
    feeTransfer:fx('v1','transfer',[p.recipient,parseEther('100')]),pause:fx('proxy','pause',[]),
    rejectPausedTransfer:fx('v1','transfer',[p.recipient,parseEther('10')]),rejectReopen:fx('proxy','reopen',[]),
    resumeTransfer:fx('v1','transfer',[p.recipient,parseEther('10')])};
}

function verifyEvents(p,s,rc,a) {
  const token=p.addresses.proxy,old=p.sponsor,control=p.addresses.controller;
  const ev=(name,args)=>oneEvent(rc,token,a.proxy.iface,name,args);
  if(s.id==='deployProxy'){
    ev('AuthorityTransferred',[ZeroAddress,old]);ev('Upgraded',[p.addresses.v1]);
    ev('Transfer',[ZeroAddress,old,parseEther('1000')]);
  }
  if(s.id==='handoff')ev('AuthorityTransferred',[old,control]);
  if(s.id==='upgrade'){ev('Upgraded',[p.addresses.v2]);oneEvent(rc,token,a.v2.iface,'V2Initialized',[p.marker]);}
  if(s.id==='grant'||s.id==='revoke')ev('MintRoleSet',[old,s.id==='grant']);
  if(s.id==='mint')ev('Transfer',[ZeroAddress,old,parseEther('1')]);
  if(s.id==='setFee')ev('FeeSet',[50n,p.feeRecipient]);
  if(s.id==='pause')ev('Paused',[old,1n]);
  if(s.id==='reopen')ev('Reopened',[1n]);
  if(s.id==='feeTransfer'||s.id==='resumeTransfer'){
    const first=s.id==='feeTransfer';
    assert.deepEqual(getEvents(rc,token,a.v1.iface,'Transfer'),[
      [old,p.recipient,parseEther(first?'99.5':'9.95')],[old,p.feeRecipient,parseEther(first?'.5':'.05')]]);
  }
}

export async function verifyProof(p,rpc,{scope='mainnet',quote:q}={}){
  checkedQuote(p,q,scope);
  assert.equal(Number(await rpc('eth_chainId',[])),chainId);
  const a=await artifacts(),{v2,proxy,controller}=p.addresses;
  const init=a.v2.iface.encodeFunctionData('initializeV2',[p.marker]),calls=expectedCalls(p,a,init);
  const expected=['funding',...steps];if(p.transactions.at(-1)?.id==='refund')expected.push('refund');
  assert.deepEqual(p.transactions.map(r=>r.id),expected);assert.equal(new Set(p.transactions.map(r=>r.hash)).size,expected.length);
  assert.deepEqual(Object.keys(p.authorizations).sort(),dualIds.slice().sort());
  assert.deepEqual(Object.keys(p.snapshots).sort(),steps.slice(2).sort());
  const blockCache=new Map();
  function getBlock(height){const key=toQuantity(height);if(!blockCache.has(key))blockCache.set(key,rpc('eth_getBlockByNumber',[key,false]));return blockCache.get(key);}
  const qBlock=await getBlock(q.quotedBlock);assert.equal(qBlock.hash,q.quotedBlockHash);
  let before=-1,total=0n,returned=0n,fundingFee=0n;
  for(const [i,r] of p.transactions.entries()){
    assert(Number.isSafeInteger(r.blockNumber)&&r.blockNumber>before,'Transactions must follow canonical successor confirmations');
    before=r.blockNumber;const tag=toQuantity(r.blockNumber);
    const [tx,rc,b,child]=await Promise.all([rpc('eth_getTransactionByHash',[r.hash]),rpc('eth_getTransactionReceipt',[r.hash]),getBlock(r.blockNumber),getBlock(r.blockNumber+1)]);
    assert(tx&&rc&&b&&child);assert.equal(child.parentHash,b.hash);
    assert.equal(tx.hash,r.hash);assert.equal(rc.transactionHash,r.hash);assert.equal(tx.blockHash,b.hash);assert.equal(rc.blockHash,b.hash);assert.equal(r.blockHash,b.hash);
    equalMoney(rc.transactionIndex,tx.transactionIndex);
    assert.equal(b.transactions[Number(rc.transactionIndex)],r.hash,'Transaction is absent at its recorded block index');
    assert.equal(Number(tx.blockNumber),r.blockNumber);assert.equal(Number(rc.blockNumber),r.blockNumber);
    const j=steps.indexOf(r.id),s=q.steps[j];const wanted=errors[r.id]?0:1;
    assert.equal(Number(rc.status),wanted);assert.equal(r.status,wanted);
    addr(tx.from,r.id==='funding'?p.owner:p.sponsor);addr(rc.from,tx.from);addr(r.from,tx.from);
    assert.equal(r.to===null?null:getAddress(r.to),tx.to===null?null:getAddress(tx.to));assert.equal(rc.to,tx.to);
    equalMoney(tx.type,2);equalMoney(tx.chainId,chainId);equalMoney(tx.maxPriorityFeePerGas,0);
    equalMoney(r.gasUsed,rc.gasUsed);equalMoney(r.effectiveGasPriceWei,rc.effectiveGasPrice);
    const fee=BigInt(rc.gasUsed)*BigInt(rc.effectiveGasPrice);equalMoney(r.feeWei,fee);total+=fee;
    assert(BigInt(rc.gasUsed)<=BigInt(tx.gas)&&BigInt(rc.effectiveGasPrice)<=BigInt(tx.maxFeePerGas));
    if(r.id==='funding'){
      assert.equal(r.label,'Fund the dedicated demo wallet');assert.equal(r.policy,'gas');
      addr(tx.to,p.sponsor);equalMoney(tx.value,p.fundingWei);assert.equal(tx.input,p.commitment);equalMoney(tx.maxFeePerGas,q.maxFeeWei);
      equalMoney(tx.gas,q.fundingGasLimit);fundingFee=fee;continue;
    }
    equalMoney(tx.nonce,i-1);
    if(r.id==='refund'){
      assert.equal(r.label,'Return unused ETH to the funding wallet');assert.equal(r.policy,'gas');
      addr(tx.to,p.owner);assert.equal(tx.input,'0x');assert(BigInt(tx.maxFeePerGas)<=BigInt(q.maxFeeWei));equalMoney(tx.gas,q.refundGasLimit);
      returned=BigInt(tx.value);assert(returned>0n);continue;
    }
    assert.equal(s.nonce,j);assert.equal(s.expectedStatus,wanted);assert.equal(s.rejection,errors[r.id]||null);
    assert.equal(r.label,s.label);assert.equal(r.policy,s.policy);equalMoney(tx.value,0);equalMoney(tx.gas,s.gasLimit);equalMoney(tx.maxFeePerGas,q.maxFeeWei);
    assert.equal(keccak256(tx.input),s.dataHash);
    if(j<4){
      const key=addresses[j];assert.equal(tx.to,null);assert.equal(s.to,null);addr(rc.contractAddress,p.addresses[key]);
      const actual=await rpc('eth_getCode',[p.addresses[key],tag]);
      const runtime=fullRuntime(a[key],{target:proxy,ownerECDSA:p.sponsor,pqPublicKey:p.pqPublicKey,verifier,responder:p.sponsor});
      eqhex(actual,runtime);assert.equal(keccak256(actual),p.codeHashes[key]);
      if(key==='controller')assert.equal(keccak256(await rpc('eth_getCode',[verifier,tag])),verifierHash);
    } else {addr(tx.to,dualIds.includes(r.id)?controller:proxy);addr(s.to,tx.to);}
    if(dualIds.includes(r.id)){
      validateAction(p,s,tx,rc,b,a,init,keccak256(a.v2.runtime));
      assert.equal(keccak256(await rpc('eth_getCode',[verifier,tag])),verifierHash);
    }else eqhex(tx.input,calls[r.id]);
    if(errors[r.id]){
      assert.equal(rc.logs.length,0);
      await assert.rejects(rpc('eth_call',[{from:p.sponsor,to:proxy,data:tx.input},toQuantity(r.blockNumber-1)]),
        e=>(e.revert??e.data??e.info?.error?.data)?.slice?.(0,10)===id(errors[r.id]).slice(0,10),'Wrong replay error for '+r.id);
    }else verifyEvents(p,s,rc,a);
    if(j>=2)await verifyState(p,r,rpc,a);
  }
  equalMoney(p.feeWei,total);equalMoney(parseEther(p.feeEth),total);equalMoney(returned,p.returnedWei);
  const residual=BigInt(await rpc('eth_getBalance',[p.sponsor,toQuantity(before)]));
  equalMoney(residual,p.residualWei);equalMoney(total-fundingFee+residual+returned,p.fundingWei);
  const reserve=BigInt(q.refundGasLimit)*BigInt(q.maxFeeWei);
  assert(residual<=reserve,'Unexpected unswept balance');
  const debit=BigInt(p.fundingWei)+fundingFee-returned;
  equalMoney(debit,p.netMainWalletDebitWei);assert(debit<=parseEther(q.maxDebitEth));
  const tail=await rpc('eth_getBlockByNumber',[toQuantity(before),false]);
  assert.equal(tail.hash,p.transactions.at(-1).blockHash,'Last block reorganized during verification');
  return {scope,chainId,receipts:expected.length,dualApprovals:dualIds.length,rejected:Object.keys(errors).length,totalGas:p.transactions.reduce((sum,t)=>sum+Number(t.gasUsed),0),
    feeWei:String(total),returnedWei:String(returned),residualWei:String(residual),netMainWalletDebitWei:String(debit),proxy,controller,implementation:v2};
}

const methods=new Set(['eth_chainId','eth_getBlockByNumber','eth_getTransactionByHash','eth_getTransactionReceipt','eth_getCode','eth_getBalance','eth_call']);
function publicRpc(endpoint) {
  let sequence=0;
  return async(method,params)=>{
    assert(methods.has(method),'Read-only verifier');
    const n=++sequence;
    const res=await fetch(endpoint,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(18000),body:JSON.stringify({jsonrpc:'2.0',id:n,method,params})});
    if(!res.ok)throw Error('Read-only RPC returned HTTP '+res.status);
    const j=await res.json();if(j.error){const e=Error('Read-only RPC '+method+' failed');e.revert=typeof j.error.data==='string'?j.error.data:j.error.data?.result??j.error.data?.data;throw e;}
    assert.equal(j.id,n);assert(Object.hasOwn(j,'result'));return j.result;
  };
}
async function cli(){
  const args=process.argv.slice(2);
  let rpc,proof,quote,scope;
  if(args[0]==='--fixture'){
    assert.equal(args.length,3);
    const endpoint=new URL(args[1]);assert(['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname)&&endpoint.protocol==='http:'&&!endpoint.username&&!endpoint.password);
    scope='fixture';rpc=publicRpc(endpoint);proof=await json(args[2]);quote=await json(path.join(path.dirname(args[2]),'mainnet-gas-review.json'));
  }else{
    assert.equal(args.length,0,'Usage: node controls/verify-public.mjs [--fixture http://127.0.0.1:PORT path/to/public-proof.json]');
    scope='mainnet';proof=await json(new URL('reports/mainnet-proof.json',import.meta.url));quote=await json(new URL('reports/mainnet-gas-review.json',import.meta.url));
    const anchors=publicRpc('https://rpc.mainnet.chain.robinhood.com');
    const token=proof.transactions.find(t=>t.id==='deployProxy');assert(token);
    const anchor=await anchors('eth_getBlockByNumber',[toQuantity(token.blockNumber),false]);assert.equal(anchor.hash,token.blockHash);
    for(const url of ['https://robinhood.drpc.org','https://robinhood.api.pocket.network','https://rpc.mainnet.chain.robinhood.com']){
      const candidate=publicRpc(url);
      try{assert.equal(Number(await candidate('eth_chainId',[])),4663);assert.equal(keccak256(await candidate('eth_getCode',[proof.addresses.proxy,toQuantity(token.blockNumber)])),proof.codeHashes.proxy);rpc=candidate;break;}catch{}
    }
    assert(rpc,'No Robinhood archive served the demo deployment block.');
    const tail=proof.transactions.at(-1);assert.equal((await anchors('eth_getBlockByNumber',[toQuantity(tail.blockNumber),false])).hash,tail.blockHash);
  }
  const result=await verifyProof(proof,rpc,{scope,quote});
  console.log(JSON.stringify({verified:true,...result},null,2));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)cli().catch(e=>{console.error(e.message);process.exitCode=1;});
