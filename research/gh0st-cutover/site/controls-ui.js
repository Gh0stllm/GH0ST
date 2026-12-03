// The builder produces a review file. Only the separate operator signing flow submits an action.
const chainId = 4663;
const explorer = 'https://robin.etherscan.io';
const addressPattern = /^0x[0-9a-f]{40}$/i;
const hashPattern = /^0x[0-9a-f]{64}$/i;
const zero = /^0x0+$/i;
const validAddress = value => typeof value === 'string' && addressPattern.test(value) && !zero.test(value);
const decimal = value => /^(0|[1-9][0-9]*)$/.test(value) && value.length <= 78 && BigInt(value) < 2n ** 256n;
const policies = {
  upgrade:{
    title:'Approve an upgrade', description:'Bind the new implementation, its runtime code hash and the initialization bytes to the same approval.',
    receipts:[['rejectUpgrade','Former administrator rejected'],['upgrade','Two-key upgrade']]
  },
  role:{
    title:'Change a mint role',description:'Grant or revoke the fixed MINTER_ROLE for one account. Upgrades and role administration stay separate from the mint grant.',
    receipts:[['rejectGrant','Former administrator rejected'],['grant','Grant mint role'],['mint','Mint with role'],['revoke','Revoke mint role'],['rejectMint','Mint after revocation rejected']]
  },
  fee:{
    title:'Set a protocol fee',description:'Approve the fee rate and the wallet that receives it together. This controller caps the rate at 100 basis points, or 1%.',
    receipts:[['rejectFee','Former administrator rejected'],['setFee','Two-key fee change'],['feeTransfer','Transfer with fee']]
  },
  emergency:{
    title:'Pause or reopen',description:'The designated responder can pause immediately. Reopening requires two signatures for the specific pause cycle.',
    receipts:[['pause','Emergency pause'],['rejectPausedTransfer','Transfer while paused rejected'],['rejectReopen','Single-user reopen rejected'],['reopen','Two-key reopen'],['resumeTransfer','Transfer after reopening']]
  }
};

const sequence = ['funding','deployV1','deployV2','deployProxy','deployController','handoff',
  ...Object.values(policies).flatMap(p => p.receipts.map(([id])=>id)),'refund'];
const byId = id => document.getElementById(id);
const form = byId('control-form');
const message = byId('control-message');
const fields = byId('control-action-fields');
let currentPolicy = 'upgrade';
let latestDraft = '';
let proofState = 'loading';
let proof = null;
let pendingRead;
let editVersion=0;

function requireProof(condition) {
  if (!condition) throw Error('Inconsistent controls evidence.');
}

