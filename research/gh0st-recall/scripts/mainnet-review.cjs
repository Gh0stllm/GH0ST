'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { formatEther, getAddress } = require('ethers');
const C = require('./mainnet-core.cjs');
const R = require('./mainnet-run.cjs');

const keystore = path.resolve(__dirname, '../../../recovered-model/research/v4-hook-1m/experiments/multichain-gpt2/deployments/canary-signer.json');
const ethersBundle = path.resolve(path.dirname(require.resolve('ethers')), '../dist/ethers.umd.min.js');
const finishScript = path.resolve(__dirname, '../ops/finish-mainnet.mjs');

function encryptedWallet(filename = keystore) {
  const st=fs.lstatSync(filename);
  C.must(st.isFile() && st.uid===process.getuid() && !(st.mode & 0o077) && st.size<32000,'Encrypted wallet unavailable.');
  const k=C.read(filename), crypto=k.crypto || k.Crypto;
  C.must(k.version===3 && getAddress('0x'+k.address.replace(/^0x/,''))===C.owner
    && /^[0-9a-f]{64}$/i.test(crypto?.ciphertext) && crypto.cipher==='aes-128-ctr',
    'Encrypted wallet identity or format mismatch.');
  return { version:3,id:k.id,address:k.address,crypto:{ cipher:crypto.cipher,cipherparams:crypto.cipherparams,
    ciphertext:crypto.ciphertext,kdf:crypto.kdf,kdfparams:crypto.kdfparams,mac:crypto.mac } };
}

function finishPublication() {
  return new Promise((resolve,reject) => {
    if (!fs.existsSync(finishScript)) return reject(Error('The publication helper is unavailable.'));
    const child=spawn(process.execPath,[finishScript],{cwd:path.resolve(__dirname,'..'),stdio:'ignore'});
    child.on('error',reject);
    child.on('exit',code=>code===0 ? resolve() : reject(Error('The proof and publication check needs attention.')));
  });
}

