import {readFileSync} from 'node:fs';
import compiler from 'solc824';

// This fixture is deliberately named differently from the reviewed template;
// its constructor also creates a supply. Its deployed permission model matches.
export function projectToken(extraOperation='') {
  const source=`// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
contract Orchard is ERC20, Ownable {
    constructor(address firstOwner) ERC20("Orchard", "TREE") Ownable(firstOwner) {
        _mint(firstOwner, 1000 ether);
    }
    function mint(address recipient, uint256 amount) public onlyOwner { _mint(recipient, amount); }
    ${extraOperation}
}`;
  const input={language:'Solidity',sources:{'Orchard.sol':{content:source}},settings:{
    evmVersion:'shanghai',optimizer:{enabled:true,runs:200},
    outputSelection:{'Orchard.sol':{'Orchard':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}
  }};
  const output=JSON.parse(compiler.compile(JSON.stringify(input),{import(name){
    const base='@openzeppelin/contracts/';
    if (!name.startsWith(base)||name.includes('..')) return {error:'Unknown import'};
    return {contents:readFileSync(new URL('./node_modules/oz502/'+name.slice(base.length),import.meta.url),'utf8')};
  }}));
  const errors=(output.errors||[]).filter(item=>item.severity==='error');
  if(errors.length) throw Error(errors.map(item=>item.formattedMessage).join('\n'));
  return output.contracts['Orchard.sol'].Orchard;
}
