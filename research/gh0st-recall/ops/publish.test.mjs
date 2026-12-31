import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Exercise the additive publisher offline, including ambiguous writes and the
// interval between the final head check and the native production switch.
const siteId = '1460fb0c-b81d-4624-aac5-b78658310ce0';
const production = 'gh0st.fyi';
const helperDirectory = fileURLToPath(new URL('../../../output/gh0st-pentest-web/ops/', import.meta.url));
const digest = bytes => createHash('sha1').update(bytes).digest('hex');
const proof = JSON.stringify({ chainId: 4663, evidenceClass: 'mainnet_receipts', fixture: true });
const pending = JSON.stringify({ chainId: 4663, status: 'pending' });

function fakeNetlify(mode) {
  const pages = new Map();
  const deploys = new Map();
  let sequence = 0;
  let head;
  let posts = 0;
  let injected = false;
  function add(text) { const hash = digest(text); pages.set(hash, text); return hash; }
  function release(context, files, title) {
    const id = (++sequence).toString(16).padStart(24, '0');
    const when = new Date(Date.now() + sequence * 1000).toISOString();
    const deploy = { id, context, files, title, site_id: siteId, state: 'ready', updated_at: when,
      published_at: context === 'production' ? when : null, deploy_ssl_url: 'https://' + id + '--recall-test.netlify.app',
      function_schedules: [], available_functions: ['gl3-rpc','watcher-scans','live-stats'].map(n => ({ n, d: 'a'.repeat(64) })) };
    deploys.set(id, deploy);
    if (context === 'production') head = id;
    return deploy;
  }
  const files = Object.fromEntries(Array.from({ length: 101 }, (_, i) => ['/item-' + i, add('asset ' + i)]));
  files['/index.html'] = add('home');
  files['/recall/index.html'] = add('Recall page');
  files['/recall/proof.json'] = add(pending);
  add(proof);
  release('production', files, 'base');
  function competingRelease() {
    const files = { ...deploys.get(head).files, '/independent-update.txt': add('preserve me') };
    release('production', files, 'independent release');
  }
  const json = body => Response.json(body);
  return { get posts() { return posts; }, get headFiles() { return deploys.get(head).files; },
    fetch: async (input, init = {}) => {
      const url = new URL(input);
      const method = init.method || 'GET';
      const path = url.pathname;
      if (url.hostname !== 'api.netlify.com') {
        const id = url.hostname === production ? head : url.hostname.split('--')[0];
        if (path === '/recall') return new Response(null, { status: 301, headers: { location: '/recall/' } });
        const hash = deploys.get(id).files[path.endsWith('/') ? path + 'index.html' : path];
        return new Response(pages.get(hash) || '', { status: hash ? 200 : 404 });
      }
      if (path === '/api/v1/sites/' + siteId) return json({ id: siteId, custom_domain: production, account_slug: 'fixture', published_deploy: { id: head } });
      if (path === '/api/v1/sites/' + siteId + '/deploys') {
        if (method === 'GET') return json([...deploys.values()].reverse());
        const body = JSON.parse(init.body);
        if (!body.draft) {
          posts++;
          if (!injected && mode === 'uncertain') { injected = true; throw Error('Connection lost just after submission'); }
          if (!injected && mode === 'race') { injected = true; competingRelease(); }
        }
        const deployed = release(body.draft ? 'deploy-preview' : 'production', body.files, url.searchParams.get('title'));
        if (!body.draft && !injected && mode === 'accepted') { injected = true; throw Error('Production response lost'); }
        return json(deployed);
      }
      const parts = path.split('/');
      if (parts.at(-1) === 'restore' && method === 'POST') { head = parts.at(-2); return json(deploys.get(head)); }
      if (parts.at(-1) === 'files') return json(Object.entries(deploys.get(parts.at(-2)).files).map(([path, sha]) => ({ path, sha })));
      if (deploys.has(parts.at(-1))) return json(deploys.get(parts.at(-1)));
      throw Error('Unhandled request ' + method + ' ' + url);
    } };
}

for (const mode of ['repeat', 'race', 'accepted', 'uncertain']) {
  test(mode + ' proof publication', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'recall-release-test-'));
    const originalFetch = globalThis.fetch;
    const oldToken = process.env.NETLIFY_AUTH_TOKEN;
    const oldHelpers = process.env.GH0ST_PUBLISH_HELPERS;
    try {
      for (const name of ['ops', 'evidence', 'site']) await mkdir(join(folder, name));
      await copyFile(new URL('./publish.mjs', import.meta.url), join(folder, 'ops/publish.mjs'));
      await writeFile(join(folder, 'site/proof.json'), proof);
      await writeFile(join(folder, 'evidence/robinhood-mainnet.json'), proof);
      process.env.GH0ST_PUBLISH_HELPERS = oldHelpers || helperDirectory;
      process.env.NETLIFY_AUTH_TOKEN = 'offline-fixture';
      const remote = fakeNetlify(mode);
      globalThis.fetch = remote.fetch;
      const { publishVerifiedProof } = await import(pathToFileURL(join(folder, 'ops/publish.mjs')));
      if (mode === 'uncertain') {
        await assert.rejects(publishVerifiedProof, /Connection lost/);
        await assert.rejects(publishVerifiedProof, /earlier request/);
        assert.equal(remote.posts, 1);
        assert.equal(remote.headFiles['/recall/proof.json'], digest(pending));
      } else {
        await publishVerifiedProof();
        const posts = remote.posts;
        await publishVerifiedProof();
        assert.equal(remote.posts, posts);
        assert.equal(remote.headFiles['/recall/proof.json'], digest(proof));
        if (mode === 'race') assert.equal(remote.headFiles['/independent-update.txt'], digest('preserve me'));
        else assert.equal(remote.posts, 1);
      }
    } finally {
      globalThis.fetch = originalFetch;
      if (oldToken === undefined) delete process.env.NETLIFY_AUTH_TOKEN; else process.env.NETLIFY_AUTH_TOKEN = oldToken;
      if (oldHelpers === undefined) delete process.env.GH0ST_PUBLISH_HELPERS; else process.env.GH0ST_PUBLISH_HELPERS = oldHelpers;
      await rm(folder, { recursive: true, force: true });
    }
  });
}
