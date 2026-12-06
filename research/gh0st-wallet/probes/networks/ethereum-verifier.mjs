// Produce a zero-value unsigned transaction for the canonical deterministic deployment proxy.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {getCreate2Address,keccak256,id,formatEther} from 'ethers';
const rpc=(method,params)=>{
  const json=JSON.parse(execFileSync('curl',['-fsS','--max-time','20','-H','Content-Type: application/json','--data',JSON.stringify({jsonrpc:'2.0',id:1,method,params}),'https://ethereum-rpc.publicnode.com']));
  if(json.error)throw Error(json.error.message);return json.result;
};
assert.equal(rpc('eth_chainId',[]),'0x1');
const proxy='0x4e59b44847b379578588920cA78FbF26c0B4956C';
const factoryRuntime='0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3';
assert.equal(rpc('eth_getCode',[proxy,'latest']),factoryRuntime);
const artifact=JSON.parse(readFileSync(new URL('../../../gh0st-guard/artifacts/compiled.json',import.meta.url))).contracts['contracts/SlhDsaSha2128s.sol'].SlhDsaSha2128s;
const runtime='0x'+artifact.evm.deployedBytecode.object,init='0x'+artifact.evm.bytecode.object;
assert.equal(keccak256(runtime),'0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700');
const salt=id('GH0ST Wallet SLH-DSA-SHA2-128s verifier v1');
const address=getCreate2Address(proxy,salt,keccak256(init));
const existing=rpc('eth_getCode',[address,'latest']);
const tx={to:proxy,value:'0x0',data:salt+init.slice(2)};
if(existing!=='0x')assert.equal(keccak256(existing),keccak256(runtime));
const gas=existing==='0x'?BigInt(rpc('eth_estimateGas',[tx])):0n;
const price=BigInt(rpc('eth_gasPrice',[]));
console.log(JSON.stringify({chainId:1,address,codeHash:keccak256(runtime),alreadyDeployed:existing!=='0x',quoteBlock:rpc('eth_blockNumber',[]),gas:String(gas),sampledFeeETH:formatEther(gas*price),unsignedDeployment:existing==='0x'?tx:null},null,2));
