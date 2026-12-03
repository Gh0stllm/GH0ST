import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { keccak256 } from 'ethers';
import { compile } from '../scripts/compile.mjs';
import { classifyRuntime, CUTOVER_CONTROLLER_TOKEN } from '../site/authority-code.js';

const proof = JSON.parse(await readFile(new URL('../reports/mainnet-proof.json', import.meta.url)));
const fixture = (await readFile(new URL('pons-gh0st-runtime.hex', import.meta.url), 'utf8')).trim();
const { contracts } = compile();
const runtime = name => contracts['contracts/' + name + '.sol'][name].evm.deployedBytecode;
const encode = bytes => '0x' + bytes.toString('hex');

test('the directly compiled demo and its actual controller match the mainnet evidence', async () => {
  const token = '0x' + runtime('CutoverDemoToken').object;
  assert.equal(keccak256(token), proof.tokenCodeHash);
  assert.equal((await classifyRuntime(token)).kind, 'cutover-token');
  assert.equal(CUTOVER_CONTROLLER_TOKEN, proof.token);
  const controller = runtime('CutoverMintController');
  const code = Buffer.from(controller.object, 'hex');
  // The compiler's AST identifiers follow the declaration order in CutoverMintController.
  const values = [proof.token, proof.oldWallet, proof.pqPublicKey, proof.verifier];
  const ids = Object.keys(controller.immutableReferences).sort((a, b) => Number(a) - Number(b));
  assert.equal(ids.length, values.length);
  for (const [i, id] of ids.entries()) {
    for (const { start, length } of controller.immutableReferences[id]) {
      assert.equal(length, 32);
      Buffer.from(values[i].slice(2).padStart(64, '0'), 'hex').copy(code, start);
    }
  }
  assert.equal(keccak256(code), proof.controllerCodeHash);
  assert.equal((await classifyRuntime(encode(code))).kind, 'cutover-controller');
  code[controller.immutableReferences[ids[2]][0].start] ^= 1;
  assert.equal((await classifyRuntime(encode(code))).kind, 'unknown');
});

test('Pons source classification accepts the platform token and deployment-specific addresses', async () => {
  // Raw mainnet eth_getCode for $GH0ST, block 128938037 (0x7af7035).
  assert.equal(keccak256(fixture), '0x7c38fa1b069b5e677034bab6219dd2f519f219f7637910131d9a0f58a05ae164');
  const actual = await classifyRuntime(fixture);
  assert.equal(actual.kind, 'fixed-supply-token');
  assert.equal(actual.match, 'verified-template');
  const sibling = Buffer.from(fixture.slice(2), 'hex');
  for (const offset of [379, 529, 1094, 1357]) sibling.fill(0x19, offset + 12, offset + 32);
  const other = await classifyRuntime(encode(sibling));
  assert.equal(other.kind, actual.kind);
  assert.notEqual(other.runtimeSha256, actual.runtimeSha256);
});

test('changes outside reviewed constants or invalid encodings keep the result unknown', async () => {
  const original = Buffer.from(fixture.slice(2), 'hex');
  for (const offset of [0, 378, 379, 529 + 12, original.length - 1]) {
    const changed = Buffer.from(original);
    changed[offset] ^= 1;
    assert.equal((await classifyRuntime(encode(changed))).kind, 'unknown', 'byte ' + offset);
  }
  const zeroAddress = Buffer.from(original);
  zeroAddress.fill(0, 1094, 1126);
  assert.equal((await classifyRuntime(encode(zeroAddress))).kind, 'unknown');
  assert.equal((await classifyRuntime(fixture + '00')).kind, 'unknown');
  assert.equal((await classifyRuntime('0x6340c10f19639f2df0fe')).kind, 'unknown');
  assert.equal((await classifyRuntime('0x')).kind, 'empty');
  for (const bad of [null, '', '0x0', '0xzz']) await assert.rejects(classifyRuntime(bad), TypeError);
});
