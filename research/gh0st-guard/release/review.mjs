import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import fs from 'node:fs';
import {createServer} from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {Transaction} from 'ethers';
import {getRpc, privateDir, quote, signed, preflight, reconcile, keystore} from './policy.mjs';

const require = createRequire(import.meta.url);
const publicBundle = path.resolve(path.dirname(require.resolve('ethers')), '../dist/ethers.umd.min.js');
const journalFile = path.join(privateDir, 'signed.json');
const planFile = path.join(privateDir, 'last-review.json');
const readFile = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const exists = () => fs.existsSync(journalFile);
const pretty = value => JSON.stringify(value, null, 2);
const display = ({unsigned, ...publicFields}) => publicFields;
const info = value => console.log(pretty(value));

function privateState() {
  fs.mkdirSync(privateDir, {recursive:true,mode:0o700});
  const st = fs.lstatSync(privateDir);
  assert(st.isDirectory() && !(st.mode & 0o077) && st.uid === process.getuid(), 'Private journal permissions must be 0700.');
}
function save(file, body, once) {
  const tmp = path.join(privateDir, randomUUID() + '.tmp');
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, pretty(body) + '\n');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try {
    if (once) fs.linkSync(tmp, file);
    else fs.renameSync(tmp, file);
  } finally { if(fs.existsSync(tmp)) fs.unlinkSync(tmp); }
  const dir = fs.openSync(privateDir, 'r');
  try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
}
async function status(rpc) {
  if (exists()) return reconcile(rpc, readFile(journalFile));
  return {state:'ready'};
}
function page(p) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GH0ST Guard · Mainnet deployment</title><style>
:root{color-scheme:dark;background:#121211;color:#efeee8;font:16px/1.45 system-ui,sans-serif}
main{max-width:39rem;margin:2.5rem auto;padding:1rem}h1{font-weight:600;letter-spacing:-.045em;line-height:1.06;font-size:clamp(2.2rem,7vw,3.4rem)}
small,dt{color:#bbb8ad}dl{padding:1rem 0;border-block:1px solid #434238}dt{margin-top:.6rem}dd{margin:.15rem 0 .7rem;overflow-wrap:anywhere}
code{color:#f4d49e}input,button{border:1px solid #676458;border-radius:.35rem;font:inherit;padding:.7rem .85rem}
input{color:#fff;background:#26251e;max-width:100%;box-sizing:border-box}button{background:#efcd93;color:#171512;cursor:pointer}button:disabled{opacity:.6}
label{display:block;margin:.8rem 0 .35rem}.controls{display:flex;gap:.6rem;flex-wrap:wrap}#message{overflow-wrap:anywhere}summary{cursor:pointer}
</style></head><body><main><small>GH0ST Guard · Robinhood mainnet · 4663</small><h1>Deploy the public vault factory</h1>
<p>One transaction publishes the factory and its signature verifier. Anyone can then create a separate ETH vault with their own keys, recipients and limits.</p>
<dl><dt>Deployment wallet</dt><dd><code id="owner">${p.owner}</code></dd><dt>ETH transferred</dt><dd>0 ETH</dd>
<dt>Estimated network fee</dt><dd>${p.estimatedEth} ETH · ${Number(p.gasEstimate).toLocaleString('en-US')} gas</dd>
<dt>Maximum debit including gas</dt><dd><strong><span id="max">${p.maxEth}</span> ETH</strong></dd>
<dt>Expected factory address</dt><dd><code id="factory">${p.factory}</code></dd>
<dt>Expected verifier address</dt><dd><code>${p.verifier}</code></dd></dl>
<details><summary>Transaction details</summary><dl><dt>Wallet nonce</dt><dd>${p.nonce}</dd><dt>Gas limit</dt><dd>${p.gasLimit}</dd><dt>Maximum fee per gas</dt>
<dd>${p.maxFeePerGasWei} wei · 0 priority fee</dd><dt>Quoted at block</dt><dd>${p.quotedBlock}</dd><dt>Factory creation code hash</dt>
<dd><code id="build">${p.initCodeHash}</code></dd><dt>Unsigned transaction hash</dt><dd><code id="intent">${Transaction.from(p.unsigned).unsignedHash}</code></dd></dl></details>
<p>The wallet unlocks on this computer. The server receives only the signed deployment transaction.</p><form id="form" autocomplete="off">
<label for="password">Encrypted wallet password</label><div class="controls"><input id="password" type="password" autocomplete="off" required>
<button id="sign" type="submit">Sign and deploy</button></div></form><p id="message" role="status" aria-live="polite">Waiting for your signature.</p>
</main><script src="ethers.js"></script><script src="review.js"></script></body></html>`;
}
async function serve(rpc, plan) {
  // Fail early if the operator keystore cannot be used; plaintext keys are never loaded by this process.
  keystore();
  const prefix = '/' + randomBytes(32).toString('hex') + '/';
  let host, origin, submitting = false;
  const {unsignedHash} = Transaction.from(plan.unsigned);
  const current = () => !exists() && Transaction.from(readFile(planFile).unsigned).unsignedHash === unsignedHash;
  const server = createServer(async (req, res) => {
    const send = (status, body, type='application/json') => {
      res.writeHead(status, {'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
        'X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"});
      res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
    };
    try {
      if (!['127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) || req.headers.host !== host || !req.url.startsWith(prefix)) return send(404,{error:'Unknown local review.'});
      const route=req.url.slice(prefix.length);
      if (req.method === 'GET') {
        if (route === '') return send(200,page(plan),'text/html; charset=utf-8');
        if (route === 'ethers.js') return send(200,fs.readFileSync(publicBundle),'text/javascript');
        if (route === 'review.js') return send(200,fs.readFileSync(new URL('review.js',import.meta.url)),'text/javascript');
        if (route === 'status') return send(200,await status(rpc));
        if (route === 'plan' || route === 'keystore') {
          assert(current(), 'This review was superseded or signed. Check the status.');
          if (route === 'plan') return send(200,plan);
          if (req.headers['sec-fetch-site'] !== 'same-origin' || req.headers['sec-fetch-dest'] !== 'empty') return send(403,{error:'Use the local wallet page.'});
          await preflight(rpc,plan);
          return send(200,keystore());
        }
      }
      if (req.method !== 'POST' || route !== 'submit' || req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') return send(403,{error:'Use the local wallet page.'});
      if (!current() || submitting) return send(409,{error:'A deployment is already being processed or the review changed.'});
      const chunks=[]; let n=0;
      for await(const chunk of req) { if ((n+=chunk.length)>50000) return send(413,{error:'Message too large.'}); chunks.push(chunk); }
      const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      assert(Object.keys(body).length === 1 && typeof body.raw === 'string' && /^0x[\da-f]+$/i.test(body.raw), 'Expected one signed transaction.');
      const tx=signed(body.raw,plan);
      if (!current() || submitting) return send(409,{error:'This review was already processed.'});
      submitting = true;
      try {
        await preflight(rpc,plan);
        assert(current(), 'A newer wallet review is active.');
        save(journalFile,{hash:tx.hash, raw:body.raw, plan},true);
        const hash=await rpc('eth_sendRawTransaction',[body.raw]);
        assert.equal(hash.toLowerCase(),tx.hash.toLowerCase(),'The RPC returned a different hash. Reconcile first.');
        return send(202,{transactionHash:tx.hash});
      } finally { submitting = false; }
    } catch(e) {
      if(!res.headersSent) send(400,{error:e instanceof assert.AssertionError ? String(e.message).split('\n')[0].slice(0,180) : 'Unable to complete this step. Check the recorded deployment status before trying again.'});
    }
  });
  server.requestTimeout=30000; server.headersTimeout=10000;
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',()=>{host='127.0.0.1:'+server.address().port;origin='http://'+host;ok();});});
  console.log('Wallet review:',origin+prefix);
}
async function main() {
  const mode = process.argv[2] || 'status';
  assert(['review','status','quote','resubmit-same'].includes(mode), 'Unknown command.');
  privateState();
  const rpc=await getRpc();
  if (exists()) {
    const result=await status(rpc);
    if (mode === 'resubmit-same' && result.state === 'signed-unconfirmed') {
      const j=readFile(journalFile);
      await preflight(rpc,j.plan);
      const h=await rpc('eth_sendRawTransaction',[j.raw]);
      assert.equal(h,result.transactionHash);
    }
    return info(result);
  }
  if (mode === 'status' || mode === 'resubmit-same') return info({state:'unsigned'});
  const p=await quote(rpc);
  info(display(p));
  if (mode === 'review') {save(planFile,p,false); await serve(rpc,p);}
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e=>{console.error(String(e.message).split('\n')[0]);process.exitCode=1;});
}
