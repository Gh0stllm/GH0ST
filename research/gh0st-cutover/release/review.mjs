import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import {createServer} from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {Transaction,formatEther} from 'ethers';
import {chainId,owner,root,secure,save,load,exists,keystore,checkSigned,getRpc,withHistoricalState} from './common.mjs';
import {describe,prepare,preflight} from './plan.mjs';
import {execute} from './run.mjs';

const bundle=path.resolve(path.dirname(createRequire(import.meta.url).resolve('ethers')),'../dist/ethers.umd.min.js');
const proofFile=path.join(root,'reports','mainnet-proof.json'),readProof=()=>JSON.parse(fs.readFileSync(proofFile,'utf8'));
const labels={funding:'Fund gas account',token:'Deploy demonstration ERC-20',controller:'Deploy two-key mint controller',baseline:'Old wallet mints 1 CUTDEMO',handoff:'Transfer the sole mint role',rejected:'Old wallet retries, expected rejection',dual:'Two signatures mint 1 CUTDEMO',refund:'Return eligible unused ETH'};
function page(p){
  const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const addressRow=(label,id,address)=>'<dt>'+label+'</dt><dd><code id="'+id+'">'+esc(address)+'</code></dd>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GH0ST Cutover funding review</title><style>
:root{color-scheme:dark;background:#101314;color:#f0f0e8;font:16px/1.45 system-ui,sans-serif}main{max-width:44rem;margin:2rem auto;padding:1rem}h1{font-size:clamp(2rem,5vw,3.2rem);letter-spacing:-.05em;line-height:1.04}dt,small{color:#aabbb5}dd{margin:.16rem 0 .7rem;overflow-wrap:anywhere}dl{border-block:1px solid #454d49;padding:.8rem 0}code{font-size:.89rem;color:#c5ead4}input,button{font:inherit;padding:.7rem;border:1px solid #769482;border-radius:4px;box-sizing:border-box;max-width:100%}button{background:#bceac8;color:#14201a;cursor:pointer}label{display:block;margin:.8rem 0 .4rem}button:disabled{opacity:.55}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:.37rem;border-bottom:1px solid #3e4542}td:last-child,th:last-child{text-align:right}#message{overflow-wrap:anywhere}
</style></head><body><main><small>GH0ST Cutover · Robinhood mainnet · 4663</small><h1>Fund one mint-role demonstration</h1>
<p>Sign one ETH funding transfer to a fresh project-operated demonstration wallet. Your signature commits to the six listed transactions, the fee ceilings and a return of unused funding. The new token is CUTDEMO. This review changes no existing token permissions.</p>
<dl><dt>Estimated fees, including funding and return</dt><dd><strong>${p.estimatedFeesEth} ETH</strong></dd>
<dt>ETH sent to the demonstration wallet</dt><dd><span id="amount">${formatEther(p.fundingWei)}</span> ETH</dd><dt>Maximum total debit from your main wallet</dt><dd><strong><span id="max">${p.maxDebitEth}</span> ETH</strong></dd>
${addressRow('Main wallet','owner',p.owner)}${addressRow('Dedicated wallet · also the initial minter and token recipient','sponsor',p.sponsor)}
${addressRow('Expected token address','token',p.token)}${addressRow('Expected controller address','controller',p.controller)}</dl>
<h2>Fixed mainnet transactions</h2><table><thead><tr><th>Action</th><th>Estimated gas</th></tr></thead><tbody><tr><td>Fund demonstration</td><td>${p.fundingGasEstimate}</td></tr>${p.steps.map(s=>'<tr><td>'+labels[s.id]+'</td><td>'+s.gasEstimate+'</td></tr>').join('')}<tr><td>Return unused gas funding</td><td>${p.refundGasEstimate}</td></tr></tbody></table>
<p>The old wallet's second direct mint is intentionally rejected and still pays gas. The cost shown for that reverted transaction is from local exact execution unless the RPC supplies a trace. The other demonstration estimates use Robinhood simulations. Data and fee ceilings are fixed for this review. Any residual after the return fee stays in the dedicated wallet and is reported.</p>
<details><summary>Signed funding details</summary><dl>${addressRow('Commitment to the demonstration','commitment',p.commitment)}${addressRow('Unsigned funding transaction hash','intent',Transaction.from(p.unsigned).unsignedHash)}
<dt>Network fee ceiling per gas</dt><dd>${p.maxFeeWei} wei</dd><dt>Quoted block</dt><dd>${p.quotedBlock}</dd><dt>Funding wallet nonce</dt><dd>${p.ownerNonce}</dd></dl></details>
<form id="form" autocomplete="off"><label for="password">Unlock the encrypted funding wallet on this computer</label><input id="password" type="password" autocomplete="off" required> <button id="sign">Sign and fund Cutover</button></form><p id="message" role="status">Waiting for your signature.</p>
</main><script src="ethers.js"></script><script src="review.js"></script></body></html>`;
}
async function serve(rpc,p){
  keystore();let host,origin,submitting=false,progress='waiting';const prefix='/'+randomBytes(32).toString('hex')+'/';
  const active=()=>!exists('funding')&&load('plan').unsigned===p.unsigned;
  const server=createServer(async(req,res)=>{
    const send=(s,body,type='application/json')=>{res.writeHead(s,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"});res.end(type==='application/json'?JSON.stringify(body):body);};
    try{
      if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==host||!req.url.startsWith(prefix))return send(404,{error:'Unknown local review.'});
      const route=req.url.slice(prefix.length);
      if(req.method==='GET'){
        if(route==='')return send(200,page(p),'text/html; charset=utf-8');
        if(route==='ethers.js')return send(200,fs.readFileSync(bundle),'text/javascript');
        if(route==='review.js')return send(200,fs.readFileSync(new URL('./review.js',import.meta.url)),'text/javascript');
        if(route==='status'){
          const state=fs.existsSync(proofFile)?'verified':progress;
          return send(200,{state,signed:exists('funding'),message:labels[state]||state});
        }
        assert(active(),'This funding review has already been signed or superseded.');
        if(route==='plan')return send(200,{...describe(p),unsigned:p.unsigned});
        if(route==='keystore'&&req.headers['sec-fetch-site']==='same-origin'&&req.headers['sec-fetch-dest']==='empty'){await preflight(rpc,p);return send(200,keystore());}
      }
      if(req.method!=='POST'||route!=='submit'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return send(403,{error:'Use the local wallet page.'});
      assert(active()&&!submitting,'This funding review has already been signed or superseded.');
      let body='';for await(const chunk of req){body+=chunk.toString();if(body.length>3000)return send(413,{error:'Invalid payload length.'});}
      const j=JSON.parse(body);assert(Object.keys(j).length===1&&/^0x[0-9a-f]{64,2400}$/i.test(j.raw),'Expected the signed funding transaction.');
      const tx=checkSigned(j.raw,p.unsigned,owner);
      assert(!submitting&&active(),'A signature is already in progress.');submitting=true;
      try{await preflight(rpc,p);save('funding',{hash:tx.hash,raw:j.raw});}finally{submitting=false;}
      progress='funding';send(202,{hash:tx.hash});
      execute(rpc,null,s=>{progress=s;console.log('Cutover stage',s);}).catch(e=>{progress='attention';console.error('Cutover requires reconciliation:',String(e.message).slice(0,300));});
    }catch(e){if(!res.headersSent)send(400,{error:e.name==='AssertionError'?String(e.message).split('\n')[0].slice(0,160):'Request could not be completed. Review the recorded status.'});}
  });
  server.headersTimeout=10000;server.requestTimeout=30000;
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',()=>{host='127.0.0.1:'+server.address().port;origin='http://'+host;ok();});});console.log('Local wallet review:',origin+prefix);
}
async function main(){
  secure();const mode=process.argv[2]||'status';assert(['status','prepare','refresh','review','execute'].includes(mode));
  if(mode==='status'){console.log(JSON.stringify({state:fs.existsSync(proofFile)?'verified':exists('funding')?'signed':exists('plan')?'review-ready':'unprepared',...(fs.existsSync(proofFile)?{transactions:readProof().transactions.map(({id,hash})=>({id,hash})),feeEth:readProof().feeEth}:{})}));return;}
  const rpc=withHistoricalState(await getRpc());
  if(mode==='execute'){const hash=process.argv[3]||null;if(hash)assert(/^0x[a-f0-9]{64}$/.test(hash));const proof=await execute(rpc,hash,s=>console.log('Cutover stage',s));console.log(JSON.stringify({state:'verified',feeEth:proof.feeEth}));return;}
  assert(!exists('funding'),'The signed funding plan already exists. Reconcile instead of opening a new review.');
  const p=await prepare(rpc,mode==='refresh');console.log(JSON.stringify(describe(p)));
  if(mode==='review'){await preflight(rpc,p);await serve(rpc,p);}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(String(e.message).split('\n')[0]);process.exitCode=1;});
