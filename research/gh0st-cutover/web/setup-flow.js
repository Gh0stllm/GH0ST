// Local journal stores only public approvals, reviewed calldata and submitted hashes.
// The two receipts are checked against Robinhood again whenever a visitor resumes.
const storageKey = 'gh0st.cutover.project-setup.v1';
const explorer = 'https://robin.etherscan.io';
const hashPattern = /^0x[\da-f]{64}$/i;
const sample = '0xD3eB516155D9c3896025A2f8c00190dCb3334BE9';
function node(tag,text,cls) {
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function button(text,id,style) {
  const el=node('button',text,style); el.type='button'; el.dataset.setupOp=id; return el;
}
function link(text,url) {
  const el=node('a',text); el.href=url;el.rel='noopener noreferrer';return el;
}
function rows(entries) {
  const dl=node('dl',undefined,'setup-review-list');
  for(const [label,value] of entries){
    const row=node('div'); const dd=node('dd');
    if(value instanceof Node)dd.append(value); else dd.textContent=String(value);
    row.append(node('dt',label),dd);dl.append(row);
  }
  return dl;
}

function getSaved() {
  try { return JSON.parse(localStorage.getItem(storageKey)); } catch { return null; }
}
function requireState(ok,message) { if(!ok)throw Error(message); }
function changedWallet(wallet,fn) {
  wallet?.on?.('accountsChanged',fn);wallet?.on?.('chainChanged',fn);
}
const sameAddress=(a,b)=>typeof a==='string' && typeof b==='string' && a.toLowerCase()===b.toLowerCase();
function actionName(step){return step.id==='deploy'?'Deploy controller':'Hand off permission';}
const statusNames={
  supported:'Supported',ready:'Ready',compatible:'Compatible',active:'Already protected',protected:'Already protected',
  installed:'Already installed',unavailable:'Unavailable',unknown:'Needs review',unresolved:'Needs review',
  incompatible:'Incompatible',missing:'Unavailable','needs-review':'Needs review','not-supported':'Unavailable'
};
function statusName(value){return statusNames[value]||String(value||'Needs review').replaceAll(/[-_]/g,' ');}

export function mountSetupWizard(root,api) {
  const el=selector=>root.querySelector(selector);
  const message=el('#setup-message'), tokenField=el('#setup-token'),fit=el('#setup-fit'),keyRoot=el('#setup-keys');
  const reviewRoot=el('#setup-review'),journalRoot=el('#setup-journal'),resumeRoot=el('#setup-resume');
  let panel='token',report=null,keys=null,keyPanel=null,plan=null,records=[],receipts=[],quote=null;
  let busy=false,ticket=0,failedStep=null,history=[];
  function announce(text,error=false){message.textContent=text;message.dataset.error=String(error);}
  function stage(value,focus=true) {
    panel=value;
    for(const p of root.querySelectorAll('[data-panel]'))p.hidden=p.dataset.panel!==value;
    for(const p of root.querySelectorAll('[data-progress]')){
      if(p.dataset.progress===value)p.setAttribute('aria-current','step');else p.removeAttribute('aria-current');
    }
    if(focus)el('[data-panel="'+value+'"] h3').focus({preventScroll:true});
  }
  function loadSigners(initialState=null){
    keyPanel?.destroy();keyRoot.replaceChildren();keys=null;
    stage('keys');announce('');el('#setup-prepare').disabled=true;
    keyPanel=api.mountSetupKeys(keyRoot,{token:report.token,initialState,onReady:state=>{
      keys=state;el('#setup-prepare').disabled=busy || !state;
    }});
  }
  function setBusy(value) {
    busy=value; root.setAttribute('aria-busy',String(value));
    tokenField.readOnly=value;
    for(const b of root.querySelectorAll('#setup-inspect button,#setup-example,#setup-continue,#setup-change-token,#setup-back-keys,#setup-journal button,#setup-resume button'))b.disabled=value;
    el('#setup-prepare').disabled=value || !keys;
    if(!value)updateConfirm();
  }
  function run(task) {
    if(busy)return;
    setBusy(true);
    Promise.resolve().then(task).catch(error=>{
      const txt=error?.code===4001?'Wallet request declined.':String(error?.message||'This request could not be completed.').slice(0,350);
      announce(txt,true);
    }).finally(()=>setBusy(false));
  }
  function verifyPublicBinding() {
    requireState(plan && keys && plan.chainId===4663 && typeof plan.digest==='string' && hashPattern.test(plan.digest),'Saved review has an invalid chain or plan.');
    api.checkPlan(plan);
    api.verifySetupKeys(keys,plan.token);
    requireState(sameAddress(keys.ownerECDSA,plan.owner)&&String(keys.pqPublicKey).toLowerCase()===String(plan.pqPublicKey).toLowerCase(),'The key proofs and reviewed controller do not match.');
    requireState(Array.isArray(plan.steps)&&plan.steps.length===2&&plan.steps[0].id==='deploy'&&plan.steps[1].id==='handoff','Unexpected setup steps.');
  }
  function save() {
    const serialized=JSON.stringify({version:1,plan,keys,records,history});
    try{
      localStorage.setItem(storageKey,serialized);
      requireState(localStorage.getItem(storageKey)===serialized,'Storage verification failed.');
    }catch{throw Error('Allow local storage in this browser so the wallet request and receipt can be recovered after a reload.');}
  }
  function journalForSamePlan(){
    const saved=getSaved();
    requireState(saved?.plan?.digest===plan?.digest,'The saved review changed in another tab. Reload to recover the latest status.');
    return saved;
  }
  function recordsMatchDisk(){
    requireState(JSON.stringify(journalForSamePlan().records)===JSON.stringify(records),'Transaction progress changed in another tab. Reload and check its receipt.');
  }
  function offerResume(){
    const data=getSaved();resumeRoot.replaceChildren();resumeRoot.hidden=!data?.plan?.digest;
    if(resumeRoot.hidden)return;
    resumeRoot.append(node('p','A public setup review for '+data.plan.token+' is saved in this browser.'),button('Resume saved review','resume'));
  }
  function showFit(state) {
    fit.replaceChildren();fit.hidden=false;const meta=node('p',undefined,'setup-fit-meta');
    meta.append(link('Robinhood block '+Number(state.blockNumber).toLocaleString('en-US'),explorer+'/block/'+state.blockNumber));
    if(state.blockHash)meta.title=state.blockHash;
    const grid=node('div',undefined,'setup-fit-grid');
    for(const c of state.controls){
      const item=node('div',undefined,'setup-fit-item'),head=node('div');
      head.append(node('h4',c.label),node('span',statusName(c.status),'setup-fit-status'));
      item.append(head,node('p',c.detail));grid.append(item);
    }
    fit.append(meta,node('p',state.reason,'setup-note'),grid);
    if(state.authority)fit.append(rows([['Current authority',link(state.authority,explorer+'/address/'+state.authority)]]));
    if(!state.ready){
      const a=link('Explore mint and upgrade authority','#checker');
      a.addEventListener('click',()=>{const input=document.getElementById('checker-address');if(input){input.value=state.token;input.dispatchEvent(new Event('input',{bubbles:true}));}});
      fit.append(a);
    }
    el('#setup-continue').hidden=!state.ready;
  }
  function clearResult() {
    ticket++;report=null;keys=null;fit.hidden=true;fit.replaceChildren();el('#setup-continue').hidden=true;
    tokenField.removeAttribute('aria-invalid');announce('');
  }
  async function inspect(){
    clearResult();
    let token;
    try{token=api.getAddress(tokenField.value.trim());}catch{tokenField.setAttribute('aria-invalid','true');throw Error('Enter a Robinhood contract address with 40 hexadecimal characters after 0x. Check its capitalization.');}
    const version=ticket;announce('Reading contract permissions on Robinhood…');
    const result=await api.inspectToken(api.rpc,token);
    if(ticket!==version)return;
    requireState(sameAddress(result.token,token)&&Array.isArray(result.controls)&&result.controls.length>0,'Incomplete permission report.');
    report=result;tokenField.value=result.token;showFit(result);announce('');
  }
  function wallet() {
    const w=api.wallet();
    requireState(w?.request,'Open this page in a browser with an EVM wallet to continue.');
    return w;
  }
  async function connectedAccount(request) {
    const w=wallet();
    requireState(BigInt(await w.request({method:'eth_chainId'}))===4663n,'Select Robinhood mainnet (chain 4663) in your wallet.');
    const accounts=await w.request({method:request?'eth_requestAccounts':'eth_accounts'});
    requireState(accounts?.length,'Connect your project’s current token admin wallet.');
    return api.getAddress(accounts[0]);
  }
  async function prepare(){
    requireState(keys && report?.ready,'Complete the token and both key checks first.');
    api.verifySetupKeys(keys,report.token);
    const existing=getSaved();
    requireState(!existing?.records?.some(Boolean),'Resume the saved transaction from this browser before preparing another deployment.');
    announce('Checking the current admin and preparing both transactions…');
    const account=await connectedAccount(true);
    const result=await api.createPlan(api.rpc,{token:report.token,account,owner:keys.ownerECDSA,pqPublicKey:keys.pqPublicKey});
    plan=result;records=[null,null];receipts=[];history=[];failedStep=null;quote=null;verifyPublicBinding();
    save();keyPanel?.destroy();keyPanel=null;stage('review');resumeRoot.hidden=true;
    renderReview();announce('Review each transaction below. Preparing this review has spent no ETH.');
  }
  function next(){return receipts.length;}
  function updateConfirm() {
    const send=el('[data-setup-op=sign]');
    if(send)send.disabled=busy || !quote || !el('#setup-ack')?.checked;
    const reset=el('[data-setup-op=declined]');
    if(reset)reset.disabled=busy || !el('#setup-declined')?.checked;
  }
  function resetQuote(){
    quote=null;const ack=el('#setup-ack');if(ack)ack.checked=false;
    if(panel==='review'&&plan)renderJournal();
  }
  function details(label,content){
    const box=node('details');box.append(node('summary',label),content);return box;
  }
  function renderReview() {
    reviewRoot.replaceChildren();
    // Wallet account and token contract are distinct from the two immutable signers.
    const items=[['Token',plan.token],['Current admin / gas payer',plan.account],['Wallet signing key',plan.owner],
      ['Post-quantum public key',plan.pqPublicKey],['New controller',plan.controller],['Signature verifier',plan.verifier],['Network','Robinhood mainnet · 4663']];
    reviewRoot.append(rows(items),node('p','Both signing keys are fixed at deployment. Losing either key can permanently lock the protected actions. Confirm your backups before signing.','setup-note'));
    for(const [i,step] of plan.steps.entries()){
      const box=node('div',undefined,'setup-tx');
      box.append(node('h4',(i+1)+'. '+actionName(step)),node('p',step.description,'setup-note'));
      const extra=node('div');extra.append(rows([['From',plan.account],['To',step.to||'New contract'],['Nonce',step.nonce],['Value','0 ETH']]),node('pre',step.data));
      box.append(details('Inspect transaction fields and calldata',extra));reviewRoot.append(box);
    }
    reviewRoot.append(details('Review fingerprint',node('code',plan.digest)));
    renderJournal();
  }
  function renderJournal() {
    journalRoot.replaceChildren();
    const i=next();
    el('#setup-back-keys').hidden=records.some(Boolean);
    for(const [index,r] of receipts.entries()){
      const p=node('p',undefined,'setup-note');p.append(link(actionName(plan.steps[index])+' confirmed in block '+r.blockNumber,explorer+'/tx/'+r.hash));journalRoot.append(p);
    }
    if(i===plan.steps.length){
      journalRoot.append(node('h4','Handoff confirmed'),node('p','Robinhood has recorded your controller deployment and authority handoff. Save this review with the receipts.','setup-note'));
      if(plan.profile==='controls'){
        const a=link('Manage your controller','#controls');
        a.addEventListener('click',()=>{
          for(const [name,val] of [['controller',plan.controller],['proxy',plan.token]]){
            const field=document.querySelector('#control-form [name='+name+']');
            if(field){field.value=val;field.dispatchEvent(new Event('input',{bubbles:true}));}
          }
        });journalRoot.append(a);
      }else{journalRoot.append(link('Open the signing companion for this mint controller','keys.html'));}
      const actions=node('div',undefined,'setup-actions');actions.append(button('Set up another token','new','setup-link'));journalRoot.append(actions);
      return;
    }
    if(failedStep?.index===i){
      const note=node('p',undefined,'setup-note');
      note.append(link('View reverted transaction',explorer+'/tx/'+failedStep.hash));
      journalRoot.append(node('h4','Transaction reverted'),note,node('p',i===0?'The deployment failed. Check your wallet activity and start a fresh review at the current nonce.':'The deployment succeeded but the token handoff reverted. Recheck eligibility and review new handoff calldata for the existing controller.','setup-note'),
        button(i===0?'Start a new deployment review':'Prepare handoff again','renew','setup-primary'));
      return;
    }
    const record=records[i];
    if(record){
      journalRoot.append(node('h4',record.hash?'Check submitted transaction':'Wallet request in progress'));
      if(record.hash)journalRoot.append(link('View submitted transaction',explorer+'/tx/'+record.hash));
      journalRoot.append(node('p','Check Robinhood or paste the hash from wallet activity to recover this step. This check spends no ETH.','setup-note'));
      const field=node('input');field.id='setup-manual-hash';field.placeholder='0x…';field.spellcheck=false;field.autocomplete='off';
      const label=node('label','Transaction hash from wallet (optional)');label.htmlFor=field.id;
      const row=node('div',undefined,'setup-input-row');row.append(field,button('Check receipt','check','setup-primary'));journalRoot.append(label,row);
      if(i===1)journalRoot.append(button('Recheck consumed handoff nonce','refresh-handoff','setup-link'));
      if(!record.hash){
        const box=node('details');box.append(node('summary','My wallet rejected the request'));
        const content=node('label',undefined,'setup-confirm'),cb=node('input');cb.type='checkbox';cb.id='setup-declined';
        content.append(cb,' I confirmed in my wallet that the request was rejected before broadcast.');
        const retry=button('Return to transaction review','declined');retry.disabled=true;box.append(content,retry);journalRoot.append(box);
      }
      return;
    }
    journalRoot.append(node('h4',i===0?'Controller deployment':'Authority handoff'));
    if(!quote){
      const actions=node('div',undefined,'setup-actions');
      actions.append(button('Simulate '+(i===0?'deployment':'handoff'),'simulate','setup-primary'));
      if(i===1)actions.append(button('Recheck consumed handoff nonce','refresh-handoff','setup-link'));
      journalRoot.append(actions);return;
    }
    journalRoot.append(rows([['Simulation block',quote.blockNumber],['Estimated gas',quote.gas],['Estimated fee',api.formatEther(quote.estimatedFeeWei)+' ETH'],
      ['Maximum fee in wallet request',api.formatEther(quote.maxFeeWei)+' ETH']]));
    const label=node('label',undefined,'setup-confirm'),check=node('input');check.type='checkbox';check.id='setup-ack';
    label.append(check,' I reviewed this '+(i===0?'deployment and both public keys.':'authority handoff and its effect on the old admin.'));
    const send=button(i===0?'Review deployment in wallet':'Review handoff in wallet','sign','setup-primary');send.disabled=true;
    journalRoot.append(label,send);
  }
  async function readReceipts(manual=''){
    verifyPublicBinding();recordsMatchDisk();
    const checked=[];failedStep=null;
    for(let i=0;i<plan.steps.length;i++){
      const record=records[i];if(!record)break;
      let hash=record.hash;
      try {
      if(i===receipts.length && manual){
        requireState(hashPattern.test(manual),'Enter a full 32-byte transaction hash.');
        requireState(!hash || hash.toLowerCase()===manual.toLowerCase(),'This step already has a different transaction hash. Inspect the saved receipt.');
        hash=manual;
      }
      if(!hash){
        const recovered=await api.recoverStep(api.rpc,plan,i);
        if(recovered.status==='found')hash=recovered.hash;
      }
      if(!hash)break;
      const r=await api.verifyReceipt(api.rpc,plan,i,hash);
      if(r.status!=='confirmed')break;
      recordsMatchDisk();
      records[i]={attempted:true,hash};save();
      checked.push({...r,hash});
      } catch(error) {
        if(error?.code!=='CUTOVER_MINED_REVERT' || !hashPattern.test(error.hash))throw error;
        recordsMatchDisk();records[i]={attempted:true,hash:error.hash};save();
        failedStep={index:i,hash:error.hash,blockNumber:error.blockNumber};break;
      }
    }
    receipts=checked;quote=null;renderJournal();
  }
  async function resume(){
    const saved=getSaved();
    requireState(saved?.version===1 && Array.isArray(saved.records) && saved.records.length===2,'This browser has no recognizable saved review.');
    requireState(saved.records.every(record=>record===null || (record?.attempted===true && (!record.hash||hashPattern.test(record.hash)))),'The saved wallet history is invalid.');
    plan=saved.plan;keys=saved.keys;records=saved.records;history=Array.isArray(saved.history)?saved.history:[];receipts=[];failedStep=null;quote=null;verifyPublicBinding();
    // Only read chain-verified transaction data to advance the workflow.
    stage('review');resumeRoot.hidden=true;renderReview();
    announce('Checking the saved review and transaction receipts on Robinhood…');
    await readReceipts();
    announce(failedStep?'A matching transaction reverted. Review the available recovery step.':receipts.length===2?'Deployment and handoff receipts verified.':'Review restored. Check the next step before signing.');
  }
  async function simulate(){
    // An explicit fresh quote is required before each wallet submission.
    quote=null;renderJournal();
    verifyPublicBinding();recordsMatchDisk();
    requireState(sameAddress(await connectedAccount(true),plan.account),'Connect the reviewed token admin and gas payer before simulating.');
    await readReceipts();
    const i=next();requireState(i<2 && !records[i],'A wallet request already exists for this step.');
    announce('Simulating the exact transaction on Robinhood…');
    const stepReview=await api.reviewStep(api.rpc,plan,i);
    requireState(stepReview.planDigest===plan.digest && stepReview.stepIndex===i,'The simulation returned a different plan.');
    recordsMatchDisk();quote=stepReview;renderJournal();announce('Simulation passed. Review the fee and exact transaction before opening your wallet.');
  }
  async function sign(){
    verifyPublicBinding();recordsMatchDisk();
    const expected=quote,i=next();requireState(expected && el('#setup-ack')?.checked && !records[i],'Simulate and review this transaction first.');
    requireState(sameAddress(await connectedAccount(false),plan.account),'The selected admin changed. Reconnect and simulate again.');
    quote=null;renderJournal();
    let called=false;
    async function walletRpc(method,params=[]) {
      if(method!=='eth_sendTransaction')return wallet().request({method,params});
      verifyPublicBinding();recordsMatchDisk();
      requireState(!records[i] && !called,'This step was already sent to the wallet.');
      records[i]={attempted:true};save();called=true;renderJournal();
      announce('Review this transaction in your wallet. This page will retain the request if the wallet disconnects.');
      const hash=await wallet().request({method,params});
      requireState(hashPattern.test(hash),'Wallet returned no usable hash. Check wallet activity before continuing.');
      records[i]={attempted:true,hash};save();return hash;
    }
    try{
      // A tab lock covers simultaneous prompts on the same browser. The reviewed
      // wallet nonce is also pinned in both transactions by the planner.
      const doSign=()=>api.signStep(walletRpc,api.rpc,plan,i,expected);
      if(navigator.locks)await navigator.locks.request(storageKey,{ifAvailable:true},lock=>{
        requireState(lock,'A Cutover signing request is open in another tab.');return doSign();
      });else await doSign();
      await readReceipts();
      announce(next()>i?(i===1?'Authority handoff verified on Robinhood.':'Deployment verified. Review the separate handoff next.'):'Submitted to Robinhood. Check its receipt to continue.');
    }catch(error){
      if(called && !records[i]?.hash && error?.code===4001){records[i]=null;save();}
      renderJournal();
      if(called && error?.code!==4001)throw Error('Wallet request recorded. Check the receipt or recover the transaction hash from wallet activity before proceeding.');
      throw error;
    }
  }
  function newProject() {
    if(plan&&records.some(Boolean))requireState(next()===2 || failedStep?.index===0,'Finish or recover this setup before starting another.');
    if(plan && getSaved()?.plan?.digest===plan.digest)localStorage.removeItem(storageKey);
    keyPanel?.destroy();keyPanel=null;plan=null;keys=null;records=[];receipts=[];quote=null;
    tokenField.value='';failedStep=null;history=[];clearResult();offerResume();stage('token');
  }
  function download(){
    verifyPublicBinding();
    const blob=new Blob([JSON.stringify({kind:'gh0st-cutover-public-setup-review',plan,keys,submissions:records,confirmedReceipts:receipts,previousHandoffReviews:history},null,2)+'\n'],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=link('Download',url);a.download='cutover-project-'+plan.token+'.json';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  tokenField.addEventListener('input',clearResult);
  el('#setup-inspect').addEventListener('submit',event=>{event.preventDefault();run(inspect);});
  el('#setup-example').addEventListener('click',()=>{tokenField.value=sample;run(inspect);});
  el('#setup-continue').addEventListener('click',()=>{if(report?.ready&&!busy)loadSigners();});
  el('#setup-change-token').addEventListener('click',()=>{if(!busy){keyPanel?.destroy();keyPanel=null;keys=null;stage('token');announce('');}});
  el('#setup-prepare').addEventListener('click',()=>run(prepare));
  el('#setup-back-keys').addEventListener('click',()=>run(async()=>{
    requireState(!records.some(Boolean),'An irreversible transaction is recorded. Continue with its verified signers.');recordsMatchDisk();
    const savedKeys=keys;
    report=await api.inspectToken(api.rpc,plan.token);requireState(report.ready,'The target changed. Recheck its permissions first.');
    localStorage.removeItem(storageKey);plan=null;quote=null;receipts=[];records=[];loadSigners(savedKeys);
  }));
  el('#setup-download').addEventListener('click',()=>run(download));
  root.addEventListener('change',event=>{if(['setup-ack','setup-declined'].includes(event.target.id))updateConfirm();});
  root.addEventListener('click',event=>{
    const op=event.target.closest('[data-setup-op]')?.dataset.setupOp;if(!op)return;
    run(async()=>{
      if(op==='resume')return resume();
      if(op==='new')return newProject();
      if(op==='renew'||op==='refresh-handoff'){
        await readReceipts();
        if(op==='renew'){
          requireState(failedStep,'The reverted transaction must be verified first.');
          if(failedStep.index===0)return newProject();
        }
        requireState(next()===1 && receipts[0]?.hash,'The original deployment must be confirmed and handoff outstanding.');
        const original=plan,previous={planDigest:plan.digest,handoffNonce:plan.steps[1].nonce,submitted:records[1],confirmedRevert:failedStep};
        const updated=await api.resumeHandoff(api.rpc,original,receipts[0].hash);
        recordsMatchDisk();plan=updated;verifyPublicBinding();history.push(previous);
        records[1]=null;quote=null;failedStep=null;save();renderReview();
        announce('New handoff review ready for the existing controller. Check both keys and simulate the new transaction.');return;
      }
      if(op==='simulate')return simulate();
      if(op==='sign')return sign();
      if(op==='check'){
        const manual=el('#setup-manual-hash')?.value.trim()||'';
        await readReceipts(manual);
        announce(failedStep?'A matching transaction reverted. Review the available recovery step.':next()===2?'Deployment and handoff receipts verified.':records[next()]?'No confirmed matching receipt yet. Check your wallet activity and try again.':'Receipt verified. Review the next transaction.');return;
      }
      if(op==='declined'){
        requireState(el('#setup-declined')?.checked,'Confirm the wallet explicitly rejected the transaction.');
        const i=next();recordsMatchDisk();requireState(records[i]?.attempted&&!records[i].hash,'A transaction hash already exists.');
        const recovered=await api.recoverStep(api.rpc,plan,i);
        requireState(recovered.status!=='found','A matching transaction exists. Check its receipt.');
        // Never clear the journal on a lack of evidence alone. Require both the
        // user’s wallet rejection and a fresh positive simulation at the exact nonce.
        await api.reviewStep(api.rpc,plan,i);recordsMatchDisk();
        records[i]=null;save();quote=null;renderJournal();announce('Wallet rejection recorded. Simulate this step again to review it.');
      }
    });
  });
  changedWallet(api.wallet(),()=>{if(quote){resetQuote();announce('The wallet or network changed. Simulate again before signing.',true);}});
  offerResume();
}
