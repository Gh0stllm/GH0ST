import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AbiCoder, Interface, Wallet, concat, formatEther, getAddress, getBytes, getCreateAddress,
  hexlify, keccak256, parseEther, toBeHex, toQuantity, zeroPadValue } from 'ethers';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import { root, compile } from './compile.mjs';
import { signPayment } from './signing.mjs';

const endpoint = 'https://rpc.mainnet.chain.robinhood.com';
const deployment = JSON.parse(fs.readFileSync(path.join(root,'reports/mainnet-deployment.json')));
const build = compile();
const artifact = name => build.contracts['contracts/' + name + '.sol'][name];
const factory = artifact('GhostGuardFactory'), verifier = artifact('SlhDsaSha2128s'), guard = artifact('GhostGuard');
const fi = new Interface(factory.abi), vi = new Interface(verifier.abi), gi = new Interface(guard.abi);
const coder = AbiCoder.defaultAbiCoder();
let id = 1;
const rpc = async (method,params) => {
  assert(['eth_chainId','eth_getTransactionReceipt','eth_getTransactionByHash','eth_getBlockByNumber','eth_getCode',
    'eth_getTransactionCount','eth_gasPrice','eth_estimateGas','eth_call'].includes(method));
  const r = await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(30000),
    body:JSON.stringify({id:id++,jsonrpc:'2.0',method,params})});
  const b = await r.json();
  if (b.error || !r.ok || !('result' in b)) throw Object.assign(new Error(method + ': ' + (b.error?.message || r.status)),{data:b.error?.data});
  return b.result;
};
assert.equal(Number(await rpc('eth_chainId',[])),4663);
const {transactionHash:hash,factory:F,verifier:V,deployer}=deployment;
const [receipt,tx,block,price]=await Promise.all([rpc('eth_getTransactionReceipt',[hash]),rpc('eth_getTransactionByHash',[hash]),rpc('eth_getBlockByNumber',['latest',false]),rpc('eth_gasPrice',[])]);
const tag=block.number, gasPrice=BigInt(price);
assert.equal(receipt.status,'0x1');
assert.equal(getAddress(receipt.contractAddress),F);
assert.equal(getAddress(tx.from),deployer);
assert.equal(tx.to,null);
assert.equal(BigInt(tx.value),0n);
assert.equal(tx.input,'0x'+factory.evm.bytecode.object);
assert.equal((await rpc('eth_getBlockByNumber',[receipt.blockNumber,false])).hash,receipt.blockHash);
const [fc,vc,factoryNonce]=await Promise.all([rpc('eth_getCode',[F,tag]),rpc('eth_getCode',[V,tag]),rpc('eth_getTransactionCount',[F,tag])]);
const patched = Buffer.from(factory.evm.deployedBytecode.object,'hex');
const immutables = Object.values(factory.evm.deployedBytecode.immutableReferences);
assert.equal(immutables.length,1);
for (const field of immutables[0]) {
  const value = Buffer.from(getBytes(zeroPadValue(V,field.length)));value.copy(patched,field.start);
}
assert.equal(fc,hexlify(patched));
assert.equal(vc,'0x'+verifier.evm.deployedBytecode.object);
assert.equal(getCreateAddress({from:F,nonce:1}),V);
const call=(request,overrides)=>rpc('eth_call',[request,tag,...(overrides ? [overrides] : [])]);
const verifierGetter=await call({to:F,data:fi.encodeFunctionData('verifier')});
assert.equal(fi.decodeFunctionResult('verifier',verifierGetter)[0],V);
const owner=Wallet.createRandom(), recipient=Wallet.createRandom().address;
const keys=slh.keygen(), pubkey=hexlify(keys.publicKey);
const args=[pubkey,[recipient],parseEther('0.01'),parseEther('0.03')];
const creating={from:owner.address,to:F,data:fi.encodeFunctionData('createVault',args)};
const expected=getCreateAddress({from:F,nonce:BigInt(factoryNonce)});
assert.equal(await rpc('eth_getCode',[expected,tag]),'0x');
assert.equal(fi.decodeFunctionResult('createVault',await call(creating))[0],expected);
const creationGas=BigInt(await rpc('eth_estimateGas',[creating,tag]));
const membership=await call({to:F,data:fi.encodeFunctionData('isVault',[expected])});
assert.equal(fi.decodeFunctionResult('isVault',membership)[0],false);

