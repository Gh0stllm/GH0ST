import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual as equal } from 'node:util';
const helpers = resolve(process.env.GH0ST_PUBLISH_HELPERS || fileURLToPath(new URL('../../../output/gh0st-pentest-web/ops/', import.meta.url)));
const { check, domain, installed, session, site, siteId } = await import(pathToFileURL(join(helpers, 'netlify.mjs')));
const { baseState, filesOf, functionalMetadata, functionsOf, getDeploy, guardProduction, legacyBundle, noOtherRuntimes, portable, reviewURL } = await import(pathToFileURL(join(helpers, 'publish.mjs')));
const workspace = resolve(helpers, '../../..');
const releaseDir = fileURLToPath(new URL('../private/site-releases/', import.meta.url));
const siteDir = fileURLToPath(new URL('../site/', import.meta.url));
const prefix = '/guard/';
const settings = ['functions_region', 'functions_region_overrides', 'blobs_region', 'framework', 'entry_path'];
const samplePaths = ['/', '/forkroom/', '/live/', '/roadmap/', '/pentest/', '/recall/'];
const sha = (bytes, algorithm = 'sha256') => createHash(algorithm).update(bytes).digest('hex');
const idPattern = /^[0-9a-f]{24}$/;
const canonical = 'https://' + domain;

// Deploy only the reviewed public bundle. Keep keys, reports and operator journals outside site/.
async function assets() {
  async function walk(dir = '') {
    const out = [];
    for (const entry of await readdir(join(siteDir, dir), { withFileTypes: true })) {
      const name = dir + entry.name;
      check(/^[a-zA-Z0-9_./-]+$/.test(name) && !entry.name.startsWith('.'), 'Unexpected public asset name.');
      if (entry.isDirectory()) out.push(...await walk(name + '/'));
      else {
        check(entry.isFile() && /\.(html|css|js|mjs|woff2|txt|json|svg|wasm)$/.test(name), 'Unexpected asset ' + name);
        check(!name.endsWith('.json') || name === 'deployment.json', 'Unlisted JSON file.');
        const data = await readFile(join(siteDir, name));
        check(data.length && data.length < 2_000_000, 'Unexpected size at ' + name);
        out.push({ path: prefix + name, data, digest: sha(data, 'sha1') });
      }
    }
    return out;
  }
  const files = (await walk()).sort((a, b) => a.path.localeCompare(b.path));
  const expected = [
    'index.html', 'deployment.json', 'guard.css', 'guard.js', 'key-worker.js', 'mark.svg', 'library-licenses.txt',
    'fonts/editorial.woff2', 'fonts/grotesk.woff2', 'fonts/mono.woff2', 'fonts/font-licenses.txt',
  ];
  check(equal(files.map(f => f.path).sort(), expected.map(name => prefix + name).sort()), 'Public bundle differs from the release manifest.');
  const config = JSON.parse(files.find(f => f.path === prefix + 'deployment.json').data);
  check(config.chainId === 4663, 'Unexpected Guard network.');
  const fields = ['factory', 'verifier', 'factoryCodeHash', 'verifierCodeHash'];
  if (fields.some(name => config[name] != null)) {
    for (const name of fields) check((name.endsWith('Hash') ? /^0x[0-9a-fA-F]{64}$/ : /^0x[0-9a-fA-F]{40}$/).test(config[name]), 'Incomplete Guard deployment.');
    const receipt = JSON.parse(await readFile(new URL('../reports/mainnet-deployment.json', import.meta.url), 'utf8'));
    check(receipt.verified === true && receipt.chainId === 4663 && fields.every(f => receipt[f] === config[f]) &&
      Number.isSafeInteger(config.deploymentBlock) && config.deploymentBlock > 0 && config.deploymentBlock === receipt.deploymentBlock,
      'The public configuration must match the checked mainnet receipt.');
  }
  return files;
}