function readProof(data) {
  requireProof(data && data.chainId === chainId && data.suite === 'cutover-controls' && data.schemaVersion === 1);
  if (data.status === 'pending') {
    requireProof(Object.keys(data).sort().join(' ') === 'chainId schemaVersion status suite');
    return null;
  }
  requireProof(data.status === 'verified' && data.scope === 'mainnet' && Array.isArray(data.transactions));
  const addresses = ['v1','v2','proxy','controller'].map(k => data.addresses?.[k]);
  requireProof(addresses.every(validAddress) && new Set(addresses.map(a=>a.toLowerCase())).size === 4);
  const optionalRefund = data.transactions.at(-1)?.id === 'refund';
  const expected = optionalRefund ? sequence : sequence.slice(0,-1);
  requireProof(data.transactions.length === expected.length);
  const hashes = new Set(), blocks = new Map();
  let fee = 0n, previousBlock = 0;
  const integer = x => (typeof x === 'string' && decimal(x)) || (typeof x === 'number' && Number.isSafeInteger(x) && x >= 0);
  for (const [i,tx] of data.transactions.entries()) {
    requireProof(tx.id === expected[i] && tx.status === (tx.id.startsWith('reject') ? 0 : 1));
    requireProof(hashPattern.test(tx.hash) && !zero.test(tx.hash) && !hashes.has(tx.hash.toLowerCase()));
    hashes.add(tx.hash.toLowerCase());
    requireProof(Number.isSafeInteger(tx.blockNumber) && tx.blockNumber > 0 && tx.blockNumber >= previousBlock);
    requireProof(hashPattern.test(tx.blockHash) && !zero.test(tx.blockHash));
    requireProof(!blocks.has(tx.blockNumber) || blocks.get(tx.blockNumber) === tx.blockHash.toLowerCase());
    blocks.set(tx.blockNumber,tx.blockHash.toLowerCase());
    previousBlock = tx.blockNumber;
    requireProof(validAddress(tx.from) && (tx.id.startsWith('deploy') ? tx.to === null : validAddress(tx.to)));
    requireProof(integer(tx.gasUsed) && integer(tx.effectiveGasPriceWei) && integer(tx.feeWei));
    const gas = BigInt(tx.gasUsed), price = BigInt(tx.effectiveGasPriceWei);
    requireProof(gas > 0n && price > 0n && gas * price === BigInt(tx.feeWei));
    fee += gas * price;
  }
  requireProof(integer(data.feeWei) && fee === BigInt(data.feeWei));
  const snap=data.snapshots;
  const unit=10n**18n;
  requireProof(snap?.rejectUpgrade?.version==='1' && snap.upgrade?.version==='2');
  requireProof(snap.upgrade.implementation?.toLowerCase()===data.addresses.v2.toLowerCase() &&
    snap.upgrade.authority?.toLowerCase()===data.addresses.controller.toLowerCase());
  requireProof(decimal(snap.upgrade.supplyWei) && snap.upgrade.supplyWei===snap.rejectUpgrade.supplyWei &&
    snap.upgrade.holderBalanceWei===snap.rejectUpgrade.holderBalanceWei);
  requireProof(snap.rejectGrant?.hasMintRole===false && snap.grant?.hasMintRole===true &&
    snap.revoke?.hasMintRole===false && snap.rejectMint?.hasMintRole===false);
  requireProof(BigInt(snap.mint.supplyWei)-BigInt(snap.grant.supplyWei)===unit && snap.rejectMint.supplyWei===snap.mint.supplyWei);
  requireProof(snap.rejectFee?.feeBps==='0' && snap.setFee?.feeBps==='50' &&
    BigInt(snap.feeTransfer.feeBalanceWei)-BigInt(snap.setFee.feeBalanceWei)===unit/2n);
  requireProof(snap.pause?.paused===true && snap.rejectPausedTransfer?.paused===true && snap.rejectReopen?.paused===true &&
    snap.reopen?.paused===false && snap.resumeTransfer?.paused===false && snap.reopen?.pauseEpoch==='1');
  return data;
}

function node(tag,text,css) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (css) el.className = css;
  return el;
}

function showLedger() {
  const ledger=byId('controls-ledger');
  ledger.hidden=!proof;
  if(!proof)return;
  const labels=new Map([
    ['funding','Fund demo wallet'],['deployV1','Deploy version 1'],['deployV2','Deploy version 2'],
    ['deployProxy','Deploy managed proxy'],['deployController','Deploy two-key controller'],['handoff','Transfer control'],
    ...Object.values(policies).flatMap(policy=>policy.receipts),['refund','Return unused funding']
  ]);
  const fee=wei=>{
    const amount=String(wei).padStart(19,'0');
    const fraction=amount.slice(-18).replace(/0+$/,'');
    return amount.slice(0,-18)+(fraction?'.'+fraction:'');
  };
  const count=x=>Number(x).toLocaleString('en-US');
  byId('controls-ledger-title').textContent='All '+proof.transactions.length+' controls transactions';
  byId('controls-ledger-total').textContent=count(proof.transactions.reduce((total,row)=>total+BigInt(row.gasUsed),0n))+' gas used · '+fee(proof.feeWei)+' ETH in network fees';
  const table=node('table',undefined,'tx-table');
  table.setAttribute('aria-label','Full controls transaction ledger on Robinhood mainnet');
  const head=table.createTHead().insertRow();
  for(const title of ['Transaction','Outcome','Gas used','Fee (ETH)']){
    const th=node('th',title);th.scope='col';head.append(th);
  }
  const body=table.createTBody();
  for(const tx of proof.transactions){
    const row=body.insertRow(),link=node('a',labels.get(tx.id));link.href=explorer+'/tx/'+tx.hash;
    row.insertCell().append(link);row.insertCell().textContent=tx.status===1?'Confirmed':'Rejected';
    row.insertCell().textContent=count(tx.gasUsed);row.insertCell().textContent=fee(tx.feeWei);
  }
  byId('controls-ledger-rows').replaceChildren(table);
}

