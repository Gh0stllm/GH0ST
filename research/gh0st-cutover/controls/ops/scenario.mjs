import assert from 'node:assert/strict';
import {Interface,TypedDataEncoder,getBytes,getCreateAddress,hexlify,id,keccak256,parseEther} from 'ethers';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {chainId,verifier} from '../../release/common.mjs';

import {types,domain as signingDomain} from '../typed.mjs';
export const marker=id('GH0ST Cutover Controls V2 release 1');
const names={v1:'ControlsTokenV1',v2:'ControlsTokenV2',proxy:'ControlsProxy',controller:'ControlsController'};
let loaded;
export async function artifacts(){
  if(loaded)return loaded;
  const {compile}=await import('../compile.mjs');
  const build=await compile();
  loaded={};
  for(const [key,name] of Object.entries(names)){
    const artifact=Object.values(build.contracts).map(source=>source[name]).find(Boolean);
    assert(artifact?.abi&&artifact.evm?.bytecode?.object,'Missing '+name);
    loaded[key]={...artifact,iface:new Interface(artifact.abi)};
  }
  return loaded;
}
export async function scenario(keys,expiry){
  const {wallet,pqPublic,pqSecret,receiver,feeReceiver}=keys;
  const a=await artifacts(),addresses=Object.fromEntries(Object.keys(names).map((key,i)=>[key,getCreateAddress({from:wallet.address,nonce:i})]));
  const steps=[];
  function step(id,label,policy,to,data,rejection=null){
    steps.push({id,label,policy,to,data,dataHash:keccak256(data),nonce:steps.length,expectedStatus:rejection?0:1,rejection});
  }
  function deploy(key,label,args){
    const obj=a[key];step('deploy'+({proxy:'Proxy',controller:'Controller',v1:'V1',v2:'V2'}[key]),label,'setup',null,'0x'+obj.evm.bytecode.object+obj.iface.encodeDeploy(args).slice(2));
  }
  const t=(key,name,args=[])=>a[key].iface.encodeFunctionData(name,args);
  deploy('v1','Deploy the version 1 logic',[]);
  deploy('v2','Deploy the version 2 logic',[]);
  deploy('proxy','Deploy a new token with 1,000 CUTCTRL',[addresses.v1,wallet.address,wallet.address]);
  deploy('controller','Deploy the four-control signature checker',[addresses.proxy,wallet.address,pqPublic,verifier]);
  const domain=signingDomain(chainId,addresses.controller);
  async function approval(primary,fields,nonce){
    const value={target:addresses.proxy,...fields,nonce,expiry},defs={[primary]:types[primary]};
    const digest=TypedDataEncoder.hash(domain,defs,value);
    const ecdsa=await wallet.signTypedData(domain,defs,value);
    const pq=hexlify(slh.sign(getBytes(digest),pqSecret));
    return [nonce,expiry,ecdsa,pq];
  }
  const target=addresses.proxy,ctrl=addresses.controller,old=wallet.address;
  const na='NotAuthority()',init=t('v2','initializeV2',[marker]),codeHash=keccak256('0x'+a.v2.evm.deployedBytecode.object);
  step('handoff','Hand off administration of CUTCTRL','setup',target,t('proxy','handoff',[ctrl]));
  step('rejectUpgrade','Former administrator tries the upgrade','upgrade',target,t('proxy','upgradeToAndCall',[addresses.v2,init]),na);
  step('upgrade','Approve version 2 and its initial settings with both keys','upgrade',ctrl,t('controller','executeUpgrade',[addresses.v2,codeHash,init,...await approval('Upgrade',{implementation:addresses.v2,codeHash,initHash:keccak256(init)},0)]));
  step('rejectGrant','Former administrator tries to grant mint permission','role',target,t('proxy','setMintRole',[old,true]),na);
  step('grant','Grant the demo wallet mint permission with both keys','role',ctrl,t('controller','executeMintRole',[old,true,...await approval('MintRole',{role:id('MINTER_ROLE'),account:old,enabled:true},1)]));
  step('mint','Mint one CUTCTRL using the granted role','role',target,t('v1','mint',[old,parseEther('1')]));
  step('revoke','Revoke the mint role with both keys','role',ctrl,t('controller','executeMintRole',[old,false,...await approval('MintRole',{role:id('MINTER_ROLE'),account:old,enabled:false},2)]));
  step('rejectMint','Revoked minter repeats the same mint','role',target,t('v1','mint',[old,parseEther('1')]),'NotMinter()');
  step('rejectFee','Former administrator tries to set the transfer fee','fee',target,t('proxy','setFee',[50,feeReceiver]),na);
  step('setFee','Set the fee to 0.50% with both keys','fee',ctrl,t('controller','executeFee',[50,feeReceiver,...await approval('Fee',{feeBps:50,recipient:feeReceiver},3)]));
  step('feeTransfer','Transfer 100 CUTCTRL with the approved fee','fee',target,t('v1','transfer',[receiver,parseEther('100')]));
  step('pause','Designated responder pauses transfers','emergency',target,t('proxy','pause'));
  const sample=t('v1','transfer',[receiver,parseEther('10')]);
  step('rejectPausedTransfer','Try to transfer 10 CUTCTRL while paused','emergency',target,sample,'TransfersPaused()');
  step('rejectReopen','Responder tries to reopen without dual approval','emergency',target,t('proxy','reopen'),na);
  step('reopen','Reopen this pause with both keys','emergency',ctrl,t('controller','executeReopen',[1,...await approval('Reopen',{pauseEpoch:1},4)]));
  step('resumeTransfer','Repeat the 10 CUTCTRL transfer after reopening','emergency',target,sample);
  return {addresses,steps,marker,expiry,verifier,sponsor:old,recipient:receiver,feeRecipient:feeReceiver,pqPublicKey:pqPublic};
}
export async function snapshot(rpc,p,step,tag){
  const a=await artifacts(),target=p.addresses.proxy,ctrl=p.addresses.controller;
  const beforeController=step.id==='deployProxy';
  if(['deployV1','deployV2'].includes(step.id))return null;
  const v=(key,at,fn,args=[])=>rpc('eth_call',[{to:at,data:a[key].iface.encodeFunctionData(fn,args)},tag])
    .then(res=>a[key].iface.decodeFunctionResult(fn,res)[0]);
  const getters={authority:['proxy','authority'],implementation:['proxy','implementation'],responder:['proxy','responder'],handedOff:['proxy','handedOff'],paused:['proxy','paused'],pauseEpoch:['proxy','pauseEpoch'],feeBps:['proxy','feeBps'],feeRecipient:['proxy','feeRecipient'],hasMintRole:['proxy','hasMintRole',[p.sponsor]],version:['v1','version'],supplyWei:['v1','totalSupply'],holderBalanceWei:['v1','balanceOf',[p.sponsor]],receiverBalanceWei:['v1','balanceOf',[p.recipient]],feeBalanceWei:['v1','balanceOf',[p.feeRecipient]]};
  const result=Object.fromEntries(await Promise.all(Object.entries(getters).map(async([key,[abi,fn,args]])=>{
    const value=await v(abi,target,fn,args);return [key,typeof value==='bigint'?String(value):value];
  })));
  result.nextNonce=beforeController?null:String(await v('controller',ctrl,'nextNonce'));
  result.marker=result.version==='2'?await v('v2',target,'v2Marker'):null;
  return result;
}