function page(plan) {
  const eth=n=>formatEther(BigInt(n));
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GH0ST Recall · funding review</title><style>
:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#121211;color:#f7f5ed}
main{max-width:45rem;margin:2rem auto;padding:1rem 1.4rem}h1{font-size:2.15rem;letter-spacing:-.045em}
h2{font-size:1.13rem;margin-top:1.8rem}small,.quiet{color:#c3c1b7}strong{color:#ffd6a2}
dl{border-block:1px solid #43423b;padding:.4rem 0}dt{color:#c3c1b7;margin-top:.7rem}dd{margin:.25rem 0 .7rem;word-break:break-word}
code{overflow-wrap:anywhere;font-size:.92rem}input,button{padding:.7rem .9rem;border:1px solid #716f62;border-radius:.35rem;font:inherit}
input{width:min(23rem,94%);background:#20201d;color:#fff}button{background:#f1d39e;color:#181815;font-weight:650;cursor:pointer}
button:disabled{opacity:.65}button.secondary{background:transparent;color:#dedbd1}.actions{display:flex;gap:.6rem;flex-wrap:wrap;margin-top:.8rem}
table{border-collapse:collapse;width:100%;font-size:.95rem}th,td{text-align:right;padding:.4rem .25rem;border-bottom:1px solid #35352f}th:first-child,td:first-child{text-align:left}
#msg{line-height:1.5;overflow-wrap:anywhere}summary{cursor:pointer;padding:.5rem 0}label{display:block;margin-bottom:.4rem}
</style><main><small>GH0ST Recall / Robinhood mainnet · 4663</small><h1>Review one funding transfer</h1>
<p>Your signature authorizes a native ETH transfer to the dedicated sponsor. Once it confirms, the sponsor deploys Recall, relays A’s appeal to pay the three shortfalls, and submits the same appeal again to record its rejection.</p>
<dl><dt>One-time funding transfer</dt><dd><strong>${eth(plan.fundingWei)} ETH</strong></dd>
<dt>Maximum network fee for your transfer</dt><dd>${eth(plan.mainFeeCapWei)} ETH</dd><dt>Maximum total debit from your main wallet</dt><dd><strong>${plan.totalMaxEth} ETH</strong></dd>
<dt>From your wallet</dt><dd><code>${plan.owner}</code></dd><dt>To the dedicated sponsor</dt><dd><code>${plan.sponsor}</code></dd></dl>
<h2>What the sponsor pays</h2><table><thead><tr><th>Wallet</th><th>Original</th><th>Appeal</th><th>Final</th></tr></thead><tbody>
<tr><td>A · signed appeal</td><td>2</td><td>1</td><td>3</td></tr><tr><td>B</td><td>2</td><td>2</td><td>4</td></tr>
<tr><td>C</td><td>2</td><td>3</td><td>5</td></tr><tr><td>D</td><td>6</td><td>0</td><td>6</td></tr></tbody></table>
<p class="quiet">Amounts in microETH (0.000001 ETH each). The ${eth(plan.fundingWei)} ETH transfer includes ${eth(plan.payoutWei)} ETH in payouts and up to ${eth(plan.sponsorFeeCapWei)} ETH for the three sponsor transactions. Any unused gas funding stays in the dedicated sponsor wallet.</p>
<details><summary>Wallets and gas quote</summary>
<dl><dt>Predicted Recall contract</dt><dd><code>${plan.contract}</code></dd>${plan.workers.map((w,i)=>'<dt>Worker '+('ABCD'[i])+'</dt><dd><code>'+w+'</code></dd>').join('')}
<dt>Quoted at Robinhood block ${plan.block}</dt><dd>${plan.quotedAt}</dd><dt>Estimated fees for all four transactions</dt><dd>${eth(plan.estimatedTotalFeesWei)} ETH</dd></dl></details>
<h2>Sign with your GH0ST wallet</h2><p>Your browser unlocks the existing encrypted wallet locally. The server receives only the signed funding transaction.</p>
<label for="secret">Wallet password</label><input id="secret" type="password" autocomplete="off" spellcheck="false">
<div class="actions"><button type="button" id="local">Sign and send funding</button><button type="button" id="external" class="secondary" hidden>Sign in connected wallet</button></div>
<p id="msg" role="status" aria-live="polite">Waiting for your signature.</p></main><script src="ethers.js"></script><script src="app.js"></script></html>`;
}

// This function is serialized and runs only in the local browser.
function browserApp(authorizedOwner) {
  const q=id=>document.getElementById(id), msg=q('msg'), secret=q('secret');
  const external=q('external'), local=q('local');
  const set=(s)=>{msg.textContent=s;};
  const enable=value=>{local.disabled=!value;external.disabled=!value;secret.disabled=!value;};
  const read=async (route,options={})=>{const response=await fetch(route,{cache:'no-store',...options});
    const body=await response.json();if(!response.ok) throw Error(body.message||'Review unavailable.');return body;};
  external.hidden=!window.ethereum;
  let lastState='ready';
  async function status() {
    const s=await read('status');
    if(s.state!=='ready'){enable(false);set(s.message);secret.value='';}
    lastState=s.state;
    if(['running','publishing'].includes(s.state)) setTimeout(()=>status().catch(()=>set('Check the local status command for the recorded hashes.')),2000);
  }
  async function sign(viaExtension) {
    enable(false);
    const password=secret.value; secret.value='';
    let raw;
    try {
      const p=await read('plan');
      const tx=ethers.Transaction.from(p.fundingUnsigned);
      if(tx.chainId!==4663n || tx.type!==2 || tx.to!==p.sponsor || tx.data!=='0x' || tx.value!==BigInt(p.fundingWei)
        || tx.value+tx.gasLimit*tx.maxFeePerGas!==BigInt(p.totalMaxWei) || tx.maxPriorityFeePerGas!==0n ||
        tx.value+tx.gasLimit*tx.maxFeePerGas>ethers.parseEther('0.0002') ||
        p.owner!==authorizedOwner) throw Error('This transaction differs from the reviewed funding.');
      if(viaExtension) {
        set('Confirm the exact Robinhood funding transaction in your connected wallet.');
        const addresses=await window.ethereum.request({method:'eth_requestAccounts'});
        if(ethers.getAddress(addresses[0])!==p.owner)throw Error('Select the reviewed main account in your wallet.');
        if(Number(await window.ethereum.request({method:'eth_chainId'}))!==4663)
          await window.ethereum.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x1237'}]});
        const Q=ethers.toQuantity;
        let result;
        try {result=await window.ethereum.request({method:'eth_signTransaction',params:[{from:p.owner,to:tx.to,type:'0x2',chainId:'0x1237',
          nonce:Q(tx.nonce),gas:Q(tx.gasLimit),maxPriorityFeePerGas:'0x0',maxFeePerGas:Q(tx.maxFeePerGas),value:Q(tx.value),data:'0x',accessList:[]}]});}
        catch{throw Error('Your wallet did not return a signed transaction. You can use the local encrypted wallet instead.');}
        raw=typeof result==='string'?result:result.raw;
      } else {
        if(!password)throw Error('Enter your encrypted wallet password.');
        set('Unlocking your encrypted wallet in this browser…');
        const encrypted=await read('keystore');
        let wallet;
        try { wallet=await ethers.Wallet.fromEncryptedJson(JSON.stringify(encrypted),password); }
        catch {throw Error('The wallet could not be unlocked. Check the password and try again.');}
        if(wallet.address!==p.owner)throw Error('The encrypted wallet address differs from the review.');
        raw=await wallet.signTransaction(tx);
        wallet=null;
      }
      const verified=ethers.Transaction.from(raw);
      if(verified.from!==p.owner || verified.unsignedSerialized!==p.fundingUnsigned)throw Error('The returned signature differs from this review.');
      set('Recording your exact funding transaction…');
      const result=await read('submit',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({raw})});
      set(result.message);await status();
    }catch(e){set(e.message);if(lastState==='ready')enable(true);}
  }
  local.onclick=()=>sign(false);external.onclick=()=>sign(true);
  secret.onkeydown=event=>{if(event.key==='Enter'&&!local.disabled)sign(false);};
  status().catch(()=>set('The local review is unavailable.'));
}

async function serve(rpc,keys,f,plan,{ keystorePath = keystore, publish = finishPublication } = {}) {
  C.checkPlan(plan,keys,f);
  C.must(!R.haveFunding(),'Funding is already recorded. Use execute to resume the exact signed transaction.');
  await C.ready(rpc,plan);
  const prefix='/'+randomBytes(28).toString('hex')+'/';
  const expires=Date.now()+45*60000;
  let host,origin;
  let state={state:'ready',message:'Waiting for your signature.'};
  const server=createServer(async(req,res)=>{
    const reply=(status,type,body)=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(body);};
    const send=(status,data)=>reply(status,'application/json',C.json(data));
    if(req.headers.host!==host||!req.url.startsWith(prefix))return send(404,{message:'Unknown review.'});
    const route=req.url.slice(prefix.length);
    try {
      if(req.method==='GET' && route==='')return reply(200,'text/html; charset=utf-8',page(plan));
      if(req.method==='GET' && route==='app.js')return reply(200,'text/javascript','('+browserApp.toString()+')('+JSON.stringify(C.owner)+')');
      if(req.method==='GET' && route==='ethers.js')return reply(200,'text/javascript',fs.readFileSync(ethersBundle));
      if(Date.now()>=expires && state.state==='ready')state={state:'expired',message:'This local signing session expired. Reopen the review.'};
      if(req.method==='GET' && route==='status')return send(200,state);
      if(state.state!=='ready')return send(409,{message:state.message});
      if(req.method==='GET' && route==='plan')return send(200,plan);
      if(req.method==='GET' && route==='keystore' && req.headers['sec-fetch-site']==='same-origin' && req.headers['sec-fetch-dest']==='empty'){
        C.must(!R.haveFunding() && C.read(C.reviewPath).fundingUnsigned===plan.fundingUnsigned,'This funding review is no longer current.');
        await C.ready(rpc,plan);
        return send(200,encryptedWallet(keystorePath));
      }
      if(req.method!=='POST'||route!=='submit'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return send(403,{message:'Use this local signing page.'});
      let body='';
      for await(const chunk of req){body+=chunk.toString();if(body.length>2500)return send(413,{message:'Oversized signed transaction.'});}
      const payload=JSON.parse(body);
      C.must(Object.keys(payload).length===1 && /^0x[0-9a-f]{2,2000}$/i.test(payload.raw),'Expected one signed transaction.');
      C.signed(payload.raw,plan.fundingUnsigned,C.owner);
      C.must(state.state==='ready' && Date.now()<expires,'This review has expired or already been signed.');
      state={state:'recording',message:'Recording your signature.'};
      let hash;
      try {hash=await R.acceptSignature(rpc,plan,payload.raw);}
      catch(e){state={state:R.haveFunding()?'attention':'ready',message:e.message};throw e;}
      state={state:'running',message:'Signature recorded. Confirming funding and the three Recall transactions.',fundingHash:hash};
      send(202,state);
      void (async()=>{
        try {
          const manifest=await R.execute(rpc,keys,f,plan);
          state={state:'publishing',message:'All three transactions are confirmed. Verifying the public proof and updating /recall.',manifest};
          try {await publish();state={state:'complete',message:'Transactions confirmed and the publication helper completed. Open /recall for the public proof.',manifest};}
          catch{state={state:'confirmed',message:'All three transactions are confirmed. The separate public-page verification or release needs attention.',manifest};}
        }catch(e){state={state:'attention',message:e.message,transactions:R.localStatus()};}
        console.log(state.message);
      })();
    }catch(e){if(!res.headersSent)send(400,{message:e.message?.length<220?e.message:'The request does not match this funding review.'});}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{
    host='127.0.0.1:'+server.address().port;origin='http://'+host;resolve();});});
  const url=origin+prefix;
  console.log('Open the local wallet review:',url);
  return {server,url};
}

module.exports={ serve,page,encryptedWallet };
