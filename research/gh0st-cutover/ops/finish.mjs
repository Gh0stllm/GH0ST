// After the authorized run, publish only a report that a second read-only public verifier accepts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rename, watch, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { publishCutover } from './publish.mjs';

const at = relative => new URL(relative, new URL('../', import.meta.url));
const canonical = 'https://gh0st.fyi/cutover/';
async function readProof(wait) {
  const file = at('reports/mainnet-proof.json');
  if (!wait) return readFile(file);
  const controller = new AbortController();
  const changes = watch(at('reports/'), { signal: controller.signal });
  try {
    // Arm the watcher before reading, so an atomic rename in between is observed.
    let change = changes.next();
    change.catch(() => {});
    while (true) {
      try { return await readFile(file); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      const event = await change;
      if (event.done) throw new Error('Receipt directory watcher closed unexpectedly.');
      change = changes.next();
      change.catch(() => {});
    }
  } finally { controller.abort(); }
}
try {
  const args = process.argv.slice(2);
  assert(args.length === 0 || (args.length === 1 && args[0] === '--wait'), 'Use --wait to await a signed mainnet run.');
  const bytes = await readProof(args.length === 1);
  const proof = JSON.parse(bytes);
  assert.equal(proof.status, 'verified');
  assert.equal(proof.chainId, 4663);
  execFileSync(process.execPath, [fileURLToPath(at('scripts/verify-public.mjs'))], { stdio: 'inherit' });
  assert(bytes.equals(await readFile(at('reports/mainnet-proof.json'))), 'The proof changed during verification.');
  // A temporary file sits outside the public asset tree until it is complete.
  const tmp = at('reports/' + randomUUID() + '.tmp');
  await writeFile(tmp, bytes, { flag: 'wx' });
  await rename(tmp, at('site/proof.json'));
  const existing = await fetch(canonical + 'proof.json', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (existing.ok && Buffer.from(await existing.arrayBuffer()).equals(bytes)) {
    console.log('Identical verified proof already served at ' + canonical);
  } else {
    const { base } = await publishCutover('inspect');
    const preview = await publishCutover('preview', base);
    const live = await publishCutover('publish', preview.id);
    assert.equal(live.url, canonical);
    await writeFile(at('reports/site-release.json'), JSON.stringify({
      url: canonical, productionDeploy: live.id, previewDeploy: preview.id,
      verifiedAssets: live.changed, manifestSize: live.verifiedFiles, dualMint: proof.transactions.find(tx => tx.id === 'dual').hash
    }, null, 2) + '\n');
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