function showEvidence() {
  const area = byId('control-receipts'), state = byId('controls-proof-state');
  area.replaceChildren();
  const states = {loading:'Loading controls evidence',pending:'Awaiting controls receipts',error:'Controls evidence unavailable',verified:'Mainnet controls verified'};
  state.textContent = states[proofState];
  state.classList.toggle('live',proofState === 'verified');
  if (!proof) {
    area.append(node('p',proofState === 'pending' ? 'The four-control demonstration is awaiting confirmed Robinhood receipts.' :
      proofState === 'error' ? 'The controls receipt file could not be verified.' : 'Checking Robinhood demonstration evidence…'));
    if (proofState==='pending') {
      const repo='https://github.com/Gh0stllm/GH0ST/blob/research/gh0st-cutover/research/gh0st-cutover/controls/reports/';
      const links=node('div',undefined,'control-proof-links');
      for(const [label,file] of [['Local rehearsal','local.json'],['Mainnet gas estimate','mainnet-gas-review.json']]){
        const anchor=node('a',label);anchor.href=repo+file;links.append(anchor);
      }
      area.append(links);
    }
    return;
  }
  const ul = node('ul');
  for (const [id,label] of policies[currentPolicy].receipts) {
    const tx = proof.transactions.find(t=>t.id === id);
    const li = node('li'), a = node('a',label);
    a.href = explorer + '/tx/' + tx.hash;
    li.append(a,node('span',Number(tx.gasUsed).toLocaleString('en-US')+' gas'));
    ul.append(li);
  }
  const full = node('a','All controls receipts');full.href = 'controls-proof.json';
  const example = node('button','Use these demo addresses','control-example');
  example.type = 'button';
  example.addEventListener('click',()=>{
    form.elements.controller.value=proof.addresses.controller;
    form.elements.proxy.value=proof.addresses.proxy;
    clearDraft(); info('Demo controller and proxy filled. Check the current action values before preparing your review.');
  });
  const verifiedOutcome = {
    upgrade:'Version 1 moved to version 2. The original holder balance and total supply stayed the same.',
    role:'The new minter issued one CUTCTRL. After revocation, the same mint failed and supply stayed unchanged.',
    fee:'A 100 CUTCTRL transfer paid 0.5 CUTCTRL to the approved fee recipient.',
    emergency:'The responder paused the proxy. Two keys reopened pause epoch 1 and the transfer succeeded.'
  };
  area.append(node('p',verifiedOutcome[currentPolicy]),ul,full,node('br'),example);
}

function field(label,name,options={}) {
  const wrap = node('label',label);
  if (options.wide) wrap.className = 'wide';
  const input = node(options.choices ? 'select' : 'input');
  input.name=name;
  input.required=true;
  if (options.choices) {
    for (const [value,title] of options.choices) {
      const option = node('option',title);option.value=value;input.append(option);
    }
  } else {
    input.type = 'text';input.autocomplete='off';input.spellcheck=false;
    if (options.placeholder) input.placeholder=options.placeholder;
    if (options.number) input.inputMode='numeric';
    if (options.value) input.value=options.value;
  }
  wrap.append(input);
  return wrap;
}

function clearDraft() {
  ++editVersion;
  pendingRead?.abort();
  pendingRead=null;
  byId('control-read-state').disabled=byId('control-read-hash').disabled=false;
  latestDraft='';
  byId('control-draft').hidden=true;
  byId('control-json').textContent='';
  message.replaceChildren();
  delete message.dataset.error;
  form.querySelectorAll('[aria-invalid=true]').forEach(el=>el.removeAttribute('aria-invalid'));
}

function info(text,error=false) {
  message.textContent=text;
  if (error) message.dataset.error='true'; else delete message.dataset.error;
}

function mode() { return form.elements.operation?.value || currentPolicy; }

function updateEmergency() {
  const pause=mode()==='pause';
  byId('control-window').hidden=pause;
  const epoch=form.elements.pauseEpoch;
  if (epoch) {epoch.parentElement.hidden=pause;epoch.disabled=pause;}
  byId('control-read-hash').hidden=currentPolicy!=='upgrade';
  byId('control-requirement').textContent=pause ? 'Responder wallet signature' : 'Wallet + post-quantum signature';
}

