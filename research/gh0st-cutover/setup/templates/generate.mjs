import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {keccak256} from 'ethers';
import solc820 from 'solc820';
import solc824 from 'solc824';
import solc830 from 'solc830';
import {normalizedOwnerMint} from '../owner-mint.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const template = readFileSync(path.join(root,'OwnerMint.sol'),'utf8');
const versions = {'5.0.2':'oz502','5.4.0':'oz540'};
const hashes = {};
for (const [oz,alias] of Object.entries(versions)) {
  for (const [version,compiler] of Object.entries({'0.8.20':solc820,'0.8.24':solc824,'0.8.30':solc830})) {
    for (const optimized of [false,true]) {
      // Each case compiles both supported base-class orders (different storage
      // layouts). Public vs external mint ABI entry points are covered by the
      // same normalized runtime when code generation makes them identical.
      const sources = {
        'OwnerMint.sol': {content:template},
        'OwnableFirst.sol': {content:template.replace('OwnerMint is ERC20, Ownable','OwnableFirst is Ownable, ERC20')}
      };
      const input = {language:'Solidity',sources,settings:{
        optimizer:{enabled:optimized,runs:200}, evmVersion:'shanghai',
        outputSelection:{'OwnerMint.sol':{'OwnerMint':['evm.deployedBytecode.object']},
          'OwnableFirst.sol':{'OwnableFirst':['evm.deployedBytecode.object']}}
      }};
      const result = JSON.parse(compiler.compile(JSON.stringify(input),{import(name){
        const prefix='@openzeppelin/contracts/';
        if (!name.startsWith(prefix) || name.includes('..')) return {error:'Unexpected import'};
        return {contents:readFileSync(path.join(root,'node_modules',alias,name.slice(prefix.length)),'utf8')};
      }}));
      const errors=(result.errors||[]).filter(x=>x.severity==='error');
      if (errors.length) throw Error(errors.map(x=>x.formattedMessage).join('\n'));
      for (const name of ['OwnerMint','OwnableFirst']) {
        const value='0x'+result.contracts[name+'.sol'][name].evm.deployedBytecode.object;
        const normalized=normalizedOwnerMint(value);
        if (!normalized) throw Error('Unexpected metadata for '+name);
        const hash=keccak256(normalized);
        (hashes[hash] ||= []).push({oz,compiler:version,optimized,bases:name==='OwnerMint'?'ERC20,Ownable':'Ownable,ERC20'});
      }
    }
  }
}
const output=new URL('../owner-mint-pins.json',import.meta.url);
writeFileSync(output,JSON.stringify({schema:1,evmVersion:'shanghai',hashes},null,2)+'\n');
console.log(Object.keys(hashes).length+' reviewed runtime fingerprints across '+Object.values(hashes).flat().length+' pinned builds.');
