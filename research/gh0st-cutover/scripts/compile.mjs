import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import solc from 'solc';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function compile() {
  const sources = {};
  for (const dir of ['contracts', 'test']) {
    for (const file of fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.sol')).sort()) {
      sources[`${dir}/${file}`] = { content: fs.readFileSync(path.join(root, dir, file), 'utf8') };
    }
  }
  const settings = {
    optimizer: { enabled: true, runs: 200 },
    viaIR: true,
    evmVersion: 'shanghai',
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences', 'storageLayout'] } },
  };
  const output = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources, settings })));
  const errors = (output.errors || []).filter(e => e.severity === 'error');
  if (errors.length) throw new Error(errors.map(e => e.formattedMessage).join('\n'));
  const artifacts = {
    compiler: solc.version(), settings,
    sourceSha256: Object.fromEntries(Object.entries(sources).map(([file, source]) =>
      [file, createHash('sha256').update(source.content).digest('hex')])),
    warnings: (output.errors || []).map(e => e.formattedMessage),
    contracts: output.contracts,
  };
  fs.mkdirSync(path.join(root, 'artifacts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'artifacts/compiled.json'), JSON.stringify(artifacts, null, 2) + '\n');
  return artifacts;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const build = compile();
  console.log(JSON.stringify({ compiler: build.compiler, contracts: Object.entries(build.contracts).flatMap(([file, cs]) => Object.entries(cs).map(([name, c]) => ({ file, name, runtimeBytes: c.evm.deployedBytecode.object.length / 2 }))), warnings: build.warnings }, null, 2));
}
