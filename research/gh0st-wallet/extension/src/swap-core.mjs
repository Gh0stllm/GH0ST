import {Interface,ZeroAddress,getAddress,keccak256,isHexString,formatUnits} from "ethers";
import registry from "../../reports/0.7.1/swap-token-provenance.json" with {type:"json"};
import {swapWalletVersion} from "../../core/attestation.mjs";

export const assets=[{ticker:"ETH",name:"Ether",address:ZeroAddress,decimals:18},
  ...registry.tokens.map(({ticker,name,address,decimals})=>({ticker,name:name.split(" • ")[0],address:getAddress(address),decimals}))];
const weth=assets.find(a=>a.ticker==="WETH").address,ghost=assets.find(a=>a.ticker==="GH0ST").address;
const q3="0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7", q4="0x8dc178efb8111bb0973dd9d722ebeff267c98f94";
const router3="0xcaf681a66d020601342297493863e78c959e5cb2", router4="0x204faca1764b154221e35c0d20abb3c525710498";
const hashes=new Map([[q3,"0x3db0868d945e9304c9bc6a8b2181948109ea617647142f3c4083e14393496a28"],[q4,"0xd707b1da8cb165e5ea35a3b4450d971eb562ec171e23492aa117036b78a868f6"],[router3,"0x6f36c378e272c6324c48f045182bcb54bd8ad654cf9ebd42e8893d52c4cb25dc"],[router4,"0x76b92a5bba2dd32019a64eb421f1750e78c6ba044dbfa6840b722eb5ac63d296"]]);
const v3=new Interface(["function quoteExactInputSingle((address,address,uint256,uint24,uint160)) returns(uint256,uint160,uint32,uint256)"]);
const v4=new Interface(["function quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns(uint256,uint256)"]);
const token=new Interface(["function balanceOf(address) view returns(uint256)","function decimals() view returns(uint8)","function symbol() view returns(string)"]);
const unit=10n**18n;
function demand(ok,message){if(!ok)throw Error(message);}
export function identify(text){
  const value=text.trim();
  const found=assets.find(a=>a.ticker.toLowerCase()===value.toLowerCase()||a.name.toLowerCase()===value.toLowerCase());
  if(found)return found;
  let address;try{address=getAddress(value);}catch{throw Error("Choose a token or paste its full Robinhood contract address.");}
  return assets.find(a=>a.address===address)||{address,ticker:"Custom token",name:"Unverified token"};
}
export function part(balance,pct){
  demand(balance>=0n&&[25,50,75,100].includes(pct),"Choose a valid percentage.");
  return balance*BigInt(pct)/100n;
}
export function amountUnits(value,decimals){
  const input=value.trim().replace(/^\./,"0.");
  demand(input.length<=160&&/^(0|[1-9]\d*)(\.\d+)?$/.test(input),"Enter a positive amount.");
  const [whole,fraction=""]=input.split(".");
  demand(fraction.length<=decimals,"Use fewer decimal places for this token.");
  const amount=BigInt(whole+fraction.padEnd(decimals,"0"));
  demand(amount>0n&&amount<(1n<<256n),"Enter an amount this token can use.");
  return amount;
}
export const format=(amount,decimals)=>formatUnits(amount,decimals).replace(/\.0$/,"");
export const feeCap=price=>((price*110n+99n)/100n)*8000000n;
export async function head(rpc){
  const [chain,b]=await Promise.all([rpc("eth_chainId",[]),rpc("eth_getBlockByNumber",["latest",false])]);
  demand(BigInt(chain)===4663n&&isHexString(b?.hash,32)&&/^0x[0-9a-f]+$/i.test(b.number),"Robinhood could not confirm the network. Try again.");
  return b;
}
async function sameBlock(rpc,b){
  const again=await rpc("eth_getBlockByNumber",[b.number,false]);
  demand(again?.number===b.number&&again.hash===b.hash,"The block changed. Refresh the price.");
}
async function view(rpc,asset,method,args,tag){
  const data=token.encodeFunctionData(method,args);
  return token.decodeFunctionResult(method,await rpc("eth_call",[{to:asset,data},tag]))[0];
}
async function metadata(rpc,asset,tag){
  if(asset.address===ZeroAddress)return asset;
  const decimals=Number(await view(rpc,asset.address,"decimals",[],tag));
  demand(decimals<=77&&(asset.decimals==null||asset.decimals===decimals),"The token’s decimals could not be verified.");
  if(asset.decimals!=null)return asset;
  let symbol="";
  try{symbol=await view(rpc,asset.address,"symbol",[],tag);}catch{/* Metadata is optional. */}
  const ticker=/^[\w.-]{1,16}$/.test(symbol)?symbol:"token";
  return {...asset,ticker:"Unverified "+ticker,decimals};
}
async function funds(rpc,wallet,asset,tag){
  return asset.address===ZeroAddress?BigInt(await rpc("eth_getBalance",[wallet,tag])):view(rpc,asset.address,"balanceOf",[wallet],tag);
}
export async function walletBalance(rpc,wallet,asset){
  const b=await head(rpc);
  const [code,source,balance]=await Promise.all([rpc("eth_getCode",[wallet,b.number]),metadata(rpc,asset,b.number),funds(rpc,wallet,asset,b.number)]);
  const version=swapWalletVersion(code);
  await sameBlock(rpc,b);
  return {version,source,balance};
}
async function pool(rpc,version,args,fee,tag){
  const abi=version===4?v4:v3, to=version===4?q4:q3, method="quoteExactInputSingle";
  const data=abi.encodeFunctionData(method,[args]);
  let reply;
  try{reply=await rpc("eth_call",[{to,data},tag]);}catch(err){if(err.code==="CALL_REVERTED")return null;throw err;}
  demand(isHexString(reply,version===4?64:128),"The pool returned an incomplete price.");
  const values=abi.decodeFunctionResult(method,reply);
  const out=values[0],gas=values[version===4?1:3];
  demand(out>0n&&gas>0n,"The pool returned an empty price.");
  return {out,gas,version,fee};
}
export async function quote(rpc,source,target,quantity,bps,wallet=""){
  demand(source.address!==target.address,"Choose two different tokens.");
  demand(Number.isInteger(bps)&&bps>=0&&bps<10000,"Check the price tolerance.");
  const b=await head(rpc),tag=b.number;
  const buy=source.address===ZeroAddress,sell=target.address===ZeroAddress,native=buy||sell;
  const pins=native?[q3,q4,router4]:[q3,router3];
  const [from,to,price,version,balance]=await Promise.all([
    metadata(rpc,source,tag),metadata(rpc,target,tag),rpc("eth_gasPrice",[]).then(BigInt),
    wallet?rpc("eth_getCode",[wallet,tag]).then(swapWalletVersion):0,
    wallet?funds(rpc,wallet,source,tag):null,
    ...pins.map(async address=>demand(keccak256(await rpc("eth_getCode",[address,tag]))===hashes.get(address),"The Robinhood router changed. Refresh your wallet before swapping."))]);
  const amount=amountUnits(quantity,from.decimals);
  demand(price>0n&&(!native||amount<1n<<128n),"Amount or network fee is outside the supported range.");
  const asset=buy?to.address:from.address,calls=[];
  for(const [fee,spacing] of [[100,1],[500,10],[3000,60],[10000,200]]){
    if(!native||asset!==weth)calls.push(pool(rpc,3,[buy?weth:from.address,sell?weth:to.address,amount,fee,0],fee,tag));
    if(native)calls.push(pool(rpc,4,[[ZeroAddress,asset,fee,spacing,ZeroAddress],buy,amount,"0x"],fee,tag));
  }
  if(native&&asset===ghost)calls.push(pool(rpc,4,[[ZeroAddress,asset,0,200,"0xe5e702641ea86f4ae6cc3cdaed2b886f976be044"],buy,amount,"0x"],0,tag));
  const pools=(await Promise.all(calls)).filter(p=>p&&(!native||p.out<1n<<128n));
  let conversion=sell||(!native&&to.address===weth)?unit:0n;
  if(!native&&!conversion){
    const prices=await Promise.all([100,500].map(f=>pool(rpc,3,[weth,to.address,10n**15n,f,0],f,tag)));
    const first=prices.find(p=>p);
    if(first)conversion=first.out*1000n;
  }
  const required=p=>native?(p.version===4?4:5):2;
  const net=p=>p.out-(p.gas*price*conversion+unit-1n)/unit;
  pools.sort((a,b)=>net(a)>net(b)?-1:net(a)<net(b)?1:a.gas<b.gas?-1:a.gas>b.gas?1:a.fee-b.fee);
  const best=pools.find(p=>version>=required(p))||pools[0];
  demand(best,"No supported pool has a price for this pair and amount.");
  const minimum=best.out*BigInt(10000-bps)/10000n;
  demand(minimum>0n,"This amount is too small for a protected swap.");
  await sameBlock(rpc,b);
  return {from,to,amount,bps,wallet,balance,minimum,expected:best.out,cap:feeCap(price),pool:best,compatible:!wallet||version>=required(best)};
}
export function draftText(q){
  return ["gh0st-swap",1,4663,q.from.address,q.to.address,format(q.amount,q.from.decimals),q.bps,q.wallet||"-"].join(":");
}
