import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import solc from 'solc';
import {keccak256} from 'ethers';

export function compileWallet(name='GhostWallet') {
  assert.ok(name==='GhostWallet'||name==='GhostWalletV2'||name==='GhostWalletV4'||name==='GhostWalletV5');
  const source='contracts/'+name+'.sol';
  assert.match(solc.version(),/^0\.8\.30\+commit\.73712a01/);
  const input={language:'Solidity',sources:{[source]:{content:readFileSync(new URL('../'+source,import.meta.url),'utf8')}},
    settings:{viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:'shanghai',
      outputSelection:{'*':{'':['ast'],[name]:['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','storageLayout']}}}};
  if(name==='GhostWalletV4'||name==='GhostWalletV5'){
    input.sources['contracts/WalletTradingCore.sol']={content:readFileSync(new URL('../contracts/WalletTradingCore.sol',import.meta.url),'utf8')};
  }
  const out=JSON.parse(solc.compile(JSON.stringify(input)));
  const errors=(out.errors||[]).filter(e=>e.severity==='error');
  if(errors.length)throw Error(errors.map(e=>e.formattedMessage).join('\n'));
  const artifact=out.contracts[source][name];
  const refs=artifact.evm.deployedBytecode.immutableReferences;
  artifact.immutableRefs={};
  for(const variable of Object.values(out.sources).flatMap(s=>s.ast.nodes.flatMap(n=>n.nodes??[])).filter(n=>n.mutability==='immutable'&&refs[n.id])) {
    artifact.immutableRefs[variable.name]=refs[variable.id].map(({start,length})=>{
      assert.equal(length,32);
      assert.equal(artifact.evm.deployedBytecode.object.slice(start*2,(start+32)*2),'0'.repeat(64));
      return start;
    });
  }
  return artifact;
}
export function runtimePin(artifact) {
  const runtime='0x'+artifact.evm.deployedBytecode.object;
  return {runtimeBytes:(runtime.length-2)/2,maskedHash:keccak256(runtime),immutableRefs:artifact.immutableRefs,
    verifierCodeHash:'0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700'};
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const artifact=compileWallet();
  writeFileSync(new URL('./runtime.json',import.meta.url),JSON.stringify(runtimePin(artifact),null,2)+'\n');
}
