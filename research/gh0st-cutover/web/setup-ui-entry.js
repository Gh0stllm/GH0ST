import {formatEther,getAddress} from 'ethers';
import {inspectToken,createPlan,checkPlan,resumeHandoff,reviewStep,signStep,verifyReceipt,recoverStep} from '../setup/plan.mjs';
import {mountSetupKeys,verifySetupKeys} from './setup-keys.js';
import {mountSetupWizard} from './setup-flow.js';

const readMethods=new Set(['eth_chainId','eth_getBlockByNumber','eth_getBlockByHash','eth_blockNumber','eth_call',
  'eth_getCode','eth_getStorageAt','eth_getTransactionCount','eth_estimateGas','eth_gasPrice','eth_getBalance',
  'eth_getTransactionReceipt','eth_getTransactionByHash','eth_getLogs','eth_maxPriorityFeePerGas','eth_feeHistory']);
let sequence=0;
async function rpc(method,params=[]) {
  if(!readMethods.has(method))throw Error('Unknown read request.');
  const id=++sequence;
  const response=await fetch('https://rpc.mainnet.chain.robinhood.com',{method:'POST',headers:{'Content-Type':'application/json'},
    cache:'no-store',referrerPolicy:'no-referrer',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000),
    body:JSON.stringify({jsonrpc:'2.0',method,params,id})});
  if(!response.ok)throw Error('Robinhood RPC is unavailable. Try again.');
  const result=await response.json();
  if(result.id!==id || result.jsonrpc!=='2.0')throw Error('Unexpected response from Robinhood.');
  if(result.error)throw Object.assign(Error(String(result.error.message||'Robinhood rejected this read.').slice(0,220)),{code:result.error.code,data:result.error.data});
  if(!Object.hasOwn(result,'result'))throw Error('Robinhood returned an incomplete response.');
  return result.result;
}
const container=document.getElementById('setup');
if(container)mountSetupWizard(container,{rpc,inspectToken,createPlan,checkPlan,resumeHandoff,reviewStep,signStep,verifyReceipt,recoverStep,
  mountSetupKeys,verifySetupKeys,getAddress,formatEther,wallet:()=>window.ethereum});