async function readReceipt(key) {
  try { return JSON.parse(await readFile(join(releaseDir, key + '.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function record(key, value) {
  await mkdir(releaseDir, { recursive: true, mode: 0o700 });
  const prior = await readReceipt(key);
  if (prior) { check(equal(prior, value), 'Release receipt differs for ' + key); return; }
  await writeFile(join(releaseDir, key + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}

function payload(base, additions, preview) {
  return {
    draft: preview, async: false,
    files: { ...base.files, ...Object.fromEntries(additions.map(a => [a.path, a.digest])) },
    functions: Object.fromEntries(Object.entries(base.functions).map(([name, f]) => [name, f.d])),
    functions_config: Object.fromEntries(Object.entries(base.functions).map(([name, f]) => [name, portable(f)])),
    function_schedules: base.schedules,
  };
}

// Netlify occasionally needs a new upload of an existing ZIP per deploy context.
// Repackage only the exact original inputs and require the existing production hash and length.
async function archiveFor(base, digest) {
  const expected = Object.values(base.functions).find(fn => fn.d === digest);
  check(expected, 'Unknown function digest.');
  if (['live-stats', 'gl3-rpc', 'watcher-scans'].includes(expected.n)) return (await legacyBundle(base)).get(digest);
  const { zipFunctions } = await import(installed('@netlify/zip-it-and-ship-it'));
  const temp = await mkdtemp(join(tmpdir(), 'guard-preserve-'));
  try {
    let candidates;
    if (expected.n === 'forkroom-workspace') {
      const root = join(workspace, 'sites/forkroom/.sites-checkout');
      candidates = [[root, join(root, 'netlify/functions')]];
    } else {
      check(expected.n === 'pentest', 'Cannot reproduce the existing function ' + expected.n);
      const inputs = join(workspace, 'output/.private-gh0st-pentest/web-release/bundle-inputs');
      candidates = (await readdir(inputs)).filter(name => /^[a-f0-9]{64}$/.test(name))
        .map(name => [join(inputs, name), join(inputs, name, 'functions')]);
    }
    for (const [root, sources] of candidates) {
      const [fn] = await zipFunctions(sources, temp, { basePath: root, repositoryRoot: root,
        config: { [expected.n]: { nodeVersion: '22.x', nodeBundler: 'esbuild' } } });
      const bytes = await readFile(fn.path);
      if (fn.name === expected.n && fn.runtimeVersion === expected.r && fn.invocationMode === expected.im &&
          sha(bytes) === digest && bytes.length === expected.s) {
        return { name: expected.n, bytes, runtime: expected.r, invocation: expected.im };
      }
    }
    throw Error('Original function bytes could not be matched for ' + expected.n);
  } finally { await rm(temp, { recursive: true, force: true }); }
}

async function put(api, route, bytes) {
  for (let attempt = 1; ; attempt++) {
    try { await api('PUT', route, bytes); await delay(500); return; }
    catch (error) {
      if (!error.message.endsWith(' returned 429') || attempt >= 4) throw error;
      await delay(11_000 * attempt);
    }
  }
}

async function finish(api, base, deploy, added, initial) {
  const deadline = Date.now() + 180_000;
  const sent = new Set();
  for (;;) {
    noOtherRuntimes(deploy);
    if (deploy.state === 'ready') return deploy;
    check(!['error', 'failed'].includes(deploy.state) && Date.now() < deadline, 'Deployment pending or failed at ' + deploy.id);
    const requested = initial || { files: deploy.required || [], functions: deploy.required_functions || [] };
    if (requested.files.length || requested.functions.length) {
      for (const digest of requested.files.filter(digest => !sent.has(digest))) {
        const match = added.find(a => a.digest === digest);
        check(match, 'An unexpected existing static file was requested.');
        await put(api, '/api/v1/deploys/' + deploy.id + '/files' + match.path, match.data);
        sent.add(digest);
      }
      for (const digest of requested.functions.filter(digest => !sent.has(digest))) {
        const f = await archiveFor(base, digest);
        const query = new URLSearchParams({ runtime: f.runtime });
        if (f.invocation) query.set('invocation_mode', f.invocation);
        await put(api, '/api/v1/deploys/' + deploy.id + '/functions/' + f.name + '?' + query, f.bytes);
        sent.add(digest);
      }
    }
    initial = null;
    await delay(1250);
    deploy = await getDeploy(api, deploy.id);
  }
}

async function checkBytes(origin, path, digest) {
  const response = await fetch(new URL(path, origin), { redirect: 'error', signal: AbortSignal.timeout(25_000) });
  check(response.ok && sha(Buffer.from(await response.arrayBuffer()), 'sha1') === digest, 'Served bytes differ at ' + path);
}

async function hosted(origin, base, added) {
  const entryPath = prefix + 'index.html';
  const entryDigest = added.find(a => a.path === entryPath)?.digest || base.files[entryPath];
  check(entryDigest, 'The Guard page is missing from the release.');
  const bare = await fetch(origin + '/guard', { redirect: 'manual', signal: AbortSignal.timeout(25_000) });
  if (bare.status === 200) {
    check(sha(Buffer.from(await bare.arrayBuffer()), 'sha1') === entryDigest, 'Bare Guard route returned another page.');
  } else {
    const location = bare.headers.get('location');
    await bare.body?.cancel();
    check([301, 302, 307, 308].includes(bare.status) && location && new URL(location, origin + '/guard').href === origin + prefix, 'Bare Guard route failed.');
  }
  await Promise.all([
    checkBytes(origin, prefix, entryDigest),
    ...added.filter(a => a.path !== entryPath).map(a => checkBytes(origin, a.path, a.digest)),
    ...samplePaths.filter(path => base.files[path + 'index.html']).map(path => checkBytes(origin, path, base.files[path + 'index.html'])),
  ]);
}

async function verify(api, deploy, base, additions, preview) {
  check(deploy.site_id === siteId && deploy.state === 'ready' && deploy.context === (preview ? 'deploy-preview' : 'production'), 'Unexpected publication state.');
  noOtherRuntimes(deploy);
  check(equal(await filesOf(api, deploy.id), payload(base, additions, preview).files), 'Full static file manifest differs.');
  check(equal(functionalMetadata(functionsOf(deploy)), functionalMetadata(base.functions)), 'Functional metadata, routes, or function code changed.');
  check(equal(deploy.function_schedules || [], base.schedules), 'Function schedules changed.');
  for (const key of preview ? settings : [...settings, 'database_branch_id']) {
    check(equal(deploy[key], base.deploy[key]), 'Deployment setting changed: ' + key);
  }
  await hosted(reviewURL(deploy), base, additions);
}

async function recentDeploys(api) {
  const { body } = await api('GET', '/api/v1/sites/' + siteId + '/deploys?per_page=100');
  check(Array.isArray(body) && body.every(d => d.site_id === siteId), 'Unexpected deployment history.');
  return body;
}

async function begin(api, base, added, preview, fingerprint) {
  const label = preview ? 'preview' : 'production';
  const key = label + '-' + fingerprint;
  const title = 'GH0ST Guard ' + label + ' ' + fingerprint;
  const existing = await readReceipt(key);
  if (existing) return { deploy: await getDeploy(api, existing.id), requested: existing.requested };
  const intent = await readReceipt(key + '-intent');
  let deploy;
  if (intent) {
    const matches = (await recentDeploys(api)).filter(d => d.title === title);
    check(matches.length === 1, 'Review the earlier request before retrying ' + title);
    deploy = await getDeploy(api, matches[0].id);
  } else {
    const history = preview ? [] : await recentDeploys(api);
    check(!history.some(d => d.context === 'production' && !['ready','error','failed','canceled','skipped'].includes(d.state) &&
      Date.parse(d.updated_at) > Date.now() - 15 * 60_000), 'Another production deploy is in progress.');
    check((await site(api)).head === base.id, 'Production advanced during release preparation.');
    await record(key + '-intent', { base: base.id, title, 
      ...(preview ? {} : { publishedBefore: Object.fromEntries(history.filter(d => d.published_at).map(d => [d.id, d.published_at])) }) });
    ({ body: deploy } = await api('POST', '/api/v1/sites/' + siteId + '/deploys?title=' + encodeURIComponent(title), payload(base, added, preview)));
  }
  check(deploy.site_id === siteId && idPattern.test(deploy.id) && deploy.id !== base.id &&
    deploy.context === (preview ? 'deploy-preview' : 'production'), 'Unexpected deployment identity.');
  const requested = { files: deploy.required || [], functions: deploy.required_functions || [] };
  await record(key, { id: deploy.id, requested });
  return { deploy, requested };
}

async function run(action, id) {
  if (action === 'inspect' && !id) {
    const api = await session();
    const { head } = await site(api);
    const base = await baseState(api, head);
    console.log(JSON.stringify({ base: head, domain, context: base.context, files: Object.keys(base.files).length,
      functions: Object.keys(base.functions), guard: Object.keys(base.files).filter(path => path.startsWith(prefix)) }));
    return;
  }
  check(['preview', 'publish'].includes(action) && idPattern.test(id),
    'Use preview <current-production-id> or publish <verified-preview-id>.');
  const preview = action === 'preview';
  const api = await session();
  const reviewed = preview ? null : await readReceipt('review-' + id);
  if (!preview) check(reviewed?.id === id && reviewed.siteId === siteId, 'Verified preview receipt required.');
  const [base, added] = await Promise.all([baseState(api, preview ? id : reviewed.base), assets()]);
  check(base.context === 'production' && !base.deploy.locked && !base.deploy.branch && !base.deploy.framework &&
    !base.deploy.entry_path && !base.deploy.database_migrations?.files?.length, 'Unsupported production configuration.');
  const fingerprint = sha(JSON.stringify([base.id, added.map(a => [a.path, a.digest])])).slice(0, 24);
  const changed = added.filter(a => base.files[a.path] !== a.digest).map(a => a.path);
  check(changed.length, 'These exact Guard files are already live.');
  if (!preview) {
    check(fingerprint === reviewed.fingerprint, 'The source changed after preview.');
    await verify(api, await getDeploy(api, id), base, added, true);
  }
  const { deploy, requested } = await begin(api, base, added, preview, fingerprint);
  console.log(JSON.stringify({ action, base: base.id, deploy: deploy.id, requiredFiles: requested.files.length, requiredFunctions: requested.functions.length }));
  let rollback = base;
  try {
    check([base.id, deploy.id].includes((await site(api)).head), 'Production advanced while staging.');
    let ready;
    try { ready = await finish(api, base, deploy, added, requested); }
    catch (error) {
      // An interrupted response can race final deduplication. Accept only this verified ready ID.
      if (!error.message.endsWith(' returned 422')) throw error;
      ready = await getDeploy(api, deploy.id);
      check(ready.state === 'ready', 'Uploads unresolved at ' + deploy.id);
    }
    if (!preview) {
      const intent = await readReceipt('production-' + fingerprint + '-intent');
      if (intent?.publishedBefore) {
        // Detect a competing publication between the last head read and Netlify's
        // native production switch. Restore its exact release if ours overtook it.
        const overtaken = (await recentDeploys(api)).filter(d => d.id !== ready.id && d.id !== base.id &&
          d.published_at && d.published_at !== intent.publishedBefore[d.id] &&
          Date.parse(d.published_at) <= Date.parse(ready.published_at)).sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
        if (overtaken.length) {
          rollback = { id: overtaken[0].id };
          throw Error('Concurrent publication detected. Restage on the newer production site.');
        }
      }
    }
    await verify(api, ready, base, added, preview);
    if (!preview) await hosted(canonical, base, added);
    check((await site(api)).head === (preview ? base.id : deploy.id), 'Unexpected live deployment after verification.');
    const result = { id: deploy.id, base: base.id, siteId, fingerprint, changed, originalFiles: Object.keys(base.files).length,
      verifiedFiles: Object.keys(payload(base, added, preview).files).length, functions: Object.keys(base.functions).sort(), url: (preview ? reviewURL(ready) : canonical) + prefix };
    if (!preview) result.previewId = id;
    await record((preview ? 'review-' : 'live-') + deploy.id, result);
    console.log(JSON.stringify(result));
    return result;
  } catch (error) { await guardProduction(api, rollback, [deploy.id]); throw error; }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [action, id, ...extra] = process.argv.slice(2);
  check(!extra.length, 'Unexpected publication arguments.');
  run(action, id).catch(error => { console.error(error.message); process.exitCode = 1; });
}
