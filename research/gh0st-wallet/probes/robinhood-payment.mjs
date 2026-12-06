// Read-only RPC compatibility probe. All account and probe code is temporary.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {Interface,TypedDataEncoder,ZeroAddress,ZeroHash,concat,formatUnits,getAddress,getBytes,hexlify,id,keccak256,toQuantity} from 'ethers';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import solc from 'solc';
import {compileWallet} from '../core/compile.mjs';
import {parsePayment,verifyPaymentSignature} from '../core/payment.mjs';

const robinhood={id:4663,name:'Robinhood Chain',symbol:'ETH',url:'https://rpc.mainnet.chain.robinhood.com'};
const verifier=getAddress('0x891B273174f1F29653841Ff209111227cc3b7d72');
const fixtureAddress=s=>getAddress('0x'+id('GH0ST Wallet virtual probe 1 '+s).slice(-40));
const account=fixtureAddress('account'), relay=fixtureAddress('relayer'), witness=fixtureAddress('witness');
const receiver=fixtureAddress('original receiver'),changed=fixtureAddress('changed receiver');
function makeSample(expiry) {
  return {schema:'gh0st-wallet/payment-v1',chainId:4663,account,token:ZeroAddress,recipient:receiver,
    amount:'1000000000000000',nonce:'0',expiry:String(expiry)};
}
if(process.argv.includes('--sample')) {
  console.log(JSON.stringify(makeSample(Math.floor(Date.now()/1000)+7200),null,2));process.exit(0);
}
const fileAt=process.argv.indexOf('--from-device');
const blockAt=process.argv.indexOf('--block');
let targetBlock='latest';
if(blockAt>=0) {
  const number=process.argv[blockAt+1];
  assert(/^\d+$/.test(number??''),'Supply a decimal Robinhood block number.');
  targetBlock=toQuantity(BigInt(number));
}
let fromDevice=null;
if(fileAt>=0) {
  const [requestFile,responseFile]=process.argv.slice(fileAt+1);
  assert(requestFile && responseFile,'Supply the public request and the signature envelope from the test emulator.');
  const request=parsePayment(JSON.parse(await readFile(requestFile,'utf8')));
  const response=JSON.parse(await readFile(responseFile,'utf8'));
  assert.deepEqual(request,makeSample(request.expiry),'Only the ephemeral in-memory test account and recipient may be used.');
  verifyPaymentSignature(request,response,response.publicKey);fromDevice={request,response};
}
const runtime=(await readFile(new URL('../test/guard-verifier-runtime.hex',import.meta.url),'utf8')).trim();
assert.equal(keccak256(runtime),'0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700');
const artifact=await compileWallet(), abi=new Interface(artifact.abi);
const witnessSource='pragma solidity ^0.8.24; interface Account {function nextNonce() external view returns(uint256);} contract Witness {function observe(address a,address r,bytes calldata c) external returns(uint256,uint256){uint256 beforeBalance=r.balance; (bool ok,bytes memory e)=a.call(c); if(!ok){assembly {revert(add(e,32),mload(e))}} return (r.balance-beforeBalance,Account(a).nextNonce());}}';
const compiled=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'Probe.sol':{content:witnessSource}},settings:{evmVersion:'shanghai',optimizer:{enabled:true,runs:200},outputSelection:{'*':{'*':['abi','evm.deployedBytecode.object']}}}})));
const w=compiled.contracts['Probe.sol'].Witness, wai=new Interface(w.abi);
const fields={Payment:[{name:'token',type:'address'},{name:'recipient',type:'address'},{name:'amount',type:'uint256'},{name:'nonce',type:'uint256'},{name:'expiry',type:'uint256'}]};
const mobile=process.argv.includes('--android');
const run=promisify(execFile);
async function signForSimulation(network,payment,digest) {
  if(fromDevice) {
    const {response}=fromDevice;
    assert.equal(digest,response.digest);
    return {primary:response.publicKey,signature:response.signature};
  }
  if(mobile){
    assert(process.env.WALLET_JAVA && process.env.WALLET_TEST_CLASSPATH,'Set WALLET_JAVA and WALLET_TEST_CLASSPATH to the compiled public probe.');
    const {stdout}=await run(process.env.WALLET_JAVA,['-cp',process.env.WALLET_TEST_CLASSPATH,'fyi.gh0st.wallet.MobileProbe',
      String(network.id),account,payment.token,payment.recipient,String(payment.amount),String(payment.nonce),String(payment.expiry)],{timeout:60000});
    const [primary,signedDigest,signature]=stdout.trim().split(/\r?\n/);
    assert.equal(signedDigest,digest,'Phone and desktop produced a different payment digest.');
    assert(slh.verify(getBytes(signature),getBytes(digest),getBytes(primary)));
    return {primary,signature};
  }
  const key=slh.keygen();
  try {return {primary:hexlify(key.publicKey),signature:slh.sign(getBytes(digest),key.secretKey)};}
  finally {key.secretKey.fill(0);}
}
const allowed=new Set(['eth_call','eth_chainId','eth_getBlockByNumber','eth_getCode','eth_estimateGas','eth_gasPrice']);
async function probe(net){
  let seq=0;
  async function rpc(method,params){
    assert(allowed.has(method));const n=++seq;
    const response=await fetch(net.url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
      headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:n,method,params})});
    if(!response.ok) throw Error('HTTP '+response.status);
    const body=await response.json();assert.equal(body.id,n);
    if(body.error)throw Object.assign(Error(body.error.message),{data:body.error.data});
    return body.result;
  }
  assert.equal(Number(await rpc('eth_chainId',[])),net.id);
  const block=await rpc('eth_getBlockByNumber',[targetBlock,false]);
  assert(block,'The requested block is unavailable.');
  const tag=block.number;
  if(fromDevice) assert(BigInt(fromDevice.request.expiry)>=BigInt(block.timestamp),'The example approval had expired at this block.');
  const vc=await rpc('eth_getCode',[verifier,tag]), live=vc.toLowerCase()===runtime.toLowerCase();
  assert(live,'The deployed Robinhood verifier differs from the reviewed version.');
  for(const target of [account,witness,relay,receiver,changed])assert.equal(await rpc('eth_getCode',[target,tag]),'0x');
  const baseline={};
  const start=Math.max(Number(BigInt(block.timestamp)),Math.floor(Date.now()/1000));
  const payment={token:ZeroAddress,recipient:receiver,amount:10n**15n,nonce:0n,expiry:fromDevice?BigInt(fromDevice.request.expiry):BigInt(start)+900n};
  const domain={name:'GH0ST Wallet',version:'1',chainId:net.id,verifyingContract:account};
  const digest=TypedDataEncoder.hash(domain,fields,payment);
  const {primary,signature}=await signForSimulation(net,payment,digest);
  const constructor=concat(['0x'+artifact.evm.bytecode.object,abi.encodeDeploy([verifier,primary,ZeroHash,0,[]])]);
  const walletCode=await rpc('eth_call',[{from:relay,data:constructor},tag,baseline]);
  assert(getBytes(walletCode).length===artifact.evm.deployedBytecode.object.length/2);
  const overrides={...baseline,[account]:{code:walletCode,balance:toQuantity(10n**18n)},[witness]:{code:'0x'+w.evm.deployedBytecode.object},[relay]:{balance:toQuantity(10n**30n)}};
  const onchain=await rpc('eth_call',[{to:account,data:abi.encodeFunctionData('paymentDigest',[payment])},tag,overrides]);
  assert.equal(abi.decodeFunctionResult('paymentDigest',onchain)[0],digest);
  const data=abi.encodeFunctionData('executePayment',[payment,signature]);
  const tx={from:relay,to:account,data};
  await rpc('eth_call',[tx,tag,overrides]);
  const observed=await rpc('eth_call',[{from:relay,to:witness,data:wai.encodeFunctionData('observe',[account,receiver,data])},tag,overrides]);
  const [received,nonce]=wai.decodeFunctionResult('observe',observed);assert.equal(received,payment.amount);assert.equal(nonce,1n);
  const altered={...tx,data:abi.encodeFunctionData('executePayment',[{...payment,recipient:changed},signature])};
  const alteredResult=await rpc('eth_call',[altered,tag,overrides]).then(()=>null,error=>error);
  assert(alteredResult && /revert/i.test(alteredResult.message) && JSON.stringify(alteredResult.data||'').includes(abi.getError('InvalidSignature').selector),'Changed recipient did not produce the expected invalid-signature error.');
  const [gas,price]=await Promise.all([rpc('eth_estimateGas',[tx,tag,overrides]).then(BigInt).catch(()=>null),rpc('eth_gasPrice',[]).then(BigInt)]);
  let firstPaymentQuote;
  if(process.argv.includes('--first-payment-gas')) {
    assert(gas!==null,'Missing signed-payment estimate.');
    const fundedRelay={[relay]:{balance:toQuantity(10n**18n)}};
    const [deploy,fund]=await Promise.all([
      rpc('eth_estimateGas',[{from:relay,data:constructor},tag,fundedRelay]).then(BigInt),
      rpc('eth_estimateGas',[{from:relay,to:account,value:toQuantity(payment.amount)},tag,overrides]).then(BigInt)
    ]);
    const line=units=>({gas:units.toString(),feeEth:formatUnits(units*price,18)});
    firstPaymentQuote={basis:'Single-signer sample account with no configured limits, temporary test balances and an external ETH recipient. No spending authorization.',
      deploy:line(deploy),fund:line(fund),payment:line(gas),totalGasFees:line(deploy+fund+gas),
      amountEth:formatUnits(payment.amount,18)};
  }
  assert.equal((await rpc('eth_getBlockByNumber',[tag,false])).hash,block.hash);
  return {network:net.name,chainId:net.id,block:Number(BigInt(tag)),blockHash:block.hash,blockTime:new Date(Number(BigInt(block.timestamp))*1000).toISOString(),
    mode:'read-only eth_call with temporary state overrides',verifier:'existing Robinhood contract at block',account:'temporary wallet runtime',
    matchingSignatureAccepted:true,changedRecipientRejected:true,recipientIncrease:formatUnits(received,18)+' '+net.symbol,nextNonce:nonce.toString(),
    estimatedGas:gas?.toString()??null,quotedGasPriceWei:price.toString(),indicativeFee:gas?formatUnits(gas*price,18)+' '+net.symbol:null,
    ...(firstPaymentQuote?{firstPaymentQuote}:{}),fundsMoved:false,transactionsBroadcast:0};
}
const result=await probe(robinhood);
const report={scope:'simulations only',signer:fromDevice?'Signature exported by the installed Android application on a disposable emulator':mobile?'Android payment and signing classes executed on a JVM; JavaScript independently verified their outputs':'JavaScript reference signer',
  note:'The gas estimate and quote-time gas price are not paid fees. No account or verifier was deployed by this probe.',result};
await mkdir(new URL('../reports/',import.meta.url),{recursive:true});
const filename=fromDevice?'android-app-robinhood-simulation.json':mobile?'android-robinhood-simulation.json':'robinhood-simulation.json';
if(blockAt<0 && !process.argv.includes('--first-payment-gas')) await writeFile(new URL('../reports/'+filename,import.meta.url),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
