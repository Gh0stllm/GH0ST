import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import { getBytes } from 'ethers';
import { compile, root } from '../scripts/compile.mjs';
import { localEvm, deploy } from './local.mjs';

const build = compile();
const vectorFile = fs.readFileSync(path.join(root, 'test/vectors/nist-slh-sha2-128s.json'));
const vectors = JSON.parse(vectorFile);
const report = {
  kind: 'isolated-local-EVM-NIST-reference-vector-tests',
  generatedAt: new Date().toISOString(), source: vectors.source,
  extractSha256: createHash('sha256').update(vectorFile).digest('hex'),
  sourceSha256: build.sourceSha256, compiler: build.compiler,
  certification: false, tests: [],
};
const env = await localEvm();
try {
  const verifier = (await deploy(build, 'VectorVerifier', env.sponsor)).contract;
  for (const group of vectors.testGroups) {
    assert.equal(group.parameterSet, 'SLH-DSA-SHA2-128s');
    for (const test of group.tests) {
      const message = getBytes('0x' + test.message);
      const pk = getBytes('0x' + test.pk);
      const signature = getBytes('0x' + test.signature);
      let noble, solidity;
      if (group.signatureInterface === 'external') {
        assert.equal(group.preHash, 'pure');
        const context = getBytes('0x' + test.context);
        noble = slh.verify(signature, message, pk, { context });
        solidity = await verifier.verifyExternal(message, context, signature, pk, { gasLimit: 8_000_000 });
      } else {
        assert.equal(group.signatureInterface, 'internal');
        noble = slh.internal.verify(signature, message, pk);
        solidity = await verifier.verifyInternal(message, signature, pk, { gasLimit: 8_000_000 });
      }
      assert.equal(noble, test.testPassed, `Noble disagrees with NIST tcId ${test.tcId}`);
      assert.equal(solidity, test.testPassed, `Solidity disagrees with NIST tcId ${test.tcId}`);
      const result = { group: group.tgId, tcId: test.tcId, interface: group.signatureInterface, expected: test.testPassed, noble, solidity, status: 'passed', reason: test.reason };
      report.tests.push(result);
      console.log(`PASS NIST ${group.tgId}/${test.tcId}: expected ${test.testPassed}, noble ${noble}, Solidity ${solidity}`);
    }
  }
  assert.equal(await verifier.verifyExternal('0x', new Uint8Array(256), '0x', new Uint8Array(32)), false);
  report.tests.push({ name: 'context over 255 bytes rejected', status: 'passed' });
  report.status = 'passed';
  report.passed = report.tests.length;
  report.nistCases = report.tests.filter(t => t.tcId !== undefined).length;
  fs.writeFileSync(path.join(root, 'reports/nist-vectors.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, passed: report.passed, nistCases: report.nistCases, report: 'reports/nist-vectors.json' }, null, 2));
} finally { await env.close(); }
