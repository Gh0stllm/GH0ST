import {getAddress,getBytes,Interface,isHexString,TypedDataEncoder,ZeroAddress} from 'ethers';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';

export const paymentTypes={Payment:[
  {name:'token',type:'address'},{name:'recipient',type:'address'},{name:'amount',type:'uint256'},
  {name:'nonce',type:'uint256'},{name:'expiry',type:'uint256'}]};
export const paymentAbi=new Interface([
  'function executePayment((address token,address recipient,uint256 amount,uint256 nonce,uint256 expiry) p,bytes signature)',
  'function executeCoSignedPayment((address token,address recipient,uint256 amount,uint256 nonce,uint256 expiry) p,bytes primarySignature,bytes secondSignature)',
  'function paymentDigest((address token,address recipient,uint256 amount,uint256 nonce,uint256 expiry)) view returns(bytes32)',
  'function requiresSecondKey(address asset,uint256 amount) view returns(bool)',
  'function limits(address asset) view returns(uint256 perPayment,uint256 perDay)',
  'function spent(address asset,uint256 day) view returns(uint256)',
  'function nextNonce() view returns(uint256)','function verifier() view returns(address)','function pqPublicKey() view returns(bytes32)',
  'function secondPublicKey() view returns(bytes32)','function nativeCosignThreshold() view returns(uint256)',
  'event Paid(bytes32 indexed digest,uint256 indexed nonce,address indexed token,address recipient,uint256 amount)']);
const keys=['schema','chainId','account','token','recipient','amount','nonce','expiry'];
export function parsePayment(input) {
  if (!input || typeof input!=='object' || Array.isArray(input) ||
      Object.keys(input).sort().join('|')!==[...keys].sort().join('|') ||
      input.schema!=='gh0st-wallet/payment-v1' || input.chainId!==4663) throw Error('This wallet requires the Robinhood payment schema and network (4663).');
  const result={...input};
  for (const field of ['account','token','recipient']) {
    if (!isHexString(input[field],20)) throw Error('Enter a 0x-prefixed 20-byte address for '+field+'.');
    result[field]=getAddress(input[field]);
  }
  if(result.account===ZeroAddress || result.recipient===ZeroAddress || result.recipient===result.account) throw Error('Invalid payment account or recipient.');
  for(const field of ['amount','nonce','expiry']) {
    const value=input[field];
    if(typeof value!=='string'|| !/^(0|[1-9][0-9]{0,77})$/.test(value)||BigInt(value)>=(1n<<256n))throw Error('Invalid '+field+'.');
  }
  if(result.amount==='0' || result.expiry==='0')throw Error('A payment needs a positive amount and expiry.');
  return result;
}
export function paymentDigest(input) {
  const p=parsePayment(input);
  return TypedDataEncoder.hash({name:'GH0ST Wallet',version:'1',chainId:p.chainId,verifyingContract:p.account},paymentTypes,p);
}
export function verifyPaymentSignature(request,response,expectedPublicKey) {
  const digest=paymentDigest(request);
  if(!response || response.schema!=='gh0st-wallet/signature-v1'|| response.digest?.toLowerCase()!==digest ||
    !isHexString(expectedPublicKey,32) || !isHexString(response.publicKey,32) || response.publicKey.toLowerCase()!==expectedPublicKey.toLowerCase() ||
    !isHexString(response.signature,7856) || !slh.verify(getBytes(response.signature),getBytes(digest),getBytes(expectedPublicKey)))
    throw Error('The signature does not authorize this payment for the expected key.');
  return true;
}
export function paymentCalldata(request,response,expectedPublicKey,secondResponse,expectedSecondPublicKey) {
  const p=parsePayment(request);
  verifyPaymentSignature(p,response,expectedPublicKey);
  if(secondResponse) {
    if(expectedPublicKey.toLowerCase()===expectedSecondPublicKey?.toLowerCase())throw Error('The second key must be distinct.');
    verifyPaymentSignature(p,secondResponse,expectedSecondPublicKey);
    return paymentAbi.encodeFunctionData('executeCoSignedPayment',[p,response.signature,secondResponse.signature]);
  }
  return paymentAbi.encodeFunctionData('executePayment',[p,response.signature]);
}
