import {Interface,ZeroAddress,formatEther,getAddress,isHexString} from "ethers";
import {parsePayment,paymentAbi,paymentDigest,paymentCalldata} from "../../core/payment.mjs";
import {attestWallet} from "../../core/attestation.mjs";

export const chains={
  4663:{name:"Robinhood Chain",symbol:"ETH",rpc:"https://rpc.mainnet.chain.robinhood.com"}
};
const tokens=new Interface(["function balanceOf(address) view returns(uint256)"]);
const readMethods=new Set(["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_getBalance","eth_getTransactionCount","eth_call","eth_estimateGas","eth_gasPrice"]);
const check=(ok,message)=>{if(!ok)throw Error(message)};
export function readRpc(chainId) {
  check(chainId===4663,"Unsupported chain.");
  const chain=chains[chainId];
  let id=0;
  return async(method,params)=>{
    check(readMethods.has(method),"Only read-only network methods are available.");
    const seq=++id;
    const response=await fetch(chain.rpc,{method:"POST",cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
      headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:seq,method,params}),signal:AbortSignal.timeout(15000)});
    check(response.ok,"The selected network did not answer. Try again.");
    const payload=await response.json();
    if(method==="eth_call" && payload?.id===seq && payload.jsonrpc==="2.0" && !Object.hasOwn(payload,"result")
        && (payload.error?.code===3 || /revert/i.test(payload.error?.message||""))){
      throw Object.assign(new Error("The contract call reverted."),{code:"CALL_REVERTED"});
    }
    check(payload?.id===seq&&payload.jsonrpc==="2.0"&&!payload.error&&Object.hasOwn(payload,"result"),
      method==="eth_call"||method==="eth_estimateGas"?"The selected chain rejected the read or simulation. Verify the account, nonce, asset and balance.":"Unexpected RPC result.");
    return payload.result;
  };
}
async function begin(rpc,chainId) {
  check(chainId===4663,"Only Robinhood Chain is supported.");
  check(BigInt(await rpc("eth_chainId",[]))===BigInt(chainId),"RPC returned the wrong chain.");
  const block=await rpc("eth_getBlockByNumber",["latest",false]);
  check(block&&isHexString(block.hash,32)&&typeof block.number==="string"&&typeof block.timestamp==="string","Missing review block.");
  return block;
}
async function finish(rpc,block) {
  check((await rpc("eth_getBlockByNumber",[block.number,false]))?.hash===block.hash,"The review block changed. Try again.");
}
async function view(rpc,account,block,method,args) {
  const data=paymentAbi.encodeFunctionData(method,args);
  const result=await rpc("eth_call",[{to:account,data},block.number]);
  return paymentAbi.decodeFunctionResult(method,result);
}
async function policy(rpc,account,token,block) {
  const day=BigInt(block.timestamp)/86400n;
  const [[perPayment,perDay],[spentToday]]=await Promise.all([view(rpc,account,block,"limits",[token]),view(rpc,account,block,"spent",[token,day])]);
  return {perPayment,perDay,spentToday};
}
export async function readAccount(rpc,chainId,account,token) {
  const block=await begin(rpc,chainId),address=getAddress(account),asset=getAddress(token);
  check(address!==ZeroAddress,"Enter a nonzero sending account.");
  const [state,limit]=await Promise.all([attestWallet(rpc,address,block.number),policy(rpc,address,asset,block)]);
  await finish(rpc,block);
  return {...state,...limit,blockNumber:Number(BigInt(block.number))};
}
async function balanceAt(rpc,p,block) {
  if(p.token===ZeroAddress)return BigInt(await rpc("eth_getBalance",[p.account,block.number]));
  check((await rpc("eth_getCode",[p.token,block.number]))!=="0x","Token contract has no code at the review block.");
  const call={to:p.token,data:tokens.encodeFunctionData("balanceOf",[p.account])};
  const bytes=await rpc("eth_call",[call,block.number]);
  return tokens.decodeFunctionResult("balanceOf",bytes)[0];
}
async function inspectAt(rpc,p,block) {
  check(BigInt(p.expiry)>=BigInt(block.timestamp),"The request has expired.");
  const primary=await attestWallet(rpc,p.account,block.number);
  check(BigInt(primary.nextNonce)===BigInt(p.nonce),"The sending account nonce changed. Create a fresh request.");
  const tuple=[p.token,p.recipient,p.amount,p.nonce,p.expiry];
  const [[digest],[needsSecond],limit,balance]=await Promise.all([
    view(rpc,p.account,block,"paymentDigest",[tuple]),
    view(rpc,p.account,block,"requiresSecondKey",[p.token,p.amount]),policy(rpc,p.account,p.token,block),balanceAt(rpc,p,block)
  ]);
  check(digest.toLowerCase()===paymentDigest(p).toLowerCase(),"Account and extension calculated different signing digests.");
  const amount=BigInt(p.amount);
  check(balance>=amount,"The account has insufficient balance for this amount.");
  check(limit.perPayment===0n || amount<=limit.perPayment,"The requested amount exceeds the account's per-payment limit.");
  check(limit.perDay===0n || amount+limit.spentToday<=limit.perDay,"The requested amount exceeds the remaining UTC-day limit.");
  return {...primary,...limit,needsSecond,balance};
}
export async function inspectRequest(rpc,request) {
  const p=parsePayment(request),block=await begin(rpc,p.chainId);
  const reviewed=await inspectAt(rpc,p,block);
  await finish(rpc,block);
  return reviewed;
}
export async function simulate(rpc,request,approval,cosign) {
  const p=parsePayment(request),block=await begin(rpc,p.chainId);
  const checked=await inspectAt(rpc,p,block),needsSecond=checked.needsSecond;
  if(needsSecond) {
    check(cosign,"This payment requires a second signer. Import the second approval.");
  }
  const data=paymentCalldata(request,approval,checked.publicKey,needsSecond?cosign:undefined,checked.secondPublicKey);
  const simulated={to:p.account,data,value:"0x0"};
  await rpc("eth_call",[simulated,block.number]);
  const [gas,price]=await Promise.all([rpc("eth_estimateGas",[simulated]),rpc("eth_gasPrice",[])]);
  await finish(rpc,block);
  return {...checked,gas:BigInt(gas),fee:formatEther(BigInt(gas)*BigInt(price))};
}
