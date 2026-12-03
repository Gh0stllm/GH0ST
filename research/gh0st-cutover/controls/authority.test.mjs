import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {getBytes,hexlify,keccak256,id,zeroPadValue} from 'ethers';
import {compile} from './compile.mjs';
import {assessControlsAuthority,matchControls,pins} from '../site/controls-authority.js';

const build=compile(), release=JSON.parse(readFileSync(new URL('./runtime-pins.json',import.meta.url)));
const verifier='0x891b273174f1f29653841ff209111227cc3b7d72', old='0x'+'2'.repeat(40),
  proxy='0x'+'3'.repeat(40), impl='0x'+'4'.repeat(40),gate='0x'+'5'.repeat(40), responder='0x'+'6'.repeat(40),
  pk='0x'+'a'.repeat(64),block='0x'+'b'.repeat(64);
const verification=readFileSync(new URL('../test/guard-verifier-runtime.hex',import.meta.url),'utf8').trim();
const types={proxy:'ControlsProxy',controller:'ControlsController',v1:'ControlsTokenV1',v2:'ControlsTokenV2'};
const runtime=(name)=>'0x'+Object.values(build.contracts).map(v=>v[types[name]]).find(Boolean).evm.deployedBytecode.object;
function bind(name,values){
  const code=getBytes(runtime(name));
  for(const [k,refs] of Object.entries(release[types[name]].immutableReferences)){
    for(const {start} of refs)code.set(getBytes(zeroPadValue(values[k],32)),start);
  }
  return hexlify(code);
}
const programs={proxy:bind('proxy',{responder}),controller:bind('controller',{target:proxy,ownerECDSA:old,pqPublicKey:pk,verifier}),v1:runtime('v1'),v2:runtime('v2')};
function fixture(){
  const f={address:proxy,blockNumber:100,blockHash:block,code:programs.proxy,proxy:{admin:gate,effectiveImplementation:impl}};
  const state={handedOff:true,paused:false,member:false,version:'v2',owner:old,verifierCode:verification,controllerCode:programs.controller,block};
  const word=v=>zeroPadValue(v,32);
  const selector=v=>id(v).slice(0,10);
  const truth=v=>word(v?'0x01':'0x00');
  const rpc=async(method,params)=>{
    if(method==='eth_chainId')return '0x1237';
    if(method==='eth_getBlockByNumber'){assert.deepEqual(params,['0x64',false]);return {number:'0x64',hash:state.block};}
    assert.equal(params[1],'0x64');
    if(method==='eth_getCode')return {[gate]:state.controllerCode,[impl]:programs[state.version]||'0x00',[verifier]:state.verifierCode}[params[0]];
    assert.equal(method,'eth_call');const {to,data}=params[0];
    if(to===proxy){
      if(data.startsWith(selector('hasMintRole(address)'))){
        assert.equal(data,selector('hasMintRole(address)')+word(old).slice(2));return truth(state.member);
      }
      return ({[selector('authority()')]:word(gate),[selector('responder()')]:word(responder),[selector('implementation()')]:word(impl),
        [selector('paused()')]:truth(state.paused),[selector('handedOff()')]:truth(state.handedOff)})[data];
    }
    assert.equal(to,gate);
    return ({[selector('target()')]:word(proxy),[selector('ownerECDSA()')]:word(state.owner),[selector('pqPublicKey()')]:pk,[selector('verifier()')]:word(verifier)})[data];
  };
  return {f,state,rpc};
}

test('browser templates match exact compiler code and every immutable reference',async()=>{
  for(const [kind,name] of Object.entries(types)){
    const artifact=runtime(kind),p=pins[kind];
    assert.equal(getBytes(artifact).length,p.bytes);
    assert.equal(keccak256(artifact),release[name].maskedRuntimeKeccak);
    assert.equal(createHash('sha256').update(getBytes(artifact)).digest('hex'),p.sha256);
    const compilerOffsets=Object.fromEntries(Object.entries(release[name].immutableReferences).map(([key,refs])=>{
      assert(refs.every(r=>r.length===32));return [key,refs.map(r=>r.start)];
    }));
    assert.deepEqual(p.words||{},compilerOffsets);
    assert(await matchControls(programs[kind],p));
  }
});
test('classifies V1 and V2, independently checks a single signer membership, and reflects pause',async()=>{
  const {f,rpc,state}=fixture();
  for(const version of ['v1','v2']){
    state.version=version; const p=await assessControlsAuthority(f,{rpc});
    assert.deepEqual(p.cards.map(c=>c.status),['Mint-role holders','Two keys to grant or revoke','Two keys to upgrade']);
    assert.match(p.cards[0].description,/has no mint permission/);assert.match(p.notes[0],/Other accounts/);
    assert.equal(p.cards[0].addresses[0].address,old);
    assert.equal(p.cards[2].addresses[0].address,gate);
  }
  state.member=true;state.paused=true;
  const p=await assessControlsAuthority(f,{rpc});
  assert.equal(p.cards[0].status,'Minting is paused');assert.match(p.cards[0].description,/holds the mint role/);
});
test('changed bytecode, verifier, stale handoff, wrong target and inconsistent immutable words fail closed',async()=>{
  const go=async(update)=>{
    const {f,rpc,state}=fixture();update(f,state);const p=await assessControlsAuthority(f,{rpc});
    if(p)assert.equal(p.cards[2].status,'Authority needs review');
  };
  await go((f,s)=>{s.version='foreign';});await go((f,s)=>{s.verifierCode='0x00';});await go((f,s)=>{s.handedOff=false;});
  await go((f,s)=>{s.owner=responder;});await go((f,s)=>{f.proxy.admin=old;});
  await go((f,s)=>{s.controllerCode=bind('controller',{target:impl,ownerECDSA:old,pqPublicKey:pk,verifier});});
  await go((f,s)=>{const b=getBytes(s.controllerCode);b[pins.controller.words.target[0]+31]^=1;s.controllerCode=hexlify(b);});
  await go((f,s)=>{f.code=f.code.slice(0,-2)+'00';});
});
test('a block reorganization prevents a positive conclusion',async()=>{
  const {f,rpc}=fixture();let reads=0;
  await assert.rejects(assessControlsAuthority(f,{rpc:async(m,a)=>{
    const v=await rpc(m,a);
    if(m==='eth_getBlockByNumber' && ++reads===2)v.hash=id('another canonical block');return v;
  }}),/block changed/i);
});
