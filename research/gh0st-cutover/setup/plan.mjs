// Public Robinhood setup planner. Only the explicit signStep entry point requests a wallet write.
import {
  AbiCoder, Interface, ZeroAddress, concat, getAddress, getCreateAddress,
  isHexString, keccak256, toQuantity, toUtf8Bytes
} from 'ethers';
import {classifyRuntime} from '../site/authority-code.js';
import {matchControls,pins} from '../site/controls-authority.js';
import {controllerFields} from './controller-binding.mjs';
import {reviewedOwnerMint} from './owner-mint.mjs';
import templates from './templates.json' with {type:'json'};

export const CHAIN_ID=4663;
export const VERIFIER='0x891B273174f1F29653841Ff209111227cc3b7d72';
const verifierHash='0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
const coder=AbiCoder.defaultAbiCoder();
const iface=new Interface([
  'function owner() view returns(address)','function minter() view returns(address)',
  'function authority() view returns(address)','function responder() view returns(address)',
  'function implementation() view returns(address)','function handedOff() view returns(bool)',
  'function feeBps() view returns(uint16)','function paused() view returns(bool)',
  'function MINTER_ROLE() view returns(bytes32)','function transferMinter(address)',
  'function transferOwnership(address)','function handoff(address)',
  'event MinterTransferred(address indexed previousMinter,address indexed newMinter)',
  'event AuthorityTransferred(address indexed previous,address indexed next)',
  'event OwnershipTransferred(address indexed previousOwner,address indexed newOwner)'
]);
const profiles={
  mint:{template:'mint',getter:'minter',handoff:'transferMinter',event:'MinterTransferred'},
  'owner-mint':{template:'mint',getter:'owner',handoff:'transferOwnership',event:'OwnershipTransferred'},
  controls:{template:'controls',getter:'authority',handoff:'handoff',event:'AuthorityTransferred'}
};
const labels={upgrade:'Contract upgrades',mint:'Mint permission',fee:'Transfer fees',emergency:'Emergency pause and reopen'};
const requireValue=(ok,reason)=>{if(!ok)throw Error(reason);};
function nonzero(address){const value=getAddress(address);requireValue(value!==ZeroAddress,'Enter a nonzero address.');return value;}
function same(a,b){return typeof a==='string' && typeof b==='string' && a.toLowerCase()===b.toLowerCase();}
function quantity(number){const n=Number(BigInt(number));requireValue(Number.isSafeInteger(n)&&n>=0,'Invalid on-chain number.');return n;}
function requireHash(hex,label){requireValue(isHexString(hex,32),'Invalid '+label+'.');return hex.toLowerCase();}
const asCode=(rpc,to,tag)=>rpc('eth_getCode',[to,tag]);
async function read(rpc,to,name,tag){
  const bytes=await rpc('eth_call',[{to,data:iface.encodeFunctionData(name)},tag]);
  requireValue(isHexString(bytes,32),'Invalid '+name+'() response.');
  return iface.decodeFunctionResult(name,bytes)[0];
}
async function chain(rpc){requireValue(BigInt(await rpc('eth_chainId',[]))===4663n,'Switch to Robinhood mainnet (4663).');}
async function blockAt(rpc,tag='latest'){
  const b=await rpc('eth_getBlockByNumber',[tag,false]);
  requireValue(b?.number && isHexString(b.hash,32),'The Robinhood block is unavailable.');
  return {blockNumber:quantity(b.number),blockHash:b.hash.toLowerCase()};
}
async function anchored(rpc,b){
  const now=await blockAt(rpc,toQuantity(b.blockNumber));
  requireValue(now.blockHash===b.blockHash,'Robinhood changed the reviewed block. Check the token again.');
}
function bound(fields,token){return fields && same(fields.target||fields.token,token) && same(fields.verifier,VERIFIER);}
function activeController(runtime,plan){
  const f=controllerFields(runtime,templates[profiles[plan.profile].template]);
  return bound(f,plan.token) && same(f.ownerECDSA,plan.owner) && same(f.pqPublicKey,plan.pqPublicKey);
}
const control=(id,status,detail)=>({id,label:labels[id],status,detail});
function knownControls(profile,status){
  if(profile==='controls')return [
    control('upgrade',status,'Approve the implementation address, its code hash and initialization.'),
    control('mint',status,'Both keys can grant or remove a mint role. Anyone holding that role can mint.'),
    control('fee',status,'Approve the fee rate and recipient, up to 1%.'),
    control('emergency',status,'The responder can pause immediately. Reopening needs both keys.')];
  return [control('upgrade','Unavailable','This implementation has no upgrade function.'),
    control('mint',status,'Every mint through the new controller requires both signatures.'),
    control('fee','Unavailable','The deployed code has no configurable transfer fee.'),
    control('emergency','Unavailable','The deployed code has no emergency pause or reopening function.')];
}
async function inspectAt(rpc,token,b){
  const tag=toQuantity(b.blockNumber),code=await asCode(rpc,token,tag);
  requireValue(isHexString(code)&&code!=='0x','No token contract was found at this address on Robinhood.');
  const result={token,...b,profile:'unrecognized',ready:false,authority:null,codeHash:keccak256(code),
    implementation:null,implementationHash:null,responder:null,controls:[],reason:''};
  const [profile,proxy]=await Promise.all([classifyRuntime(code),matchControls(code,pins.proxy)]);
  if(proxy){
    const [implementation,authority,responder,handedOff]=await Promise.all(
      ['implementation','authority','responder','handedOff'].map(name=>read(rpc,token,name,tag)));
    const logic=await asCode(rpc,implementation,tag);
    Object.assign(result,{implementation,implementationHash:keccak256(logic),authority,responder});
    const [v1,v2]=await Promise.all([matchControls(logic,pins.v1),matchControls(logic,pins.v2)]);
    if((v1||v2)&&same(proxy.responder,responder)){result.profile='controls';result.handedOff=handedOff;}
    else{
      result.controls=Object.keys(labels).map(id=>control(id,'Review needed','The proxy is recognized. Its implementation or responder differs from the reviewed release.'));
      result.reason='Review the replacement implementation before granting any authority.';return result;
    }
  }else if(profile.kind==='cutover-token')result.profile='mint';
  else if(reviewedOwnerMint(code))result.profile='owner-mint';
  else if(profile.kind==='fixed-supply-token'){
    result.profile='fixed-supply';result.reason='This fixed-supply launcher token exposes none of these administrative powers.';
    result.controls=Object.keys(labels).map(id=>control(id,'Unavailable','The reviewed token code has no transferable permission for this control.'));
    return result;
  }
  if(Object.hasOwn(profiles,result.profile)){
    result.authority=getAddress(result.authority||await read(rpc,token,profiles[result.profile].getter,tag));
    if(result.authority===ZeroAddress){
      result.reason='The owner permanently renounced this authority. The token has no account that can hand it to Cutover.';
      result.controls=knownControls(result.profile,'Unavailable').map(row=>row.id==='mint'?{...row,detail:'Mint authority was renounced.'}:row);
      return result;
    }
    const authorityCode=await asCode(rpc,result.authority,tag);
    requireValue(isHexString(authorityCode),'Could not read the current authority.');
    const fields=controllerFields(authorityCode,templates[profiles[result.profile].template]);
    const installed=bound(fields,token) && (result.profile!=='controls'||result.handedOff===true)
      && keccak256(await asCode(rpc,VERIFIER,tag))===verifierHash;
    result.ready=authorityCode==='0x' && result.handedOff!==true;
    const status=installed?'Already protected':result.ready?'Fits':'Review needed';
    result.controls=knownControls(result.profile,status);
    result.reason=installed?'The token already uses a verified two-key Cutover controller.'
      :result.ready?'The current authority can hand this permission to a project-owned controller.'
      :'The existing authority is a contract or the one-time handoff is closed. Review its governance process.';
    return result;
  }
  // Getter and proxy-slot signals guide human integration without giving arbitrary contracts a signing path.
  const possible=name=>read(rpc,token,name,tag).catch(()=>null);
  const implementationSlot='0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
  const beaconSlot='0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';
  const maybeSlot=slot=>rpc('eth_getStorageAt',[token,slot,tag]).then(raw=>isHexString(raw,32)&&/^0x0{24}/i.test(raw)&&BigInt(raw)!==0n?getAddress('0x'+raw.slice(-40)):null).catch(()=>null);
  const [owner,minter,role,fee,paused,implementation,beacon]=await Promise.all([
    ...['owner','minter','MINTER_ROLE','feeBps','paused'].map(possible),maybeSlot(implementationSlot),maybeSlot(beaconSlot)]);
  result.controls=[
    control('upgrade','Review needed',implementation||beacon?'A standard proxy slot reports '+(implementation||beacon)+'. Its upgrade authorization needs review.':'No reviewed upgrade authority was identified.'),
    control('mint','Review needed',minter?'The token reports minter '+minter+'. The mint and regrant rules need source review.':role?'The token advertises a mint-role identifier. Its administrator and other minters need source review.':'The mint mechanism and role administrator need source review.'),
    control('fee','Review needed',fee!==null?'The fee getter reports '+fee+' basis points. Verify who can change it.':'No reviewed fee policy was identified.'),
    control('emergency','Review needed',paused!==null?'The token reports it is '+(paused?'paused':'open')+'. Review who can pause and reopen it.':'No reviewed pause and reopen policy was identified.')];
  result.reason=(owner?'Token reports owner '+owner+'. ':'')+'A developer must review its code and integration before signing any handoff.';
  return result;
}
export async function inspectToken(rpc,input){
  await chain(rpc);
  const token=nonzero(input.trim()),b=await blockAt(rpc);
  const result=await inspectAt(rpc,token,b);
  await anchored(rpc,b);return result;
}

