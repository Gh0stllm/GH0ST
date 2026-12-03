import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { publishRoute } from '../../site-release/overlay.mjs';

const root = new URL('../', import.meta.url);
const [action, id, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0, 'Unexpected publication arguments.');

async function validate(get) {
  const bytes = get('proof.json');
  const proof = JSON.parse(bytes);
  assert.equal(proof.schemaVersion, 1);
  assert.equal(proof.chainId, 4663);
  if (proof.status === 'pending') {
    assert.deepEqual(proof, { schemaVersion: 1, chainId: 4663, status: 'pending' });
    return;
  }
  assert.equal(proof.status, 'verified');
  const report = await readFile(new URL('reports/mainnet-proof.json', root));
  assert(bytes.equals(report), 'Site proof must equal the verified mainnet report byte for byte.');
}

publishRoute({
  slug: 'cutover',
  label: 'Cutover',
  root,
  filenames: ['index.html', 'cutover.css', 'cutover.js', 'diagram.js', 'mark.svg', 'proof.json',
    'fonts/editorial.woff2', 'fonts/grotesk.woff2', 'fonts/mono.woff2', 'fonts/font-licenses.txt'],
  validate
}, action, id).catch(error => { console.error(error.message); process.exitCode = 1; });
