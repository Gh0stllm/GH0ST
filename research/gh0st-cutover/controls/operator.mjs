// Prints signed messages or transaction data to stdout. All RPC requests in this utility are read-only.
import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { getAddress, getBytes, hexlify, isHexString } from 'ethers';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import { CHAIN, assemble, inspectAction, prepareAction } from './action.mjs';
import pins from './runtime-pins.json' with {type:'json'};

const args=process.argv.slice(2);
const [mode,filename]=args;
async function jsonFile(name) {return JSON.parse(await readFile(name,'utf8'));}
async function readKey(filename) {
  const file=await open(filename,constants.O_RDONLY|constants.O_NOFOLLOW);
  try {
    const stat=await file.stat();
    assert(stat.isFile() && stat.size<=1024 && stat.uid===process.getuid() && !(stat.mode&0o077),'Use an owner-only key file.');
    const key=(await file.readFile('utf8')).trim();
    assert(isHexString(key,64),'Expected a hex SLH-DSA-SHA2-128s secret key of 64 bytes.');
    return getBytes(key);
  } finally {await file.close();}
}
const allowed=new Set(['eth_chainId','eth_getBlockByNumber','eth_getCode','eth_call','eth_estimateGas']);
let sequence=0;
async function rpc(method,params) {
  assert(allowed.has(method),'Only read-only RPC is available in this command.');
  const endpoint=process.env.ROBINHOOD_MAINNET_RPC_URL||'https://rpc.mainnet.chain.robinhood.com';
  const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:++sequence,method,params})});
  assert(response.ok,'Robinhood RPC could not complete this request.');
  const body=await response.json();
  assert(!body.error && Object.hasOwn(body,'result'),'Robinhood rejected the '+method+' simulation or read.');
  return body.result;
}
async function main() {
  const counts={inspect:2,'pq-sign':4,assemble:mode==='assemble'&&args.length===2?2:4};
  assert(Object.hasOwn(counts,mode) && args.length===counts[mode], 'Use inspect DRAFT, pq-sign DRAFT KEY_FILE APPROVED_DIGEST, or assemble DRAFT [ECDSA_FILE PQ_FILE].');
  const draft=await jsonFile(filename), action=prepareAction(draft);
  const state=await inspectAction(action,rpc,pins.ControlsController);
  if(mode==='inspect') return {chainId:CHAIN,draft,state,digest:action.digest,typedData:action.typedData};
  if(mode==='pq-sign') {
    assert(action.digest && args[3].toLowerCase()===action.digest.toLowerCase(),'The approved digest must match this dual-key action.');
    const key=await readKey(args[2]);
    try {
      const signature=slh.sign(getBytes(action.digest),key);
      assert(slh.verify(signature,getBytes(action.digest),getBytes(state.pk)),'Key does not match the controller.');
      return {scheme:'SLH-DSA-SHA2-128s',digest:action.digest,signature:hexlify(signature)};
    }finally{key.fill(0);}
  }
  async function signature(file) {
    const doc=await jsonFile(file);
    if(typeof doc==='string')return doc;
    assert(doc.digest===action.digest,'Signature envelope belongs to a different draft.');
    return doc.signature;
  }
  const isPause=action.action==='pause';
  assert(isPause?args.length===2:args.length===4,'This action requires a different signature count.');
  const tx=assemble(action,state,isPause?null:await signature(args[2]),isPause?null:await signature(args[3]));
  const sender=isPause?state.responder:state.owner;
  const from=getAddress(sender);
  await rpc('eth_call',[{...tx,from},'latest']);
  const gasEstimate=BigInt(await rpc('eth_estimateGas',[{...tx,from}])).toString();
  return {kind:'cutover-controls-transaction',chainId:CHAIN,action:action.action,digest:action.digest,estimatedGas:gasEstimate,transaction:tx,...(isPause?{requiredSender:from}:{})};
}
try {console.log(JSON.stringify(await main(),null,2));}catch(error){console.error(error.message);process.exitCode=1;}
