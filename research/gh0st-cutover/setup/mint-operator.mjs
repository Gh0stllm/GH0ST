// Prepare a mint for a project that used the mint-only setup wizard.
// This module has no transaction broadcasting or private key access.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {Interface, TypedDataEncoder, getBytes, recoverAddress} from 'ethers';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {domain, mintTypes} from '../scripts/signing.mjs';
import {inspectOperation, prepareOperation} from './keys-operations.mjs';

const abi=new Interface(['function executeMint((address recipient,uint256 amount,uint256 nonce,uint256 expiry),bytes,bytes)']);
export async function reviewMint(rpc,draft,approvals) {
  const action=prepareOperation(draft);
  if(action.action!=='mint') throw Error('A mint-only draft is required.');
  const state=await inspectOperation(action,rpc);
  const typedData=TypedDataEncoder.getPayload(domain(4663,action.controller),mintTypes,action.payload);
  const review={token:action.target,controller:action.controller,walletSigner:state.owner,pqPublicKey:state.pk,
    digest:action.digest,typedData,reviewBlock:state.blockNumber};
  if(!approvals) return review;
  const {wallet,pq}=approvals;
  if(wallet.digest!==action.digest || pq.digest!==action.digest ||
     recoverAddress(action.digest,wallet.signature)!==state.owner ||
     !slh.verify(getBytes(pq.signature),getBytes(action.digest),getBytes(state.pk))) {
    throw Error('Both signatures must approve the reviewed mint.');
  }
  const {recipient,amount,nonce,expiry}=action.payload;
  const tx={to:action.controller,value:'0x0',data:abi.encodeFunctionData('executeMint',[[recipient,amount,nonce,expiry],wallet.signature,pq.signature])};
  await rpc('eth_call',[tx,'latest']);
  const gas=BigInt(await rpc('eth_estimateGas',[tx])).toString();
  return {...review,transaction:tx,estimatedGas:gas};
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {
    const args=process.argv.slice(2);
    if(args.length!==1 && args.length!==3) throw Error('Usage: node setup/mint-operator.mjs draft.json [wallet-signature.json pq-signature.json]');
    const [draft,wallet,pq]=await Promise.all(args.map(async file=>JSON.parse(await readFile(file,'utf8'))));
    const endpoint=process.env.ROBINHOOD_MAINNET_RPC_URL || 'https://rpc.mainnet.chain.robinhood.com';
    const rpc=async(method,params)=>{
      if(!['eth_chainId','eth_getBlockByNumber','eth_getCode','eth_call','eth_estimateGas'].includes(method)) throw Error('Read-only RPC.');
      const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
      if(!response.ok) throw Error('Robinhood RPC unavailable.');
      const body=await response.json();
      if(body.error || !Object.hasOwn(body,'result')) throw Error('Robinhood declined '+method+'.');
      return body.result;
    };
    console.log(JSON.stringify(await reviewMint(rpc,draft,wallet?{wallet,pq}:null),null,2));
  } catch(error) {console.error(error.message);process.exitCode=1;}
}
