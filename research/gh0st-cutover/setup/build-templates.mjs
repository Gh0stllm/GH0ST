// Reproduce only the two released constructors used by the browser setup wizard.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import solc from 'solc';
import {keccak256} from 'ethers';

assert.match(solc.version(),/^0\.8\.30\+commit\.73712a01/);
const result={};
for(const [mode,base,name] of [
  ['mint','../','CutoverMintController'],['controls','../controls/','ControlsController']
]){
  const file='contracts/'+name+'.sol';
  const source=readFileSync(new URL(base+file,import.meta.url),'utf8');
  const settings={optimizer:{enabled:true,runs:200},viaIR:true,evmVersion:'shanghai',
    outputSelection:{'*':{'':['ast'],'*':['evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences']}}};
  const out=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{[file]:{content:source}},settings})));
  assert(!out.errors?.some(x=>x.severity==='error'),'Controller compilation failed');
  const {bytecode,deployedBytecode:runtime}=out.contracts[file][name].evm;
  const vars=out.sources[file].ast.nodes.find(n=>n.name===name).nodes.filter(n=>n.mutability==='immutable');
  const refs=Object.fromEntries(vars.map(n=>[n.name,runtime.immutableReferences[n.id].map(({start,length})=>{
    assert.equal(length,32);assert.equal(runtime.object.slice(start*2,(start+32)*2),'0'.repeat(64));return start;
  })]));
  const release=JSON.parse(readFileSync(new URL(base+'artifacts/compiled.json',import.meta.url)));
  assert.equal(bytecode.object,release.contracts[file][name].evm.bytecode.object,'Constructor differs from released build');
  assert.equal(runtime.object,release.contracts[file][name].evm.deployedBytecode.object,'Runtime differs from released build');
  result[mode]={creation:'0x'+bytecode.object,bytes:runtime.object.length/2,maskedHash:keccak256('0x'+runtime.object),refs};
}
writeFileSync(new URL('templates.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
const {bytes,maskedHash,refs}=result.mint;
writeFileSync(new URL('mint-controller-pin.json',import.meta.url),JSON.stringify({bytes,maskedHash,refs},null,2)+'\n');
