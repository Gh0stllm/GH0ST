'use strict';

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const solc = require('solc');

function compile() {
  const compilerVersion = solc.version();
  if (!compilerVersion.startsWith('0.8.30+')) {
    throw new Error('GH0ST Recall requires solc 0.8.30.');
  }
  const contractName = 'GH0STRecall';
  const sourceName = 'contracts/GH0STRecall.sol';
  const source = readFileSync(resolve(__dirname, '..', sourceName), 'utf8');
  const evmVersion = 'paris';
  const optimizer = { enabled: true, runs: 200 };
  const input = {
    language: 'Solidity',
    sources: { [sourceName]: { content: source } },
    settings: {
      evmVersion,
      optimizer,
      outputSelection: { '*': { '*': [
        'abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences',
      ] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors || []).filter(message => message.severity === 'error');
  if (errors.length) throw new Error(errors.map(message => message.formattedMessage).join('\n'));
  const { abi, evm } = output.contracts[sourceName][contractName];
  return {
    contractName,
    compilerVersion,
    evmVersion,
    optimizer,
    sourceSHA256: createHash('sha256').update(source).digest('hex'),
    abi,
    bytecode: '0x' + evm.bytecode.object,
    deployedBytecode: '0x' + evm.deployedBytecode.object,
    immutableReferences: evm.deployedBytecode.immutableReferences,
  };
}

module.exports = { compile };
if (require.main === module) console.log(JSON.stringify(compile(), null, 2));
