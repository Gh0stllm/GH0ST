import {getAddress} from 'ethers';
import {chainId,setupRequest,readRequest,verifyPublicResponse,verifySetupKeys,enrollmentData,requireValue} from '../setup/keys.mjs';
import {prepareOperation,inspectOperation} from '../setup/keys-operations.mjs';
export {verifySetupKeys};
const $=(root,name)=>root.querySelector('[data-key="'+name+'"]');
const text=(root,name,value)=>{$(root,name).textContent=value;};
const dl=(name,value)=>{
  const blob=new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json'}),url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
async function file(input) {
  const f=input.files?.[0];requireValue(f && f.size>0 && f.size<=65536,'Choose a Cutover JSON file under 64 KB.');
  try{return JSON.parse(await f.text());}catch{throw Error('Could not read this JSON file.');}
}
function runWorker(op,data) {
  const worker=new Worker(new URL('./setup-keys-worker.js',import.meta.url),{type:'module',name:'cutover-local-key'});
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{worker.terminate();reject(Error('The local signing worker timed out.'));},120000);
    const finish=(error,value)=>{clearTimeout(timer);worker.terminate();error?reject(error):resolve(value);};
    worker.onmessage=({data})=>finish(data.error?Error(data.error):null,data.result);
    worker.onerror=()=>finish(Error('The local signing worker could not start. Reload in a modern browser over HTTPS.'));
    worker.postMessage({op,...data});
  });
}
function errorMessage(error){return error.code===4001?'Wallet request declined.':String(error.message||'Could not complete this step.').slice(0,200);}
function backupFields() {
  return '<details class="setup-key-card"><summary>Create an encrypted backup</summary><p>Choose a unique passphrase and store it separately. Losing the key or the passphrase can permanently lock the project’s protected actions.</p>'+
    '<label>New passphrase · minimum 14 characters<input data-key="newpass" type="password" autocomplete="new-password" maxlength="4096"></label>'+
    '<button type="button" data-key="generate">Download new encrypted backup</button></details>'+
    '<div class="setup-key-card"><label>Restore encrypted backup<input data-key="backup" type="file" accept=".json,application/json"></label>'+
    '<label>Backup passphrase<input data-key="pass" type="password" autocomplete="off" maxlength="4096"></label></div>';
}
async function generate(root) {
  const field=$(root,'newpass'),pass=field.value;field.value='';
  const backup=await runWorker('generate',{pass});dl('cutover-encrypted-key-'+backup.publicKey.slice(2,12)+'.json',backup);
}
async function restore(root,op,extra) {
  const input=$(root,'backup'),passField=$(root,'pass');
  const pass=passField.value;passField.value='';
  requireValue(pass,'Enter your backup passphrase.');
  return runWorker(op,{...extra,pass,backup:await file(input)});
}
async function walletAccount(connect) {
  const w=window.ethereum;requireValue(w?.request,'Open this page in a browser with an EVM wallet.');
  requireValue(BigInt(await w.request({method:'eth_chainId'}))===BigInt(chainId),'Select Robinhood mainnet (4663) in your wallet.');
  const [a]=await w.request({method:connect?'eth_requestAccounts':'eth_accounts'});
  requireValue(a,'Choose a project signer in your wallet.');return getAddress(a);
}
function describe(request) {return 'Robinhood mainnet · 4663\nProject token '+request.token+'\nWallet signer '+request.ownerECDSA+'\nSetup challenge '+request.challenge;}
function wrapActions(root,work) {
  let busy=false,alive=true;
  const listener=async e=>{
    const op=e.target.closest('button[data-key]')?.dataset.key;if(!op||busy||!root.contains(e.target))return;
    busy=true;root.setAttribute('aria-busy','true');
    for(const b of root.querySelectorAll('button[data-key]'))b.disabled=true;
    const current=()=>requireValue(alive,'Session changed. Start again.');
    try{current();text(root,'status','Working…');await work(op,current);}
    catch(error){if(alive)text(root,'status',errorMessage(error));}
    finally{busy=false;if(alive){root.removeAttribute('aria-busy');for(const b of root.querySelectorAll('button[data-key]'))b.disabled=false;}}
  };
  root.addEventListener('click',listener);
  return ()=>{alive=false;root.removeEventListener('click',listener);};
}
export function mountSetupKeys(root,{token,onReady,initialState=null}) {
  token=getAddress(token);let request,response;
  root.innerHTML='<div class="setup-key-card"><label>Project wallet signer<input data-key="owner" autocomplete="off" spellcheck="false" placeholder="0x…"></label>'+
    '<button type="button" data-key="connect">Use connected wallet</button> <button type="button" data-key="begin">Create key request</button></div>'+
    '<div data-key="pq" hidden><p>Share the public request with your post-quantum key holder. They can open the <a href="./keys.html" target="_blank" rel="noopener noreferrer">key desk on their device</a>, restore their backup and return a public proof.</p>'+
    '<button type="button" data-key="request">Download public request</button>'+
    '<div class="setup-key-card"><label>Public proof from key holder<input type="file" data-key="response" accept=".json,application/json"></label>'+
    '<button type="button" data-key="import">Verify public proof</button></div>'+
    '<details><summary>Set up the post-quantum key on this device</summary>'+backupFields()+
    '<button type="button" data-key="prove">Restore backup and prove possession</button></details></div>'+
    '<div data-key="bind" hidden><p>The wallet signer approves this token and post-quantum public key. Signing this message has no fee and grants no token permissions.</p>'+
    '<button type="button" data-key="sign">Sign key setup in wallet</button></div>'+
    '<pre data-key="details" class="control-review-data"></pre><p role="status" aria-live="polite" data-key="status"></p>';
  const owner=$(root,'owner');
  const show=(r,s)=>{text(root,'details',describe(r)+(s?'\nPost-quantum public key '+s.pqPublicKey:''));};
  function invalidate() {
    request=null;response=null;$(root,'pq').hidden=true;$(root,'bind').hidden=true;
    $(root,'response').value='';$(root,'pass').value='';$(root,'newpass').value='';$(root,'backup').value='';
    text(root,'details','');text(root,'status','');onReady(null);
  }
  owner.addEventListener('input',invalidate);
  const remove=wrapActions(root,async(op,current)=>{
    if(op==='connect') {
      const a=await walletAccount(true);current();if(owner.value!==a){invalidate();owner.value=a;}text(root,'status','Wallet selected. Create a public key request.');return;
    }
    if(op==='begin') {
      const fresh=setupRequest(token,owner.value.trim());invalidate();request=fresh;
      owner.value=request.ownerECDSA;show(request);$(root,'pq').hidden=false;text(root,'status','Public key request is ready.');return;
    }
    const r=request;requireValue(r,'Create a key request first.');
    const stillCurrent=()=>{current();requireValue(request===r,'The project or wallet changed. Start again.');};
    if(op==='request'){dl('cutover-public-request.json',r);text(root,'status','Public request downloaded. Send it to your key holder.');return;}
    if(op==='generate'){await generate(root);stillCurrent();text(root,'status','Backup downloaded. Select the saved file below to verify recovery.');return;}
    if(op==='import'||op==='prove') {
      const incoming=op==='prove'?await restore(root,'prove',{request:r}):await file($(root,'response'));
      stillCurrent();const proof=verifyPublicResponse(r,incoming);
      onReady(null);response=proof;show(r,proof);$(root,'bind').hidden=false;text(root,'status','Post-quantum proof verified. Check both public identifiers before signing.');return;
    }
    if(op==='sign'){
      requireValue(response,'Verify the post-quantum proof first.');const keys=response;
      const signer=await walletAccount(true);stillCurrent();requireValue(signer===r.ownerECDSA,'Switch to the project wallet signer shown above.');
      const typed=enrollmentData(r,keys.pqPublicKey);
      const signature=await window.ethereum.request({method:'eth_signTypedData_v4',params:[signer,JSON.stringify(typed)]});
      stillCurrent();requireValue(response===keys,'The post-quantum key changed.');const state={token:r.token,ownerECDSA:r.ownerECDSA,challenge:r.challenge,...keys,walletSignature:signature};
      verifySetupKeys(state,token);onReady(state);text(root,'status','Both keys verified for this project.');return;
    }
  });
  if(initialState)try {
    verifySetupKeys(initialState,token);request=setupRequest(token,initialState.ownerECDSA,initialState.challenge);
    owner.value=request.ownerECDSA;response={pqPublicKey:initialState.pqPublicKey,pqProof:initialState.pqProof};
    $(root,'pq').hidden=false;$(root,'bind').hidden=false;show(request,response);onReady(initialState);text(root,'status','Saved public proofs verified.');
  }catch{invalidate();}
  return {destroy(){remove();owner.removeEventListener('input',invalidate);root.replaceChildren();}};
}
async function rpc(method,params) {
  const response=await fetch('https://rpc.mainnet.chain.robinhood.com',{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000),
    headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  requireValue(response.ok,'Robinhood state is unavailable.');const j=await response.json();
  requireValue(!j.error && Object.hasOwn(j,'result'),'Robinhood could not read this controller at the requested block.');return j.result;
}
function mountDesk(root) {
  root.innerHTML='<label>Public setup request or operation draft<input type="file" data-key="input" accept=".json,application/json"></label>'+
    '<button type="button" data-key="load">Review request</button><pre data-key="details" class="control-review-data"></pre>'+
    '<div data-key="work" hidden>'+backupFields()+'<button type="button" data-key="approve">Restore and sign reviewed request</button></div>'+
    '<p role="status" aria-live="polite" data-key="status"></p>';
  let pending=null;const input=$(root,'input');
  input.addEventListener('change',()=>{pending=null;$(root,'work').hidden=true;$(root,'newpass').value='';$(root,'pass').value='';text(root,'details','');text(root,'status','');});
  wrapActions(root,async(op,current)=>{
    if(op==='load'){
      pending=null;$(root,'work').hidden=true;text(root,'details','');const chosen=input.files[0],d=await file(input);
      if(d.format==='cutover/key-request-v1') {
        const request=readRequest(d);pending={request,chosen};text(root,'details',describe(request));
      }else{
        const action=prepareOperation(d),state=await inspectOperation(action,rpc);
        requireValue(input.files[0]===chosen,'The selected file changed. Review again.');
        pending={draft:d,action,pk:state.pk,chosen};
        text(root,'details',['Robinhood mainnet · 4663','Operation '+action.action,'Controller '+action.controller,'Project '+action.target,
          'Wallet signer '+state.owner,'Post-quantum public key '+state.pk,'Parameters '+JSON.stringify(d.params||action.payload,null,2),
          'Nonce '+action.payload.nonce,'Expires '+action.payload.expiry,'Digest '+action.digest,'Review block '+state.blockNumber].join('\n'));
      }
      requireValue(input.files[0]===chosen,'The selected file changed. Review again.');$(root,'work').hidden=false;
      text(root,'status',pending.request?'Check the token and wallet address with your project. Signing proves possession of this backup.':'Compare the full operation with your intended change. The signature can authorize this action.');return;
    }
    const p=pending;requireValue(p && p.chosen===input.files[0],'Review a request first.');
    if(op==='generate'){await generate(root);text(root,'status','Encrypted backup downloaded. Restore that file to prove you can recover it.');return;}
    if(op==='approve'){
      let reply;
      if(p.request)reply=await restore(root,'prove',{request:p.request});
      else{
        const state=await inspectOperation(p.action,rpc);
        requireValue(state.pk===p.pk && p===pending,'The operation or controller changed. Review again.');
        reply=await restore(root,'operation',{draft:p.draft,reviewedDigest:p.action.digest,expectedKey:p.pk});
      }
      current();requireValue(p===pending && p.chosen===input.files[0],'The selected file changed. Review again.');
      dl(p.request?'cutover-public-key-proof.json':'cutover-pq-signature.json',reply);
      text(root,'status',p.request?'Public proof downloaded. Return this file to the project.':'Operation signature downloaded. Send it to the project operator.');return;
    }
  });
}
if(typeof document!=='undefined'){
  const root=document.getElementById('cutover-key-desk');if(root)mountDesk(root);
}
