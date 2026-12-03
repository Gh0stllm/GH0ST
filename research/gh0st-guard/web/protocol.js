import { getAddress, isHexString, TypedDataEncoder, verifyTypedData, MaxUint256, ZeroAddress, formatEther } from 'ethers';
export const chainId=4663;
export const types={Payment:[{name:'recipient',type:'address'},{name:'amount',type:'uint256'},{name:'nonce',type:'uint256'},{name:'expiry',type:'uint256'}]};
export const domain=vault=>({name:'GH0ST Guard',version:'1',chainId,verifyingContract:vault});
export function address(value){const a=getAddress(value);if(a===ZeroAddress)throw Error('Enter a nonzero wallet address.');return a;}
export function integer(value,positive=false){
  if(typeof value!=='string'||!/^\d{1,78}$/.test(value))throw Error('Invalid payment amount, nonce or expiry.');
  const n=BigInt(value);if(n>MaxUint256||(positive&&n===0n))throw Error('Payment value is outside the permitted range.');return String(n);
}
export function readPayment(value,requireWallet=false){
  if(!value||value.format!=='gh0st-guard/payment-v1'||value.chainId!==chainId||!isHexString(value.pqPublicKey,32))throw Error('Expected a Guard payment file for Robinhood (4663).');
  const p=value.payment||{},pay={recipient:address(p.recipient),amount:integer(p.amount,true),nonce:integer(p.nonce),expiry:integer(p.expiry,true)};
  if(BigInt(pay.expiry)>253402300799n)throw Error('Invalid payment expiration.');
  const v={format:value.format,chainId,vault:address(value.vault),owner:address(value.owner),pqPublicKey:value.pqPublicKey.toLowerCase(),payment:pay};
  const d=TypedDataEncoder.hash(domain(v.vault),types,pay);
  if(value.digest!==undefined&&value.digest!==d)throw Error('The payment details do not match the signed digest.');
  v.digest=d;
  if(value.ecdsaSignature!==undefined){
    if(!isHexString(value.ecdsaSignature,65)||verifyTypedData(domain(v.vault),types,pay,value.ecdsaSignature)!==v.owner)throw Error('The wallet signature does not authorize this payment.');
    v.ecdsaSignature=value.ecdsaSignature;
  }else if(requireWallet)throw Error('This file needs the vault owner’s wallet signature first.');
  if(value.pqSignature!==undefined){
    if(!v.ecdsaSignature||!isHexString(value.pqSignature,7856))throw Error('Invalid second signature.');
    v.pqSignature=value.pqSignature;
  }
  return v;
}
export function detailRows(v){
  return [['Network','Robinhood · 4663'],['Vault',v.vault],['Recipient',v.payment.recipient],['Payment',formatEther(v.payment.amount)+' ETH'],['Expires',new Date(Number(v.payment.expiry)*1000).toUTCString()],['Payment number',v.payment.nonce],['Wallet owner',v.owner],['SLH public key',v.pqPublicKey]];
}
export const backupAAD=new TextEncoder().encode('GH0ST Guard encrypted key backup v1 / SLH-DSA-SHA2-128s');
export const publicProof=new TextEncoder().encode('GH0ST Guard / public signing key / encrypted backup restored / v1');