// Run the real constructor against the on-chain verifier to obtain the exact immutable-patched
// vault runtime. Install only that simulated vault's code, initialization slots, and balance.
const constructorInput=concat(['0x'+guard.evm.bytecode.object,gi.encodeDeploy([owner.address,pubkey,V,args[1],args[2],args[3]])]);
const vaultRuntime=await call({from:owner.address,data:constructorInput});
assert.equal(getBytes(vaultRuntime).length,guard.evm.deployedBytecode.object.length/2);
const slot=name=>BigInt(guard.storageLayout.storage.find(x=>x.label===name).slot);
const entered=zeroPadValue(toBeHex(slot('entered')),32), one=zeroPadValue('0x01',32);
const allowed=keccak256(coder.encode(['address','uint256'],[recipient,slot('allowedRecipient')]));
const virtualVault={[expected]:{code:vaultRuntime,nonce:'0x1',balance:toQuantity(parseEther('0.05')),state:{[entered]:one,[allowed]:one}}};
const verifierField=await call({to:expected,data:gi.encodeFunctionData('verifier')},virtualVault);
assert.equal(gi.decodeFunctionResult('verifier',verifierField)[0],V);
const payment={recipient,amount:parseEther('0.008'),nonce:0,expiry:Number(BigInt(block.timestamp))+3600};
const signed=await signPayment({wallet:owner,pqSecretKey:keys.secretKey,chainId:4663,vault:expected,payment});
assert.equal(vi.decodeFunctionResult('verify',await call({to:V,data:vi.encodeFunctionData('verify',[signed.digest,signed.pqSignature,pubkey])}))[0],true);
const pay={from:deployer,to:expected,data:gi.encodeFunctionData('execute',[payment,signed.ecdsaSignature,signed.pqSignature])};
assert.equal(await call(pay,virtualVault),'0x');
const payGas=BigInt(await rpc('eth_estimateGas',[pay,tag,virtualVault]));
const damaged=getBytes(signed.pqSignature);damaged[0]^=1;
assert.equal(vi.decodeFunctionResult('verify',await call({to:V,data:vi.encodeFunctionData('verify',[signed.digest,damaged,pubkey])}))[0],false);
const bad={...pay,data:gi.encodeFunctionData('execute',[payment,signed.ecdsaSignature,damaged])};
await assert.rejects(call(bad,virtualVault),e=>String(e.data).includes(gi.getError('InvalidPQSignature').selector));
assert.equal((await rpc('eth_getBlockByNumber',[tag,false])).hash,block.hash);
const report={
 chainId:4663, rpc:endpoint, block:Number(BigInt(tag)), blockHash:block.hash, blockTime:new Date(Number(BigInt(block.timestamp))*1000).toISOString(),
 deployment:{transactionHash:hash,block:Number(BigInt(receipt.blockNumber)),canonicalReceipt:true,success:true,factory:F,verifier:V,initCodeMatchesCompiler:true,
   factoryRuntimeIncludingImmutableMatches:true,verifierRuntimeMatches:true,liveFactoryVerifierGetterMatches:true,
   feeEth:formatEther(BigInt(receipt.gasUsed)*BigInt(receipt.effectiveGasPrice))},
 simulatedVaultCreation:{method:'eth_call + eth_estimateGas against deployed factory, no overrides',predictedCreateAddressMatched:true,storedVaultCreated:false,
   recipientCount:1,gas:Number(creationGas),atGasPriceWei:String(gasPrice),estimatedFeeETH:formatEther(creationGas*gasPrice)},
 signedPayment:{method:'eth_call + eth_estimateGas; deployed verifier and only a temporary vault code, balance and storage override',
   amountETH:'0.008',gas:Number(payGas),atGasPriceWei:String(gasPrice),estimatedFeeETH:formatEther(payGas*gasPrice),actualFundsMoved:false,
   validSignatureAcceptedByLiveVerifier:true,alteredSignatureRejectedByLiveVerifier:true,vaultRejectedAlteredSignature:true}
};
fs.writeFileSync(path.join(root,'reports/mainnet-factory-readback.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
