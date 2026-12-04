import {getAddress,getCreateAddress,isHexString,keccak256,ZeroAddress,ZeroHash} from "ethers";
import {identifyWalletRuntime} from "../../core/attestation.mjs";
import pin from "../../core/runtime.json" with {type:"json"};

const walletSlot="publicSwapWallet";
const feeSlot="publicPortfolioFee";
const scanWindow=16n;

function address(value){
  const checked=getAddress(String(value).trim());
  if(checked===ZeroAddress)throw Error("Enter a nonzero Robinhood address.");
  return checked;
}

export function loadPortfolio(storage=localStorage){
  let account="";
  try{account=address(storage.getItem(walletSlot));}catch{return {account:"",fee:""};}
  try{
    const pair=JSON.parse(storage.getItem(feeSlot));
    if(pair?.account===account)return {account,fee:address(pair.fee)};
  }catch{/* Older installations have just the smart wallet address. */}
  return {account,fee:""};
}

// Keep the original public address slot so an existing Chrome installation can upgrade in place.
// Bind the fee address to that selection. A stale second storage entry cannot attach to a new wallet.
export function savePortfolio(profile,storage=localStorage){
  const account=address(profile.account),fee=profile.fee?address(profile.fee):"";
  if(account===fee)throw Error("Enter the separate network fee address from Android.");
  if(fee)storage.setItem(feeSlot,JSON.stringify({account,fee}));
  else storage.removeItem(feeSlot);
  storage.setItem(walletSlot,account);
}
export function clearPortfolio(storage=localStorage){
  storage.removeItem(walletSlot);
  storage.removeItem(feeSlot);
}

function quantity(value){
  if(typeof value!=="string"||!/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(value))throw Error("Robinhood returned an invalid network amount.");
  return BigInt(value);
}

function discoveryNonces(count){
  const nonces=[];
  const first=count<scanWindow?count:scanWindow;
  for(let i=0n;i<first;i++)nonces.push(i);
  const tail=count>scanWindow?count-scanWindow:first;
  for(let i=tail>first?tail:first;i<count;i++)nonces.push(i);
  return nonces;
}

async function readBalance(rpc,addr,block){
  try{return quantity(await rpc("eth_getBalance",[addr,block]));}
  catch{return null;}
}

export async function readPortfolio(rpc,{account,fee=""}){
  const selected=address(account),payer=fee?address(fee):"";
  if(selected===payer)throw Error("The network fee address must be separate from your smart wallet.");
  const [network,block]=await Promise.all([rpc("eth_chainId",[]),rpc("eth_getBlockByNumber",["latest",false])]);
  if(quantity(network)!==4663n||!isHexString(block?.hash,32))throw Error("Robinhood mainnet could not be verified.");
  const number=quantity(block.number),tag=block.number;
  const getCode=addr=>rpc("eth_getCode",[addr,tag]);
  const verified=new Map();
  function verifierMatches(addr){
    if(!verified.has(addr))verified.set(addr,getCode(addr).then(code=>keccak256(code)===pin.verifierCodeHash));
    return verified.get(addr);
  }

  const primary=identifyWalletRuntime(await getCode(selected));
  if(primary.publicKey===ZeroHash||!await verifierMatches(primary.verifier))
    throw Error("This wallet does not have a supported Robinhood signing configuration.");

  const smart=[{address:selected,kind:"wallet",version:primary.version,original:false}];
  let scanLimited=false,partial=false;
  if(payer){
    const [countHex,feeCode]=await Promise.all([rpc("eth_getTransactionCount",[payer,tag]),getCode(payer)]);
    const count=quantity(countHex);
    const candidates=discoveryNonces(count).map(nonce=>getCreateAddress({from:payer,nonce}));
    scanLimited=count>2n*scanWindow;
    if(feeCode!=="0x"||!candidates.includes(selected)){
      if(scanLimited&&feeCode==="0x")throw Error("Fee address could not be linked within the first and latest 16 transactions. You can view the smart wallet alone.");
      throw Error("This fee address did not create the selected wallet. Check both public addresses in Android under Receive.");
    }
    const original=candidates[0];
    smart[0].original=selected===original;
    const other=candidates.filter(candidate=>candidate!==selected);
    // Small groups avoid flooding the public RPC when a fee address has a long history.
    for(let start=0;start<other.length;start+=4){
      const group=await Promise.all(other.slice(start,start+4).map(async candidate=>{
        try{
          const code=await getCode(candidate);
          if(code==="0x")return null;
          if(!isHexString(code,true))throw Error("Invalid runtime response");
          let identity;
          try{identity=identifyWalletRuntime(code);}catch{return null;} // A different contract deployment.
          if(identity.publicKey!==primary.publicKey||!await verifierMatches(identity.verifier))return null;
          return {address:candidate,kind:"wallet",version:identity.version,original:candidate===original};
        }catch{partial=true;return null;}
      }));
      smart.push(...group.filter(Boolean));
    }
  }
  smart.sort((a,b)=>Number(b.original)-Number(a.original)||a.address.localeCompare(b.address));
  const accounts=payer?[...smart,{address:payer,kind:"fee",version:0,original:false}]:smart;
  await Promise.all(accounts.map(async row=>{row.balance=await readBalance(rpc,row.address,tag);}));
  const closed=await rpc("eth_getBlockByNumber",[tag,false]);
  if(closed?.number!==tag||closed.hash!==block.hash)throw Error("The Robinhood block changed. Refresh balances.");
  const complete=!partial&&!scanLimited&&accounts.every(row=>row.balance!==null);
  return {accounts,complete,total:complete?accounts.reduce((sum,row)=>sum+row.balance,0n):null,
    block:number,feeVerified:Boolean(payer),scanLimited};
}
