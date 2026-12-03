// Use the exact compiler and settings pinned by the Cutover package.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import solc from 'solc';
import { keccak256 } from 'ethers';

const dir=fileURLToPath(new URL('./',import.meta.url));
const filenames=['contracts/ControlsController.sol','contracts/ControlsDemo.sol'];
const settings={
  optimizer:{enabled:true,runs:200}, viaIR:true, evmVersion:'shanghai',
  outputSelection:{'*':{'':['ast'],'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','storageLayout']}}
};
function encode(value) {return JSON.stringify(value,null,2)+'\n';}

export function compile() {
  const sources=Object.fromEntries(filenames.map(file=>[file,{content:readFileSync(path.join(dir,file),'utf8')}]));
  const out=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings})));
  const errors=(out.errors||[]).filter(e=>e.severity==='error');
  if(errors.length)throw Error(errors.map(e=>e.formattedMessage).join('\n'));
  const build={compiler:solc.version(),settings,contracts:out.contracts,
    warnings:(out.errors||[]).map(e=>e.formattedMessage),
    sourceSha256:Object.fromEntries(filenames.map(f=>[f,createHash('sha256').update(sources[f].content).digest('hex')]))};
  mkdirSync(path.join(dir,'artifacts'),{recursive:true});
  writeFileSync(path.join(dir,'artifacts/compiled.json'),encode(build));
  const declared=new Map();
  for(const file of filenames) for(const declaration of out.sources[file].ast.nodes) {
    for(const node of declaration.nodes||[]) if(node.nodeType==='VariableDeclaration'&&node.mutability==='immutable')
      declared.set(String(node.id),node.name);
  }
  const pins={};
  for(const file of filenames)for(const [name,contract] of Object.entries(build.contracts[file])) {
    if(!['ControlsController','ControlsProxy','ControlsTokenV1','ControlsTokenV2'].includes(name))continue;
    const runtime=contract.evm.deployedBytecode;
    const refs={};
    for(const [id,offsets] of Object.entries(runtime.immutableReferences||{})) {
      const varName=declared.get(id);
      if(!varName)throw Error('Missing immutable declaration');
      refs[varName]=offsets;
      for(const {start,length} of offsets)if(!/^0+$/.test(runtime.object.slice(start*2,(start+length)*2)))throw Error('Unexpected immutable template bytes');
    }
    pins[name]={bytes:runtime.object.length/2,maskedRuntimeKeccak:keccak256('0x'+runtime.object),immutableReferences:refs};
  }
  writeFileSync(path.join(dir,'runtime-pins.json'),encode(pins));
  return build;
}
if(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  const b=compile(); console.log(JSON.stringify({compiler:b.compiler,contractFiles:Object.keys(b.contracts),warnings:b.warnings}));
}