const gasQuantity=x=>BigInt(x).toString();
async function availableNonce(rpc,from){
  const [latest,pending]=await Promise.all(['latest','pending'].map(t=>rpc('eth_getTransactionCount',[from,t])));
  requireValue(BigInt(latest)===BigInt(pending),'The deployment wallet has a pending transaction. Wait for its receipt and review again.');
  return quantity(latest);
}
function buildPlan(inputs){
  const {profile}=inputs;
  requireValue(Object.hasOwn(profiles,profile),'This token needs a reviewed integration.');
  const token=nonzero(inputs.token),account=nonzero(inputs.account),owner=nonzero(inputs.owner),
    pqPublicKey=requireHash(inputs.pqPublicKey,'post-quantum public key');
  requireValue(BigInt(pqPublicKey)!==0n,'The post-quantum public key is empty.');
  const deployNonce=inputs.deployNonce,blockNumber=inputs.blockNumber;
  requireValue(Number.isSafeInteger(deployNonce)&&deployNonce>=0&&deployNonce<Number.MAX_SAFE_INTEGER&&
    Number.isSafeInteger(blockNumber)&&blockNumber>=0,'Invalid review nonce or block.');
  const handoffNonce=inputs.handoffNonce??deployNonce+1;
  requireValue(Number.isSafeInteger(handoffNonce)&&handoffNonce>deployNonce,'Invalid handoff nonce.');
  const controller=getCreateAddress({from:account,nonce:deployNonce});
  requireValue(![token,account,owner,VERIFIER].some(a=>same(a,controller)),'Unexpected controller address collision.');
  const cfg=profiles[profile];
  const constructor=coder.encode(['address','address','bytes32','address'],[token,owner,pqPublicKey,VERIFIER]);
  const deploy=concat([templates[cfg.template].creation,constructor]);
  const handoff=iface.encodeFunctionData(cfg.handoff,[controller]);
  const plan={version:1,chainId:CHAIN_ID,profile,token,account,owner,pqPublicKey,verifier:VERIFIER,controller,
    deployNonce,...(handoffNonce!==deployNonce+1?{handoffNonce}:{}),blockNumber,blockHash:requireHash(inputs.blockHash,'original block'),
    codeHash:requireHash(inputs.codeHash,'token code hash'),
    implementation:profile==='controls'?nonzero(inputs.implementation):null,
    implementationHash:profile==='controls'?requireHash(inputs.implementationHash,'implementation hash'):null,
    responder:profile==='controls'?nonzero(inputs.responder):null,
    steps:[{id:'deploy',to:null,data:deploy,value:'0x0',nonce:deployNonce,description:'Deploy the project controller with its two public keys.'},
      {id:'handoff',to:token,data:handoff,value:'0x0',nonce:handoffNonce,
        description:profile==='controls'?'Hand upgrades, mint-role changes, fees and reopening to the controller.':
          'Permanently hand mint authority to the controller. Every subsequent mint needs both signatures.'}]};
  return {...plan,digest:keccak256(toUtf8Bytes(JSON.stringify(plan)))};
}
export function checkPlan(input){
  const canonical=buildPlan(input);
  requireValue(Object.keys(canonical).length===Object.keys(input).length,'Saved setup review has extra fields.');
  for(const key of Object.keys(canonical)) {
    requireValue(JSON.stringify(canonical[key])===JSON.stringify(input[key]),'Saved setup review changed at '+key+'. Recreate the review.');
  }
  return canonical;
}
async function verifierAndWallet(rpc,b,owner){
  const tag=toQuantity(b.blockNumber);
  const [vc,wallet]=await Promise.all([asCode(rpc,VERIFIER,tag),asCode(rpc,owner,tag)]);
  requireValue(keccak256(vc)===verifierHash,'The Robinhood post-quantum verifier differs from the reviewed code.');
  requireValue(wallet==='0x','The ECDSA key must be an individual wallet signer. Contract and delegated accounts require a separate integration.');
}
export async function createPlan(rpc,{token,account,owner,pqPublicKey}){
  const report=await inspectToken(rpc,token);
  requireValue(report.ready,report.reason);
  const sender=nonzero(account);
  requireValue(same(sender,report.authority),'The connected wallet must be the token’s current authority.');
  const [nonce]=await Promise.all([availableNonce(rpc,sender),verifierAndWallet(rpc,report,nonzero(owner))]);
  const plan=buildPlan({...report,account:sender,owner,pqPublicKey,deployNonce:nonce});
  requireValue(await asCode(rpc,plan.controller,'pending')==='0x','A contract exists at the predicted controller address.');
  await anchored(rpc,report);
  return plan;
}
function baseTx(p,i){
  requireValue(i===0||i===1,'Choose deployment or handoff.');
  const s=p.steps[i];
  return {from:p.account,...(s.to?{to:s.to}:{}),data:s.data,value:'0x0',nonce:toQuantity(s.nonce),chainId:toQuantity(CHAIN_ID)};
}
async function assertPreconditions(rpc,p,i){
  const b=await blockAt(rpc);
  const state=await inspectAt(rpc,p.token,b);
  requireValue(state.ready && state.profile===p.profile && same(state.authority,p.account),'The token authority or handoff eligibility changed. Check the token again.');
  requireValue(state.codeHash===p.codeHash && state.implementationHash===p.implementationHash &&
    state.implementation===p.implementation && state.responder===p.responder,'The token implementation or emergency responder changed. Review a new plan.');
  const [nonce,code]=await Promise.all([availableNonce(rpc,p.account),asCode(rpc,p.controller,toQuantity(b.blockNumber)),
    verifierAndWallet(rpc,b,p.owner)]);
  requireValue(nonce===p.steps[i].nonce,'The account nonce has changed. Reconcile existing transactions before signing.');
  if(i===0)requireValue(code==='0x','Deployment already exists. Check the original transaction receipt.');
  else requireValue(activeController(code,p),'The deployed controller does not match both reviewed keys and the target.');
  return b;
}
export async function reviewStep(rpc,input,index){
  const p=checkPlan(input),tx=baseTx(p,index);
  await chain(rpc);
  await anchored(rpc,p);
  const b=await assertPreconditions(rpc,p,index);
  const tag=toQuantity(b.blockNumber);
  // Chain ID and nonce are wallet envelope fields; simulation explicitly pins sender, value and calldata.
  const {chainId,nonce,...call}=tx;
  const [execution,estimated,market]=await Promise.all([
    rpc('eth_call',[call,tag]),rpc('eth_estimateGas',[call]),rpc('eth_gasPrice',[])]);
  if(index===0)requireValue(activeController(execution,p),'The simulated constructor returned unexpected code or signer bindings.');
  else requireValue(execution==='0x','The simulated handoff returned unexpected data.');
  const gas=BigInt(estimated),price=BigInt(market);
  requireValue(gas>0n&&price>0n,'Robinhood did not return a usable gas quote.');
  const limit=(gas*120n+99n)/100n,cap=(price*125n+99n)/100n;
  await anchored(rpc,b);
  return {tx,gas:gas.toString(),gasPrice:price.toString(),estimatedFeeWei:(gas*price).toString(),
    gasLimit:limit.toString(),gasPriceCap:cap.toString(),maxFeeWei:(limit*cap).toString(),
    state:index===0?'Ready to deploy':'Ready to hand off',stepIndex:index,planDigest:p.digest,...b};
}
export async function signStep(walletRpc,readRpc,input,index,expectedReview){
  const p=checkPlan(input),tx=baseTx(p,index);
  requireValue(expectedReview?.planDigest===p.digest && expectedReview.stepIndex===index &&
    JSON.stringify(expectedReview.tx)===JSON.stringify(tx),'Review this exact transaction before signing.');
  await chain(walletRpc);
  const accounts=await walletRpc('eth_accounts',[]);
  requireValue(same(accounts?.[0],p.account),'The active wallet account differs from the reviewed project authority.');
  const [fresh]=await Promise.all([reviewStep(readRpc,p,index),anchored(walletRpc,expectedReview)]);
  const limit=(BigInt(expectedReview.gas)*120n+99n)/100n,cap=(BigInt(expectedReview.gasPrice)*125n+99n)/100n;
  requireValue(limit===BigInt(expectedReview.gasLimit)&&cap===BigInt(expectedReview.gasPriceCap)&&
    limit*cap===BigInt(expectedReview.maxFeeWei),'The displayed maximum fee changed. Review the wallet fee again.');
  requireValue(BigInt(fresh.gas)<=limit && BigInt(fresh.gasPrice)<=cap,'The gas quote exceeded the reviewed maximum. Refresh the review.');
  const confirmed=await walletRpc('eth_accounts',[]);
  requireValue(same(confirmed?.[0],p.account),'The wallet account changed before signing.');
  return requireHash(await walletRpc('eth_sendTransaction',[{...tx,gas:toQuantity(limit),gasPrice:toQuantity(cap)}]),'transaction hash');
}
function matchingTransaction(tx,p,index){
  const step=p.steps[index];
  return tx && same(tx.from,p.account) && (step.to?same(tx.to,step.to):tx.to==null) &&
    same(tx.input??tx.data,step.data) && BigInt(tx.value)===0n && quantity(tx.nonce)===step.nonce &&
    (tx.chainId==null||quantity(tx.chainId)===CHAIN_ID);
}
export async function verifyReceipt(rpc,input,index,transactionHash){
  const p=checkPlan(input);baseTx(p,index);
  const hash=requireHash(transactionHash,'transaction hash');
  await chain(rpc);
  const [r,tx]=await Promise.all([rpc('eth_getTransactionReceipt',[hash]),rpc('eth_getTransactionByHash',[hash])]);
  if(tx)requireValue(same(tx.hash,hash) && matchingTransaction(tx,p,index),'This transaction differs from the reviewed sender, destination, value, nonce or calldata.');
  if(!r)return {status:'pending',hash};
  requireValue(tx && same(r.transactionHash,hash) && same(r.blockHash,tx.blockHash),'Incomplete receipt or transaction inclusion evidence.');
  const b=await blockAt(rpc,r.blockNumber),tag=toQuantity(b.blockNumber);
  requireValue(same(r.blockHash,b.blockHash)&&b.blockNumber>=p.blockNumber,'Receipt block is no longer canonical.');
  requireValue(same(r.from,p.account) && (p.steps[index].to?same(r.to,p.steps[index].to):r.to==null) &&
    quantity(tx.blockNumber)===b.blockNumber && quantity(tx.transactionIndex)===quantity(r.transactionIndex),
    'The receipt and transaction disagree on their wallet, destination or block position.');
  if(quantity(r.status)===0){
    await anchored(rpc,b);
    const error=new Error('The reviewed transaction reverted. Its nonce was consumed and its changes were rolled back.');
    Object.assign(error,{code:'CUTOVER_MINED_REVERT',hash,...b});throw error;
  }
  requireValue(quantity(r.status)===1,'Robinhood did not return a recognized receipt status.');
  requireValue(activeController(await asCode(rpc,p.controller,tag),p),'The controller at the receipt block differs from the reviewed code or keys.');
  if(index===0)requireValue(same(r.contractAddress,p.controller),'Unexpected controller deployment address.');
  else{
    const event=iface.getEvent(profiles[p.profile].event);
    const log=r.logs?.filter(l=>same(l.address,p.token)&&same(l.topics?.[0],event.topicHash));
    requireValue(log?.length===1,'The token did not emit its expected single authority handoff.');
    const parsed=iface.decodeEventLog(event,log[0].data,log[0].topics);
    requireValue(same(parsed[0],p.account)&&same(parsed[1],p.controller),'The handoff event points to a different authority.');
    requireValue(same(await read(rpc,p.token,profiles[p.profile].getter,tag),p.controller),'The token did not record the new controller at the receipt block.');
    if(p.profile==='controls')requireValue(await read(rpc,p.token,'handedOff',tag)===true,'The proxy did not seal its one-time handoff.');
  }
  await anchored(rpc,b);
  return {status:'confirmed',hash,...b,gasUsed:gasQuantity(r.gasUsed)};
}
// A spent handoff nonce never requires deploying another controller. Verify the exact deployment
// and retained authority, then issue a new review for the next available handoff nonce.
export async function resumeHandoff(rpc,input,deploymentHash){
  const old=checkPlan(input);
  const receipt=await verifyReceipt(rpc,old,0,deploymentHash);
  requireValue(receipt.status==='confirmed','The original deployment receipt must be confirmed before resuming.');
  const nonce=await availableNonce(rpc,old.account);
  requireValue(nonce>old.steps[1].nonce,'The original handoff nonce is still available. Reconcile its wallet request first.');
  const renewed=buildPlan({...old,handoffNonce:nonce});
  await reviewStep(rpc,renewed,1);
  return renewed;
}
// A lost wallet response does not establish whether a transaction was signed. Locate its original
// inclusion using the authority account’s nonce, without broadcasting a replacement transaction.
export async function recoverStep(rpc,input,index){
  const p=checkPlan(input);baseTx(p,index);
  await chain(rpc);
  const nonce=p.steps[index].nonce;
  const [latest,used]=await Promise.all([blockAt(rpc),rpc('eth_getTransactionCount',[p.account,'latest'])]);
  if(quantity(used)<=nonce)return {status:'unknown',reason:'No confirmed transaction occupies this nonce. Check wallet activity for a pending request or a transaction hash.'};
  let low=p.blockNumber,high=latest.blockNumber;
  while(low<high){
    const middle=Math.floor((low+high)/2);
    if(quantity(await rpc('eth_getTransactionCount',[p.account,toQuantity(middle)]))>nonce)high=middle;
    else low=middle+1;
  }
  const b=await rpc('eth_getBlockByNumber',[toQuantity(low),true]);
  requireValue(Array.isArray(b?.transactions),'Robinhood transaction history is unavailable.');
  const tx=b.transactions.find(t=>typeof t==='object'&&same(t.from,p.account)&&quantity(t.nonce)===nonce);
  if(!tx||!matchingTransaction(tx,p,index))return {status:'unknown',reason:'A different transaction used this nonce, or its history is unavailable. Reconcile the wallet before creating a new plan.'};
  const receipt=await verifyReceipt(rpc,p,index,tx.hash);
  if(receipt.status==='confirmed')return {...receipt,status:'found'};
  return {status:'unknown',reason:'The transaction is not confirmed on the canonical chain.'};
}
