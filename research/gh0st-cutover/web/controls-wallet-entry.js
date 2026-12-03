import {getAddress, isHexString, verifyTypedData} from 'ethers';
import pins from '../controls/runtime-pins.json';
import {assemble, expect, inspectAction, prepareAction} from '../controls/action.mjs';
export {getAddress,keccak256} from 'ethers';

function mount(root) {
const draftPane=document.getElementById('control-draft');
const json=document.getElementById('control-json');
const panel=document.createElement('details');
panel.className='control-wallet';panel.hidden=true;
panel.innerHTML='<summary>Approve or relay this draft</summary><p>Review the live controller first. The wallet and post-quantum key can sign on separate devices. Only a submitted transaction uses gas.</p>'+
  '<button type="button" data-op="inspect">Check live configuration</button><output class="control-review-data"></output>'+
  '<div class="control-signatures" hidden><label>Wallet approval<input name="ecdsa" autocomplete="off" spellcheck="false" placeholder="0x…"></label><button type="button" data-op="sign">Sign this action in my wallet</button>'+
  '<label>Post-quantum signature file<input name="pq" type="file" accept=".json,application/json"></label></div>'+
  '<button type="button" data-op="simulate" hidden>Simulate transaction</button> <button type="button" data-op="send" hidden>Review transaction in wallet</button>'+
  '<p role="status" aria-live="polite" class="control-wallet-feedback"></p>';
root.append(panel);
const el=q=>panel.querySelector(q);
const button=name=>el('[data-op="'+name+'"]');
const feedback=el('.control-wallet-feedback');
const info=el('output'), classical=el('[name=ecdsa]'), file=el('[name=pq]');
let active,checked=false,simulated=null,busy=false,version=0;
const frozen=new Set();
function message(text) {feedback.replaceChildren(document.createTextNode(text));}
function refresh() {
  version++;
  active=null;checked=false;simulated=null;busy=false;
  info.textContent='';classical.value='';file.value='';message('');
  for(const b of panel.querySelectorAll('button')) b.disabled=false;
  el('.control-signatures').hidden=true;button('simulate').hidden=true;button('send').hidden=true;
  panel.hidden=draftPane.hidden||!json.textContent;
  if(!panel.hidden)try{active=prepareAction(JSON.parse(json.textContent));}catch{panel.hidden=true;}
}
new MutationObserver(refresh).observe(draftPane,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
refresh();
async function rpc(method,params=[]) {
  const res=await fetch('https://rpc.mainnet.chain.robinhood.com',{method:'POST',headers:{'content-type':'application/json'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000),body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  expect(res.ok,'Robinhood RPC is unavailable.');const j=await res.json();
  expect(!j.error && Object.hasOwn(j,'result'),'Robinhood rejected the read or transaction simulation. Check the draft and wallet.');
  return j.result;
}
async function account(request) {
  const w=window.ethereum;
  expect(w?.request,'Open this page in a browser with an EVM wallet to sign or relay.');
  expect(BigInt(await w.request({method:'eth_chainId'}))===4663n,'Select Robinhood Chain mainnet (4663) in your wallet.');
  const [from]=await w.request({method:request?'eth_requestAccounts':'eth_accounts'});
  expect(from,'Connect the wallet that will sign or pay the transaction fee.');
  return getAddress(from);
}
function invalidate() {simulated=null;button('send').hidden=true;}
classical.addEventListener('input',invalidate);file.addEventListener('change',invalidate);
async function loadPQ(digest) {
  const input=file.files[0];expect(input && input.size<25000,'Choose a signed post-quantum JSON file.');
  const q=JSON.parse(await input.text());expect(q.digest===digest && isHexString(q.signature,7856),'The post-quantum signature file does not match this digest.');return q.signature;
}
function receiptLink(hash){
  const a=document.createElement('a');a.href='https://robin.etherscan.io/tx/'+hash;a.textContent='View transaction on Robinhood';a.rel='noopener noreferrer';
  feedback.append(' ',a);
}
panel.addEventListener('click',async event=>{
  const op=event.target.closest('button')?.dataset.op;
  if(!op||busy||!active)return;
  const rev=version,action=active;
  const current=()=>expect(rev===version && !draftPane.hidden,'The draft changed. Review the new action.');
  let broadcastStarted=false,writeKey;
  const stillCurrent=()=>rev===version;
  busy=true; for(const b of panel.querySelectorAll('button'))b.disabled=true;
  try{
    current();message('Reading the controller on Robinhood…');
    const s=await inspectAction(action,rpc,pins.ControlsController);current();
    const isPause=action.action==='pause';
    info.textContent=['Controller '+action.controller,'Target '+action.target,'Wallet signer '+s.owner,'Post-quantum public key '+s.pk,'Responder '+s.responder,'Block '+s.blockNumber,action.digest?'Approval digest '+action.digest:'Immediate responder pause'].join('\n');
    if(op==='inspect') {
      checked=true;invalidate();el('.control-signatures').hidden=isPause;button('simulate').hidden=false;
      message(isPause?'Only the listed responder can send this pause.':'Review the draft and digest above. Either signature can be collected first.');
      return;
    }
    expect(checked,'Check the live configuration first.');
    const from=await account(op!=='send');current();
    if(op==='sign'){
      expect(!isPause && from===s.owner,'Connect the wallet identified as the controller’s ECDSA signer.');invalidate();
      const sig=await window.ethereum.request({method:'eth_signTypedData_v4',params:[from,JSON.stringify(action.typedData)]});current();
      expect(isHexString(sig,65) && verifyTypedData(action.domain,action.schema,action.payload,sig)===s.owner,'The wallet signature did not match this draft.');
      classical.value=sig;message('Wallet approval ready. This signature can be relayed with its matching post-quantum approval.');return;
    }
    if(isPause)expect(from===s.responder,'Only the configured emergency responder can send a pause.');
    const transaction=assemble(action,s,classical.value.trim(),isPause?null:await loadPQ(action.digest));current();
    const tx={...transaction,from};
    await rpc('eth_call',[tx,'latest']);
    const gas=BigInt(await rpc('eth_estimateGas',[tx]));current();
    writeKey=[from,action.controller,action.digest||('pause-'+s.pauseEpoch)].join(':');
    expect(!frozen.has(writeKey),'This submission was already handed to the wallet. Check wallet activity before retrying.');
    if(op==='simulate'){
      simulated={id:writeKey,data:tx.data};button('send').hidden=false;
      message('Simulation passed. Estimated gas '+gas.toLocaleString()+'. The wallet will review a zero-ETH call to '+tx.to+'.');return;
    }
    expect(op==='send' && simulated?.id===writeKey && simulated.data===tx.data,'Run a new simulation after changing the wallet, draft or signatures.');
    expect(await account(false)===from,'Wallet changed. Simulate again.');current();
    frozen.add(writeKey);broadcastStarted=true;button('send').hidden=true;
    const hash=await window.ethereum.request({method:'eth_sendTransaction',params:[{...tx,chainId:'0x1237'}]});
    expect(isHexString(hash,32),'No transaction hash returned.'); current();message('Submitted. The receipt will show whether the action succeeded.');receiptLink(hash);
  }catch(error){
    if(broadcastStarted && error.code===4001)frozen.delete(writeKey);
    if(stillCurrent())message(broadcastStarted && error.code!==4001?'Submission status is uncertain. Check your wallet’s activity before sending again.':
      error.code===4001?'Your wallet declined the request.':String(error.message||'Could not complete this review.').slice(0,220));
  }finally{if(stillCurrent()){busy=false;for(const b of panel.querySelectorAll('button'))b.disabled=false;}}
});
}
if(typeof document!=='undefined') {
  const root=document.getElementById('controls-wallet-mount');
  if(root) mount(root);
}
