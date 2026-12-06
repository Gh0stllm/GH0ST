import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { toQuantity, Transaction } from 'ethers';
import { inspect, prepare, status, submit, verifySigned } from './review.mjs';

const usage = `node core/cli/relay.mjs COMMAND
  prepare-deploy  CONFIG.json PAYER MAX_TOTAL_FEE_WEI REVIEW.json
  prepare-payment PAYMENT.json PRIMARY.json PAYER MAX_TOTAL_FEE_WEI REVIEW.json [SECOND.json]
  inspect         REVIEW.json
  signing-payload REVIEW.json OUTPUT.json
  check-signed    REVIEW.json SIGNED.hex
  submit          REVIEW.json SIGNED.hex CONFIRMED_REVIEW_HASH
  status          REVIEW.json SIGNED.hex

Only submit sends the externally signed transaction.
Set ROBINHOOD_MAINNET_RPC_URL to your own HTTPS RPC if needed. ETH fees are in wei.`;

const json = async path => JSON.parse(await readFile(path,'utf8'));
const writeNew = async (path,value) => writeFile(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
function rpcClient() {
  const endpoint = new URL(process.env.ROBINHOOD_MAINNET_RPC_URL || 'https://rpc.mainnet.chain.robinhood.com');
  const local = ['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname);
  if (endpoint.protocol !== 'https:' && !(local && endpoint.protocol === 'http:')) throw Error('An HTTPS RPC or a loopback test RPC is required.');
  let id = 0;
  return async (method,params) => {
    const requestId = ++id;
    let result;
    try {
      const reply = await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
        body:JSON.stringify({id:requestId,jsonrpc:'2.0',method,params}),signal:AbortSignal.timeout(60000)});
      if (!reply.ok) throw Error();
      result = await reply.json();
    } catch { throw Error(method+' transport failed. For submissions, use status to check the signed transaction hash.'); }
    if (result.id !== requestId || result.error || !Object.hasOwn(result,'result')) throw Error(method+' was rejected or returned an invalid result.');
    return result.result;
  };
}
export async function main([command,...args],connect=rpcClient) {
  if (command === 'help' || command === '--help' || !command) return usage;
  if (command === 'prepare-deploy' || command === 'prepare-payment') {
    let op, payer, cap, output;
    if (command === 'prepare-deploy' && args.length === 4) {
      const [config,from,budget,path] = args;
      op = {kind:'deploy',config:await json(config)}; payer=from; cap=budget; output=path;
    } else if (command === 'prepare-payment' && [5,6].includes(args.length)) {
      const [request,primary,from,budget,path,second] = args;
      op = {kind:'payment',request:await json(request),primary:await json(primary),second:second?await json(second):null};
      payer=from; cap=budget; output=path;
    } else throw Error(usage);
    const review = await prepare(connect(),op,payer,cap);
    const summary = inspect(review);
    await writeNew(output,review);
    return summary;
  }
  if (command === 'inspect' && args.length === 1) return inspect(await json(args[0]));
  if (command === 'signing-payload' && args.length === 2) {
    const [path,output] = args, review = await json(path);
    const summary = inspect(review), tx = review.transaction;
    const request = {from:review.from,chainId:toQuantity(tx.chainId),type:'0x0',nonce:toQuantity(tx.nonce),value:'0x0',
      gasPrice:toQuantity(tx.gasPrice),gas:toQuantity(tx.gasLimit),data:tx.data,...(tx.to?{to:tx.to}:{})};
    await writeNew(output,{reviewHash:review.reviewHash,transactionHashToSign:summary.unsignedTransactionHash,
      unsignedRlp:Transaction.from(tx).unsignedSerialized,ethSignTransactionParams:[request]});
    return {output,reviewHash:review.reviewHash,unsignedTransactionHash:summary.unsignedTransactionHash};
  }
  if (!['check-signed','status','submit'].includes(command) || args.length !== (command === 'submit'?3:2)) throw Error(usage);
  const [path,rawPath,hash] = args;
  const review = await json(path), raw = (await readFile(rawPath,'utf8')).trim();
  if (command === 'check-signed') return {hash:verifySigned(review,raw),state:'matched-offline'};
  if (command === 'status') return status(connect(),review,raw);
  return submit(connect(),review,raw,hash,async (transactionHash,reviewHash) => {
    try { await writeNew(path+'.submission.json',{transactionHash,reviewHash}); }
    catch (error) {
      if (error.code === 'EEXIST') throw Error('This review has a submission journal. Use status to reconcile the original hash.');
      throw error;
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {const result = await main(process.argv.slice(2)); console.log(typeof result === 'string'?result:JSON.stringify(result,null,2));}
  catch (error) {console.error(error.message);process.exitCode=1;}
}