function selectPolicy(next) {
  currentPolicy=next;
  const p=policies[next];
  byId('control-name').textContent=p.title;
  byId('control-explanation').textContent=p.description;
  byId('control-panel').setAttribute('aria-labelledby','control-tab-'+next);
  document.querySelectorAll('.control-tabs button').forEach(button=>{
    const selected=next===button.dataset.policy;
    button.setAttribute('aria-selected',String(selected)); button.tabIndex=selected ? 0 : -1;
  });
  clearDraft();
  fields.replaceChildren();
  if (next==='upgrade') fields.append(
    field('New implementation address','implementation',{wide:true,placeholder:'0x…'}),
    field('Implementation runtime code hash (Keccak-256)','codeHash',{wide:true,placeholder:'0x…'}),
    field('Initialization calldata','initData',{wide:true,value:'0x'})
  );
  if (next==='role') fields.append(
    field('Mint-role action','operation',{choices:[['grant','Grant mint role'],['revoke','Revoke mint role']]}),
    field('Account receiving or losing the role','account',{placeholder:'0x…'})
  );
  if (next==='fee') fields.append(
    field('Fee rate in basis points (0 to 100)','bps',{number:true,placeholder:'50 = 0.5%'}),
    field('Fee recipient address','recipient',{placeholder:'0x…'})
  );
  if (next==='emergency') fields.append(
    field('Emergency action','operation',{choices:[['pause','Pause immediately'],['reopen','Reopen with both keys']]}),
    field('Current pause epoch','pauseEpoch',{number:true,placeholder:'Current pause cycle'})
  );
  updateEmergency();
  showEvidence();
}

function fail(el,text) {
  el.setAttribute('aria-invalid','true');
  el.focus();
  throw Error(text);
}
function value(name) {return form.elements[name].value.trim();}
function requireAddress(name,label) {
  const a=value(name);
  if (!validAddress(a)) fail(form.elements[name],label+' must be a nonzero 20-byte address beginning with 0x.');
  return a;
}
function uint(name,label,max=null) {
  const v=value(name);
  if (!decimal(v) || (max!==null && BigInt(v)>max)) fail(form.elements[name],label+' must be a whole number'+(max!==null?' from 0 to '+max:'')+'.');
  return v;
}

function createDraft() {
  const action=mode(), controller=requireAddress('controller','Controller address'), proxy=requireAddress('proxy','Proxy address');
  if (proxy.toLowerCase()===controller.toLowerCase()) fail(form.elements.proxy,'Use the separate managed proxy address.');
  const params={};
  if (action==='upgrade') {
    params.implementation=requireAddress('implementation','Implementation address');
    if ([proxy,controller].some(a=>a.toLowerCase()===params.implementation.toLowerCase())) fail(form.elements.implementation,'Choose the implementation contract deployed separately from the proxy and controller.');
    params.codeHash=value('codeHash');
    if (!hashPattern.test(params.codeHash) || zero.test(params.codeHash)) fail(form.elements.codeHash,'Enter the 32-byte Keccak-256 hash of the deployed implementation.');
    params.initData=value('initData');
    if (!/^0x(?:[0-9a-f]{2})*$/i.test(params.initData)) fail(form.elements.initData,'Initialization calldata must contain whole hex bytes, or 0x for an empty call.');
  } else if (action==='grant' || action==='revoke') params.account=requireAddress('account','Mint-role account');
  else if (action==='fee') {
    params.bps=uint('bps','Fee rate',100n);params.recipient=requireAddress('recipient','Fee recipient');
  } else if (action==='reopen') {
    params.pauseEpoch=uint('pauseEpoch','Pause epoch');
    if (params.pauseEpoch==='0') fail(form.elements.pauseEpoch,'Use the active pause epoch, starting at 1.');
  }
  const draft={schemaVersion:1,kind:'cutover-controls-draft',chainId,controller,proxy,action,params};
  if (action!=='pause') {
    draft.nonce=uint('nonce','Controller nonce');
    const raw=value('expiry');
    const expires=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw) ? Date.parse(raw+'Z') : NaN;
    if (!Number.isSafeInteger(expires) || expires<=Date.now()) fail(form.elements.expiry,'Choose a future expiry in UTC.');
    draft.expiry=String(Math.floor(expires/1000));
  }
  return draft;
}

