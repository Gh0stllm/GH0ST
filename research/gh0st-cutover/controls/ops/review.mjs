import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {Transaction,formatEther} from 'ethers';
import {getRpc,withHistoricalState,keystore,checkSigned} from '../../release/common.mjs';
import {createJournal,root} from './journal.mjs';
import {describe,prepare,preflight} from './plan.mjs';
import {execute} from './run.mjs';

const bundle=path.resolve(path.dirname(createRequire(import.meta.url).resolve('ethers')),'../dist/ethers.umd.min.js');
const proof=path.join(root,'reports','mainnet-proof.json');
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function page(p){
  const detail=(label,key,value)=>'<dt>'+label+'</dt><dd><code id="'+key+'">'+esc(value)+'</code></dd>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cutover · four-control funding review</title><style>
  :root{color-scheme:dark;font:16px/1.55 system-ui;color:#eeeee4;background:#111612}main{max-width:48rem;margin:2rem auto;padding:1rem}h1{font-family:Georgia,serif;font-size:2.5rem}dt,small{color:#a7b7ab}dd{margin:0 0 .65rem;overflow-wrap:anywhere}code{color:#cef3d4}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:.4rem;border-bottom:1px solid #44534a}td:last-child{text-align:right}input,button{padding:.7rem;font:inherit;max-width:100%}button{background:#bee5c7;color:#151d18}label{display:block}#message{overflow-wrap:anywhere}</style></head>
  <body><main><small>GH0ST Cutover · Robinhood mainnet · 4663</small><h1>Fund the four-control demonstration</h1>
  <p>Authorize one ETH gas transfer for a fresh CUTCTRL token, proxy and controller. The listed actions apply only to this demonstration. The main wallet receives the unused funding after settlement.</p>
  <dl><dt>Estimated total network fees</dt><dd><strong>${p.estimatedFeesEth} ETH</strong></dd><dt>Funding transfer</dt><dd><span id="amount">${formatEther(p.fundingWei)}</span> ETH</dd><dt>Maximum main-wallet debit</dt><dd><span id="max">${p.maxDebitEth}</span> ETH</dd>
  ${detail('Main funding wallet','owner',p.owner)}${detail('Dedicated demo wallet, responder and classical signer','sponsor',p.sponsor)}${detail('Expected token proxy','proxy',p.addresses.proxy)}${detail('Expected dual-signature controller','controller',p.addresses.controller)}${detail('New implementation','v2',p.addresses.v2)}${detail('CUTCTRL transfer recipient','recipient',p.recipient)}${detail('CUTCTRL fee recipient','feeRecipient',p.feeRecipient)}</dl>
  <p>The responder may pause immediately. Both keys approve the upgrade, grant, revocation, 0.50% token fee and reopening. The cap for the token fee is 1%. The private demo wallet and post-quantum key are both held on this release machine.</p>
  <table><thead><tr><th>Frozen transaction</th><th>Expected result</th><th>Estimated gas</th></tr></thead><tbody><tr><td>Fund demo operator</td><td>Success</td><td>${p.fundingGasEstimate}</td></tr>${p.steps.map(s=>'<tr><td>'+esc(s.label)+'</td><td>'+(s.expectedStatus?'Success':'Revert')+'</td><td>'+s.gasEstimate+'</td></tr>').join('')}<tr><td>Return economical unused funding</td><td>Success</td><td>${p.refundGasEstimate}</td></tr></tbody></table>
  <p>Rejected calls incur gas. Robinhood estimates use simulated contract state and disposable post-quantum signatures. Revert gas comes from isolated execution, with matching rejection checked on Robinhood. Final charges come from receipts.</p>
  <details><summary>Funding commitment</summary><dl>${detail('Frozen operation commitment','commitment',p.commitment)}${detail('Unsigned funding hash','intent',Transaction.from(p.unsigned).unsignedHash)}${detail('Quote block','quote',p.quotedBlock)}${detail('Maximum fee per gas in wei','maxgas',p.maxFeeWei)}${detail('Signed action expiry (UTC)','expiry',new Date(p.expiry*1000).toISOString())}</dl></details>
  <form id="form" autocomplete="off"><label for="password">Unlock the funding wallet on this computer</label><input id="password" type="password" autocomplete="off" required> <button id="sign">Sign and fund Cutover controls</button></form><p id="message" role="status">Waiting for your signature.</p></main><script src="ethers.js"></script><script src="review.js"></script></body></html>`;
}
async function serve(rpc,journal,p){
  keystore();
  const prefix='/'+randomBytes(32).toString('hex')+'/';let host,origin,busy=false,progress='waiting';
  const active=()=>!journal.exists('funding') && journal.load('plan').unsigned===p.unsigned;
  const server=createServer(async(req,res)=>{
    const send=(status,data,type='application/json')=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"});res.end(type==='application/json'?JSON.stringify(data):data);};
    try{
      if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==host||!req.url.startsWith(prefix))return send(404,{error:'Unknown review'});
      const route=req.url.slice(prefix.length);
      if(req.method==='GET'){
        if(route==='')return send(200,page(p),'text/html; charset=utf-8');
        if(route==='ethers.js')return send(200,fs.readFileSync(bundle),'text/javascript');
        if(route==='review.js')return send(200,fs.readFileSync(new URL('../../release/review.js',import.meta.url),'utf8').replace('The six demonstration transactions','The four-control demonstration transactions'),'text/javascript');
        if(route==='status')return send(200,{signed:journal.exists('funding'),state:fs.existsSync(proof)?'verified':progress,message:p.steps.find(s=>s.id===progress)?.label||progress});
        assert(active(),'Review already signed or superseded.');
        if(route==='plan')return send(200,{owner:p.owner,unsigned:p.unsigned});
        if(route==='keystore'&&req.headers['sec-fetch-site']==='same-origin'&&req.headers['sec-fetch-dest']==='empty'){await preflight(rpc,journal,p);return send(200,keystore());}
      }
      if(req.method!=='POST'||route!=='submit'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return send(403,{error:'Use the local review'});
      assert(active()&&!busy,'Review already used');let body='';
      for await(const data of req){body+=data.toString();if(body.length>3000)return send(413,{error:'Too large'});}
      const request=JSON.parse(body);assert(Object.keys(request).length===1&&/^0x[0-9a-f]{64,2400}$/i.test(request.raw));
      const tx=checkSigned(request.raw,p.unsigned,journal.owner);assert(active()&&!busy);busy=true;
      try{await preflight(rpc,journal,p);journal.save('funding',{hash:tx.hash,raw:request.raw});}finally{busy=false;}
      progress='funding';send(202,{hash:tx.hash});
      execute(rpc,journal,null,s=>{progress=s;console.log('Cutover controls:',s);}).catch(e=>{progress='attention';console.error('Reconcile journal:',e.message.slice(0,220));});
    }catch(e){if(!res.headersSent)send(400,{error:e.name==='AssertionError'?e.message.split('\n')[0].slice(0,170):'Review could not complete. Check the saved status.'});}
  });
  server.headersTimeout=10000;server.requestTimeout=30000;
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',()=>{host='127.0.0.1:'+server.address().port;origin='http://'+host;ok();});});
  console.log('Four-control wallet review:',origin+prefix);
}
const mode=process.argv[2]||'status',journal=createJournal();
try{
  assert(['status','prepare','refresh','review','execute'].includes(mode));
  if(mode==='status')console.log(JSON.stringify({state:fs.existsSync(proof)?'verified':journal.exists('funding')?'signed':journal.exists('plan')?'review-ready':'unprepared'}));
  else {
    const rpc=withHistoricalState(await getRpc());
    if(mode==='execute'){
      const h=process.argv[3]||null;if(h)assert(/^0x[a-f0-9]{64}$/.test(h));
      const x=await execute(rpc,journal,h,s=>console.log(s));console.log('Verified total fee',x.feeEth);
    }else{
      assert(!journal.exists('funding'),'Existing signature recorded. Reconcile with execute.');
      const p=await prepare(rpc,journal,mode==='refresh');
      if(mode!=='review')console.log(JSON.stringify(describe(p)));
      if(mode==='review'){await preflight(rpc,journal,p);await serve(rpc,journal,p);}
    }
  }
}catch(e){console.error(e.message.split('\n')[0]);process.exitCode=1;}
