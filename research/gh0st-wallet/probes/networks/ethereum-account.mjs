// Compile an Ethereum candidate from the shipping V5 policy. No transaction submission.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import solc from 'solc';
import {keccak256} from 'ethers';
const {bindings}=JSON.parse(readFileSync(new URL('./ethereum.json',import.meta.url)));
const read=name=>readFileSync(new URL('../../contracts/'+name+'.sol',import.meta.url),'utf8');
function substitute(source,from,to,count=1){
  assert.equal(source.split(from).length-1,count,'Source no longer matches pinned substitution: '+from);
  return source.replaceAll(from,to);
}
let core=substitute(read('WalletTradingCore'),'block.chainid != 4663','block.chainid != 1',3);
core=substitute(core,'0xCaf681a66D020601342297493863E78C959E5cb2',bindings.swapRouter.address);
core=substitute(core,'0x6f36c378e272c6324c48f045182bcb54bd8ad654cf9ebd42e8893d52c4cb25dc',bindings.swapRouter.codeHash);
let policy=substitute(read('GhostWalletV5'),'block.chainid!=4663','block.chainid!=1');
for(const [old,value] of [
  ['0x8876789976dEcBfCbBbe364623C63652db8C0904',bindings.oldRouter.address],
  ['0x204FAca1764B154221e35c0d20aBb3c525710498',bindings.newRouter.address],
  ['0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73',bindings.weth.address],
  ['0x2ce6aaaf9f4151f5e1cbf774668772f17f532ae11b15e9284fd0a072a8b0fbde',bindings.oldRouter.codeHash],
  ['0x76b92a5bba2dd32019a64eb421f1750e78c6ba044dbfa6840b722eb5ac63d296',bindings.newRouter.codeHash],
  ['0x5208783f52488f7d3493e5e38311ab707c1d75457fe472a19b0b4d57d66a7fca',bindings.permit2.codeHash],
])policy=substitute(policy,old,value);
const output=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{
  'contracts/WalletTradingCore.sol':{content:core},'contracts/GhostWalletV5.sol':{content:policy}},
  settings:{viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:'shanghai',outputSelection:{'*':{'':['ast'],'GhostWalletV5':['evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','abi']}}}})));
for(const issue of output.errors??[])assert.notEqual(issue.severity,'error',issue.formattedMessage);
export const contract=output.contracts['contracts/GhostWalletV5.sol'].GhostWalletV5;
assert.ok(contract.evm.deployedBytecode.object.length/2<=24576);
console.log(JSON.stringify({chainId:1,creationHash:keccak256('0x'+contract.evm.bytecode.object),runtimeBytes:contract.evm.deployedBytecode.object.length/2}));
if(process.argv.includes('--simulate')){
  const {default:ganache}=await import('ganache');
  const {BrowserProvider,ContractFactory,ZeroHash,ZeroAddress,hexlify,getBytes}=await import('ethers');
  const {slh_dsa_sha2_128s:slh}=await import('@noble/post-quantum/slh-dsa.js');
  const network=ganache.provider({chain:{chainId:1,hardfork:'shanghai'},logging:{quiet:true}});
  try{
    const provider=new BrowserProvider(network,undefined,{cacheTimeout:-1});provider.pollingInterval=20;
    const signer=await provider.getSigner(), recipient=await (await provider.getSigner(1)).getAddress();
    const verifier=JSON.parse(readFileSync(new URL('../../../gh0st-guard/artifacts/compiled.json',import.meta.url))).contracts['contracts/SlhDsaSha2128s.sol'].SlhDsaSha2128s;
    const deployed=await new ContractFactory(verifier.abi,verifier.evm.bytecode.object,signer).deploy();
    await deployed.waitForDeployment();
    const keys=slh.keygen();
    const account=await new ContractFactory(contract.abi,contract.evm.bytecode.object,signer).deploy(await deployed.getAddress(),hexlify(keys.publicKey),ZeroHash,0,[]);
    await account.waitForDeployment();
    await(await signer.sendTransaction({to:await account.getAddress(),value:1000n})).wait();
    const p={token:ZeroAddress,recipient,amount:25n,nonce:0n,expiry:(await provider.getBlock('latest')).timestamp+600};
    const sig=slh.sign(getBytes(await account.paymentDigest(p)),keys.secretKey);
    const before=await provider.getBalance(recipient);
    await(await account.executePayment(p,sig)).wait();
    assert.equal(await provider.getBalance(recipient),before+25n);
    await assert.rejects(account.executePayment.staticCall(p,sig));
    console.log(JSON.stringify({scope:'isolated EVM with chain ID 1',nativePayment:true,duplicateRejected:true,verifierDeploymentGas:String((await deployed.deploymentTransaction().wait()).gasUsed),networkTransactions:0}));
  }finally{await network.disconnect();}
}

if(process.argv.includes('--android')){
  const refs=contract.evm.deployedBytecode.immutableReferences;
  const variables=Object.values(output.sources).flatMap(s=>s.ast.nodes.flatMap(n=>n.nodes??[]));
  const names={verifier:'VERIFIER',pqPublicKey:'PRIMARY',secondPublicKey:'SECOND',nativeCosignThreshold:'THRESHOLD'};
  const offsets=Object.entries(names).map(([field,label])=>{
    const decl=variables.find(v=>v.name===field&&v.mutability==='immutable');
    return '    static final int[] '+label+'_OFFSETS={'+refs[decl.id].map(r=>r.start).join(',')+'};';
  });
  const chunks=contract.evm.bytecode.object.match(/.{1,110}/g);
  const lines=['package fyi.gh0st.wallet;','// Generated by ethereum-account.mjs --android.','final class EthereumCreationV5 {','    static final String CODE="0x"',...chunks.map((c,i)=>'        +"'+c+'"'+(i===chunks.length-1?';':'')),'    static final int RUNTIME_BYTES='+contract.evm.deployedBytecode.object.length/2+';','    static final String RUNTIME_HASH="'+keccak256('0x'+contract.evm.deployedBytecode.object)+'";',...offsets,'}'];
  writeFileSync(new URL('../../android/app/src/main/java/fyi/gh0st/wallet/EthereumCreationV5.java',import.meta.url),lines.join('\n')+'\n');
}