form.addEventListener('submit',async event=>{
  event.preventDefault();clearDraft();
  const revision=editVersion;
  try {
    const draft=createDraft();
    const mixed=['controller','proxy','account','recipient','implementation'].filter(name=>{
      const el=form.elements[name];if(!el) return false;
      const raw=el.value.trim().slice(2);return /[a-f]/.test(raw) && /[A-F]/.test(raw);
    });
    if(mixed.length){
      const {getAddress}=await import('./controls-wallet.js');
      if(revision!==editVersion)return;
      for(const name of mixed){
        try {getAddress(form.elements[name].value.trim());}
        catch {fail(form.elements[name],'Check the capitalization of this mixed-case address.');}
      }
    }
    latestDraft=JSON.stringify(draft,null,2)+'\n';
    byId('control-json').textContent=latestDraft;
    byId('control-draft').hidden=false;
    info('Review ready. Copy or download the unsigned action.');
  } catch (error) {if(revision===editVersion)info(error.message,true);}
});
async function prefill(kind) {
  clearDraft();
  const job=new AbortController();
  pendingRead=job;
  try {
    const query={kind,controller:requireAddress('controller','Controller address'),proxy:requireAddress('proxy','Proxy address'),operation:mode()};
    if(kind==='hash')query.implementation=requireAddress('implementation','Implementation address');
    byId('control-read-state').disabled=byId('control-read-hash').disabled=true;
    info('Reading the current Robinhood block…');
    const {fetchControlValues}=await import('./controls-read.js');
    job.signal.throwIfAborted();
    const read=await fetchControlValues(query,job.signal);
    if(job!==pendingRead)return;
    if(kind==='hash') form.elements.codeHash.value=read.codeHash;
    else {
      if(read.nonce!==undefined)form.elements.nonce.value=read.nonce;
      if(query.operation==='reopen' && read.paused)form.elements.pauseEpoch.value=read.pauseEpoch;
      if(query.operation==='reopen' && !read.paused)form.elements.pauseEpoch.value='';
    }
    info(kind==='hash'?'Filled the implementation runtime hash.':
      query.operation==='pause'||query.operation==='reopen'?(read.paused?'Proxy paused at epoch '+read.pauseEpoch+'.':'Proxy is open.')+' Designated responder '+read.responder+'.':
      'Filled the current controller nonce.');
    const link=node('a','Robinhood block '+read.height.toLocaleString('en-US'));
    link.href=explorer+'/block/'+read.height;link.title=read.blockHash;
    message.append(document.createTextNode(' '),link);
  } catch(error) {
    if(!job.signal.aborted && pendingRead===job)
      info(error.name==='TimeoutError'?'Robinhood did not answer in time. Your entries have been kept.':error.message,true);
  } finally {
    if(pendingRead===job) {
      pendingRead=null;
      byId('control-read-state').disabled=byId('control-read-hash').disabled=false;
    }
  }
}
byId('control-read-state').addEventListener('click',()=>prefill('state'));
byId('control-read-hash').addEventListener('click',()=>prefill('hash'));
form.addEventListener('input',clearDraft);
form.addEventListener('change',()=>{
  clearDraft();
  if (currentPolicy==='emergency') updateEmergency();
});
byId('control-copy').addEventListener('click',async()=>{
  const text=latestDraft;
  if (!text) return;
  try {await navigator.clipboard.writeText(text);if (latestDraft===text) info('Review JSON copied.');}
  catch {if(latestDraft===text) info('Copy unavailable. Select the JSON or use Download JSON.');}
});
byId('control-export').addEventListener('click',()=>{
  if (!latestDraft) return;
  const url=URL.createObjectURL(new Blob([latestDraft],{type:'application/json'}));
  const download=document.createElement('a');download.href=url;download.download='cutover-'+mode()+'-review.json';download.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
});
const tabs=[...document.querySelectorAll('.control-tabs button')];
for(const [i,button] of tabs.entries()) {
  button.addEventListener('click',()=>selectPolicy(button.dataset.policy));
  button.addEventListener('keydown',event=>{
    const offset=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0;
    const index=event.key==='Home'?0:event.key==='End'?tabs.length-1:offset?(i+tabs.length+offset)%tabs.length:null;
    if(index===null) return;
    event.preventDefault();tabs[index].focus();selectPolicy(tabs[index].dataset.policy);
  });
}
form.elements.expiry.value=new Date(Date.now()+3_600_000).toISOString().slice(0,19);
selectPolicy('upgrade');
try {
  const response=await fetch('./controls-proof.json',{cache:'no-store',credentials:'omit',redirect:'error'});
  if (!response.ok) throw Error();
  proof=readProof(await response.json());
  proofState=proof?'verified':'pending';
} catch {proofState='error';}
showEvidence();
showLedger();
