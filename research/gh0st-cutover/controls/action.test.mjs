import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {Wallet, getBytes, hexlify, keccak256, randomBytes, TypedDataEncoder} from 'ethers';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {assemble, iface, inspectAction, matchesRuntime, prepareAction, VERIFIER} from './action.mjs';
import {domain} from './typed.mjs';
import pins from './runtime-pins.json' with {type:'json'};

const wallet=Wallet.createRandom(), keys=slh.keygen();
const controller=Wallet.createRandom().address, proxy=Wallet.createRandom().address;
const draft={kind:'cutover-controls-draft',schemaVersion:1,chainId:4663,controller,proxy,nonce:'0',expiry:'1900000000',action:'fee',params:{bps:'50',recipient:wallet.address}};
const action=prepareAction(draft);
const baseRuntime='0x'+JSON.parse(readFileSync(new URL('artifacts/compiled.json',import.meta.url))).contracts['contracts/ControlsController.sol'].ControlsController.evm.deployedBytecode.object;

test('browser draft fields produce the actual contract call and independently verified approvals',async()=>{
  const owner=await wallet.signTypedData(action.domain,action.schema,action.payload);
  const quantum=hexlify(slh.sign(getBytes(action.digest),keys.secretKey));
  const state={owner:wallet.address,pk:hexlify(keys.publicKey)};
  const tx=assemble(action,state,owner,quantum);
  assert.equal(tx.to,controller);assert.equal(tx.value,'0x0');
  const [bps,recipient,n,expiry,ec,pq]=iface.decodeFunctionData('executeFee',tx.data);
  assert.deepEqual([bps,recipient,n,expiry,ec,pq],[50n,wallet.address,0n,1900000000n,owner,quantum]);
  const changed=prepareAction({...draft,params:{bps:'51',recipient:wallet.address}});
  assert.throws(()=>assemble(changed,state,owner,quantum));
  assert.throws(()=>assemble(action,state,owner,'0x'));
});

test('roles, fees and emergency approvals have separate typed domains or payloads',()=>{
  const grants=['grant','revoke'].map(k=>prepareAction({...draft,action:k,params:{account:wallet.address}}));
  const reopen=[1,2].map(n=>prepareAction({...draft,action:'reopen',params:{pauseEpoch:String(n)}}));
  assert.equal(new Set([action,...grants,...reopen].map(p=>p.digest)).size,5);
  assert.throws(()=>prepareAction({...draft,params:{...draft.params,bps:'101'}}));
  assert.throws(()=>prepareAction({...draft,params:{...draft.params,extra:'0x'}}));
  assert.throws(()=>prepareAction({...draft,nonce:'0.5'}));
  const {nonce,expiry,...base}=draft;
  const pause=prepareAction({...base,action:'pause',params:{}});
  assert.equal(pause.digest,null);assert.equal(assemble(pause,{},null,null).to,proxy);
});

test('code template rejects a changed immutable at a single use site',()=>{
  const pin=pins.ControlsController;
  assert(matchesRuntime(baseRuntime,pin));
  const copy=getBytes(baseRuntime);copy[pin.immutableReferences.ownerECDSA[0].start+31]=1;
  assert(!matchesRuntime(hexlify(copy),pin));
});

test('read-only preparation pins nonce, target, role, verifier and block hash',async()=>{
  const verifierCode=readFileSync(new URL('../test/guard-verifier-runtime.hex',import.meta.url),'utf8').trim();
  const block={hash:hexlify(randomBytes(32)),number:'0x56',timestamp:'0x66'};
  const answers={target:proxy,authority:controller,verifier:VERIFIER,ownerECDSA:wallet.address,pqPublicKey:hexlify(keys.publicKey),
    responder:wallet.address,paused:false,pauseEpoch:0n,nextNonce:0n,domainSeparator:TypedDataEncoder.hashDomain(domain(4663,controller))};
  const rpc=async(method,params)=>{
    if(method==='eth_chainId')return '0x1237';
    if(method==='eth_getBlockByNumber')return block;
    assert.equal(params[1],block.number);
    if(method==='eth_getCode')return params[0]===controller?baseRuntime:verifierCode;
    assert.equal(method,'eth_call');
    const name=iface.getFunction(params[0].data).name;
    return iface.encodeFunctionResult(name,[answers[name]]);
  };
  const state=await inspectAction(action,rpc,pins.ControlsController);
  assert.equal(state.blockHash,block.hash);
  answers.nextNonce=1n;await assert.rejects(inspectAction(action,rpc,pins.ControlsController),/nonce/);
  assert.equal(keccak256(verifierCode),'0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700');
});
