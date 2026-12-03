import assert from 'node:assert/strict';
import ganache from 'ganache';
import {AbiCoder, Interface, Transaction, getCreateAddress, keccak256, toBeHex, formatEther, parseEther} from 'ethers';
import {art,amount,credentials,chainId,owner,verifier,verifierCodeHash,secure,save,load,exists,publicReport,oldError,reverted,digest,Q,getRpc} from './common.mjs';
import {signMint} from '../scripts/signing.mjs';

const abi=AbiCoder.defaultAbiCoder(), pad=x=>toBeHex(x,32);
const publicSteps=['token','controller','baseline','handoff','rejected','dual'];
const peakGas=g=>(g*125n+99n)/100n;
const strings=x=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,typeof v==='bigint'?String(v):v]));
export function budget(p){return p.steps.reduce((n,s)=>n+BigInt(s.gasLimit),BigInt(p.refundGasLimit))*BigInt(p.maxFeeWei);}
export function commitment(p){return digest({scope:'GH0ST Cutover funding v1',chainId,owner,sponsor:p.sponsor,token:p.token,controller:p.controller,verifier,pk:p.pk,expiry:p.expiry,recipient:p.recipient,amountWei:String(amount),maxFeeWei:p.maxFeeWei,refundTo:owner,refundGasLimit:p.refundGasLimit,steps:p.steps.map(s=>[s.id,s.to,s.dataHash,s.gasLimit,s.expectedStatus])});}
async function contractOverrides(local,p,code){
  const out={};for(const key of ['token','controller']){
    const addr=p[key],c=await local('eth_getCode',[addr,'latest']);if(c==='0x')continue;
    const keys=key==='token'?[pad(0),pad(1),keccak256(abi.encode(['address','uint256'],[p.recipient,2]))]:[pad(0)];
    const stateDiff={};for(const k of keys){const raw=await local('eth_getStorageAt',[addr,k,'latest']);stateDiff[k]=pad(raw==='0x'?0n:BigInt(raw));}
    out[addr]={code:c,stateDiff};
  }
  out[p.sponsor]={balance:Q(parseEther('10')),nonce:Q(await local('eth_getTransactionCount',[p.sponsor,'latest']))};
  return out;
}
export async function prepare(rpc,refresh=false) {
  secure();if(exists('funding')||(!refresh&&exists('plan')))return load('plan');
  const {wallet,pk,sk}=credentials(),sponsor=wallet.address,token=getCreateAddress({from:sponsor,nonce:0}),controller=getCreateAddress({from:sponsor,nonce:1});
  const [block,price,n,pending,oldBalance,code,tc,cc,sc]=await Promise.all([rpc('eth_getBlockByNumber',['latest',false]),rpc('eth_gasPrice'),rpc('eth_getTransactionCount',[sponsor,'latest']),rpc('eth_getTransactionCount',[sponsor,'pending']),rpc('eth_getBalance',[sponsor,'latest']),rpc('eth_getCode',[verifier,'latest']),rpc('eth_getCode',[token,'latest']),rpc('eth_getCode',[controller,'latest']),rpc('eth_getCode',[sponsor,'latest'])]);
  assert.equal(keccak256(code),verifierCodeHash);assert(n==='0x0'&&pending===n&&oldBalance==='0x0'&&tc==='0x'&&cc==='0x'&&sc==='0x','Sponsor/predicted contracts already used. Reconcile recorded release.');
  const maxFee=BigInt(price)*2n;const expiry=Number(block.timestamp)+7*86400;
  const p={chainId,owner,sponsor,recipient:sponsor,token,controller,verifier,verifierCodeHash,pk,expiry,quotedBlock:Number(block.number),quotedBlockHash:block.hash,marketWei:String(BigInt(price)),maxFeeWei:String(maxFee),amountWei:String(amount),steps:[]};
  const t=art('CutoverDemoToken'),c=art('CutoverMintController'),ti=new Interface(t.abi),ci=new Interface(c.abi);
  const mint={recipient:p.recipient,amount:String(amount),nonce:'0',expiry:String(expiry)};
  const signed=await signMint({wallet,pqSecretKey:sk,chainId,controller,token,mint});sk.fill(0);
  p.mintDigest=signed.digest;
  const direct=ti.encodeFunctionData('mint',[mint.recipient,mint.amount]);
  const calls=[
    [null,'0x'+t.evm.bytecode.object],
    [null,'0x'+c.evm.bytecode.object+ci.encodeDeploy([token,sponsor,pk,verifier]).slice(2)],
    [token,direct],[token,ti.encodeFunctionData('transferMinter',[controller])],[token,direct],
    [controller,ci.encodeFunctionData('executeMint',[mint,signed.ecdsaSignature,signed.pqSignature])],
  ];
  const node=ganache.provider({chain:{chainId,hardfork:'shanghai',time:new Date(Number(block.timestamp)*1000)},logging:{quiet:true},wallet:{accounts:[{secretKey:wallet.privateKey,balance:Q(parseEther('10'))}]}});
  const local=(method,params)=>node.request({method,params});
  try{
    await local('evm_setAccountCode',[verifier,code]);
    for(let i=0;i<calls.length;i++){
      const [to,data]=calls[i],id=publicSteps[i],request={from:sponsor,...(to?{to}:{}),data,value:'0x0'};
      const overrides=await contractOverrides(local,p),tag=block.number;
      const result=id==='rejected'?await reverted(rpc('eth_call',[request,tag,overrides])):await rpc('eth_call',[request,tag,overrides]);
      let gas,gasBasis;
      if(id==='rejected'){
        try{const tr=await rpc('debug_traceCall',[request,tag,{tracer:'callTracer',stateOverrides:overrides}]);assert.equal(tr.output?.slice(0,10),oldError);gas=BigInt(tr.gasUsed);gasBasis='Robinhood debug_traceCall';}catch{gasBasis='Local exact reverting execution; Robinhood eth_call confirmed NotMinter()';}
      }else{gas=BigInt(await rpc('eth_estimateGas',[request,tag,overrides]));gasBasis='Robinhood eth_estimateGas with temporary rehearsal state';}
      const h=await local('eth_sendTransaction',[{...request,gas:Q(6500000)}]);const receipt=await local('eth_getTransactionReceipt',[h]);
      assert.equal(Number(receipt.status),id==='rejected'?0:1);
      if(!to){const deployed=await local('eth_getCode',[p[id],'latest']);assert.equal(result,deployed,'Returned runtime mismatch for '+id);p[id+'CodeHash']=keccak256(deployed);}
      gas=gas??BigInt(receipt.gasUsed);const limit=id==='rejected'?((gas+28000n)>65000n?(gas+28000n):65000n):peakGas(gas);
      p.steps.push({id,to,data,dataHash:keccak256(data),nonce:i,expectedStatus:id==='rejected'?0:1,gasEstimate:String(gas),gasBasis,gasLimit:String(limit)});
    }
  }finally{await node.disconnect();}
  const exampleRefund={from:sponsor,to:owner,value:'0x1'};
  const sample=BigInt(await rpc('eth_estimateGas',[exampleRefund,block.number,{[sponsor]:{balance:Q(parseEther('1'))}}]));
  p.refundGasLimit=String(peakGas(sample));p.refundGasEstimate=String(sample);p.fundingWei=String(budget(p));p.commitment=commitment(p);
  const nonce=await rpc('eth_getTransactionCount',[owner,'pending']);
  const funded={from:owner,to:sponsor,value:Q(BigInt(p.fundingWei)),data:p.commitment};
  const estimate=BigInt(await rpc('eth_estimateGas',[funded])); const fundingLimit=peakGas(estimate);
  p.fundingGasEstimate=String(estimate);p.fundingGasLimit=String(fundingLimit);p.ownerNonce=Number(nonce);
  const tx=Transaction.from({type:2,chainId,nonce:p.ownerNonce,to:sponsor,data:p.commitment,value:BigInt(p.fundingWei),gasLimit:fundingLimit,maxPriorityFeePerGas:0,maxFeePerGas:maxFee,accessList:[]});
  p.unsigned=tx.unsignedSerialized;p.maxDebitEth=formatEther(BigInt(p.fundingWei)+fundingLimit*maxFee);
  p.estimatedFeesEth=formatEther([estimate,sample,...p.steps.map(s=>BigInt(s.gasEstimate))].reduce((a,b)=>a+b)*BigInt(price));
  await preflight(rpc,p);
  save('plan',p,true);
  publicReport('mainnet-gas-review',{...describe(p),quotedBlockHash:p.quotedBlockHash,estimatedFeesEth:p.estimatedFeesEth});
  return p;
}
export function describe(p){return {chainId,owner,sponsor:p.sponsor,token:p.token,controller:p.controller,verifier,pk:p.pk,recipient:p.recipient,amountWei:p.amountWei,quotedBlock:p.quotedBlock,marketWei:p.marketWei,maxFeeWei:p.maxFeeWei,commitment:p.commitment,fundingEth:formatEther(p.fundingWei),fundingGasEstimate:p.fundingGasEstimate,fundingGasLimit:p.fundingGasLimit,refundGasEstimate:p.refundGasEstimate,refundGasLimit:p.refundGasLimit,maxDebitEth:p.maxDebitEth,estimatedFeesEth:p.estimatedFeesEth,steps:p.steps.map(({data,...s})=>s)};}
export async function preflight(rpc,p){
  assert(p.owner===owner&&p.chainId===chainId&&p.verifier===verifier&&p.sponsor===credentials().wallet.address&&p.commitment===commitment(p)&&p.fundingWei===String(budget(p)));
  const tx=Transaction.from(p.unsigned);assert(tx.chainId===4663n&&tx.to===p.sponsor&&tx.data===p.commitment&&tx.value===BigInt(p.fundingWei)&&tx.maxFeePerGas===BigInt(p.maxFeeWei)&&tx.gasLimit===BigInt(p.fundingGasLimit));
  const [net,latest,pending,spent,spentPending,balance,block,vc,sponsorCode,tc,cc]=await Promise.all([rpc('eth_chainId'),rpc('eth_getTransactionCount',[owner,'latest']),rpc('eth_getTransactionCount',[owner,'pending']),rpc('eth_getTransactionCount',[p.sponsor,'latest']),rpc('eth_getTransactionCount',[p.sponsor,'pending']),rpc('eth_getBalance',[owner,'pending']),rpc('eth_getBlockByNumber',['latest',false]),rpc('eth_getCode',[verifier,'latest']),rpc('eth_getCode',[p.sponsor,'latest']),rpc('eth_getCode',[p.token,'latest']),rpc('eth_getCode',[p.controller,'latest'])]);
  assert(Number(net)===chainId&&Number(latest)===p.ownerNonce&&pending===latest,'Main wallet nonce changed, refresh the review.');
  assert(spent==='0x0'&&spentPending===spent&&sponsorCode==='0x'&&tc==='0x'&&cc==='0x','Sponsor state changed.');
  assert(BigInt(balance)>=tx.value+tx.maxFeePerGas*tx.gasLimit&&BigInt(block.baseFeePerGas)<=tx.maxFeePerGas,'Balance or current base fee outside review.');
  assert(Number(block.timestamp)+600<p.expiry && keccak256(vc)===verifierCodeHash,'Release has expired or verifier changed.');
  assert(BigInt(await rpc('eth_estimateGas',[{from:owner,to:p.sponsor,value:Q(tx.value),data:p.commitment}]))<=tx.gasLimit,'Funding gas cap insufficient.');
}
