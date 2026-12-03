import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { publishRoute } from '../../site-release/overlay.mjs';

const root = new URL('../', import.meta.url);

async function validate(get) {
  const controlsBytes=get('controls-proof.json');
  const controls=JSON.parse(controlsBytes);
  if(controls.status==='pending') {
    assert.deepEqual(controls,{schemaVersion:1,suite:'cutover-controls',status:'pending',chainId:4663});
  } else {
    assert.equal(controls.status,'verified');
    assert.equal(controls.scope,'mainnet');
    assert.equal(controls.schemaVersion,1);
    assert.equal(controls.chainId,4663);
    assert.equal(controls.suite,'cutover-controls');
    assert(controlsBytes.equals(await readFile(new URL('controls/reports/mainnet-proof.json',root))),'Published controls evidence must match the checked mainnet report.');
  }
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

const profile = {
  slug: 'cutover',
  label: 'Cutover',
  root,
  filenames: ['index.html', 'cutover.css', 'cutover.js', 'diagram.js', 'mark.svg', 'proof.json',
    'authority.js', 'authority-ui.js', 'authority-code.js', 'authority-chain.js',
    'controls-ui.js', 'controls-read.js', 'controls-authority.js', 'controls-wallet.js', 'controls-proof.json', 'controls-licenses.txt',
    'setup.css', 'setup-ui.js', 'keys.html', 'setup-keys.css', 'setup-keys.js', 'setup-keys-worker.js', 'mint-enrollment.js',
    'fonts/editorial.woff2', 'fonts/grotesk.woff2', 'fonts/mono.woff2', 'fonts/font-licenses.txt'],
  validate
};

export const publishCutover = (action, id) => publishRoute(profile, action, id);
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [action, id, ...extra] = process.argv.slice(2);
  assert.equal(extra.length, 0, 'Unexpected publication arguments.');
  publishCutover(action, id).catch(error => { console.error(error.message); process.exitCode = 1; });
}
