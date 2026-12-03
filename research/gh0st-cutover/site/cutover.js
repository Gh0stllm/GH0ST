(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const steps = ['handoff','rejected','dual'];
  const labels = {
    funding:'Fund demonstration wallet', token:'Deploy demonstration token', controller:'Deploy mint controller',
    baseline:'Mint from original wallet', handoff:'Transfer mint permission', rejected:'Old wallet mint (reverted)',
    dual:'Mint with both signatures', refund:'Return unused ETH'
  };
  const descriptions = {
    handoff:{caption:'Role transfer',title:'Change who can mint.',copy:'The wallet transfers its mint permission to the controller. The token keeps its address and its supply.'},
    rejected:{caption:'Old wallet',title:'Test the former minter.',copy:'The original minter calls the same token directly, after the role transfer. The token checks the caller before it mints.'},
    dual:{caption:'Dual authorization',title:'Approve the same mint.',copy:'The controller checks the wallet signature and SLH-DSA signature against the same recipient, amount, nonce and expiry before calling the token.'}
  };
  const explorer = 'https://robin.etherscan.io/';
  const address = /^0x[0-9a-fA-F]{40}$/;
  const hash = /^0x[0-9a-fA-F]{64}$/;
  const uint = /^(0|[1-9][0-9]{0,77})$/;
  const knownVerifier='0x891b273174f1f29653841ff209111227cc3b7d72';
  const eq=(a,b)=>a.toLowerCase()===b.toLowerCase();
  let record=null, selected='handoff', receiptState='Awaiting mainnet receipts';
  function integer(value){
    if(typeof value==='number' && (!Number.isSafeInteger(value)||value<0)) throw Error('Invalid integer.');
    if((typeof value!=='number' && typeof value!=='string') || !uint.test(String(value))) throw Error('Invalid integer.');
    return BigInt(value);
  }
  function requireThat(condition){if(!condition)throw Error('Incomplete or inconsistent proof.');}
  function checkProof(p) {
    requireThat(p && p.chainId===4663);
    if(p.status==='pending') return null;
    requireThat(p.status==='verified' && p.tokenSymbol==='CUTDEMO' && p.rejectedReason==='NotMinter()');
    for(const key of ['token','oldWallet','controller','recipient','verifier']) requireThat(address.test(p[key]));
    requireThat(!eq(p.token,p.controller) && !eq(p.oldWallet,p.controller) && eq(p.verifier,knownVerifier));
    requireThat(Array.isArray(p.transactions) && p.transactions.length>=7 && p.transactions.length<=8);
    const txs = new Map(), hashes = new Set();
    let total=0n,block=0n;
    for(const tx of p.transactions){
      requireThat(Object.hasOwn(labels,tx.id) && !txs.has(tx.id) && hash.test(tx.hash) && !hashes.has(tx.hash.toLowerCase()));
      requireThat(tx.status===(tx.id==='rejected'?0:1));
      const gas=integer(tx.gasUsed),price=integer(tx.effectiveGasPriceWei),fee=integer(tx.feeWei),number=integer(tx.blockNumber);
      requireThat(gas>0n && price>0n && gas*price===fee && number>0n && number>=block);
      txs.set(tx.id,tx);hashes.add(tx.hash.toLowerCase());total+=fee;block=number;
    }
    const expected=Object.keys(labels).filter(id=>id!=='refund'||txs.has('refund'));
    requireThat(expected.every((id,i)=>p.transactions[i]?.id===id) && integer(p.feeWei)===total);
    const s=p.snapshots;const amount=integer(p.amountWei);requireThat(amount>0n);
    for(const id of ['baseline','handoff','rejected','dual']){
      requireThat(address.test(s[id].minter));
      integer(s[id].totalSupplyWei);integer(s[id].recipientBalanceWei);integer(s[id].nextNonce);
    }
    requireThat(eq(s.baseline.minter,p.oldWallet) && ['handoff','rejected','dual'].every(id=>eq(s[id].minter,p.controller)));
    for(const prop of ['totalSupplyWei','recipientBalanceWei','nextNonce']) {
      requireThat(integer(s.baseline[prop])===integer(s.handoff[prop]) && integer(s.handoff[prop])===integer(s.rejected[prop]));
      requireThat(integer(s.dual[prop])-integer(s.rejected[prop])===(prop==='nextNonce'?1n:amount));
    }
    return {p,txs,total};
  }
  function units(value){
    const raw=integer(value).toString().padStart(19,'0'), decimals=raw.slice(-18).replace(/0+$/,'');
    return raw.slice(0,-18)+(decimals?'.'+decimals:'');
  }
  const tokenUnits=value=>units(value)+' CUTDEMO';
  const count=value=>integer(value).toLocaleString('en-US');
  function node(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;}
  function link(text,kind,value,cls='text-link'){
    const a=node('a',text,cls);a.href=explorer+kind+'/'+value;a.rel='noopener noreferrer';return a;
  }
  function addRow(parent,label,content){
    const dt=node('dt',label),dd=node('dd');if(typeof content==='string')dd.textContent=content;else dd.append(content);parent.append(dt,dd);
  }
  function renderStage(){
    const stage=descriptions[selected];
    $('stage-caption').textContent=stage.caption;$('stage-title').textContent=stage.title;$('stage-copy').textContent=stage.copy;
    $('stage').setAttribute('aria-labelledby','tab-'+selected);
    for(const id of steps){const b=$('tab-'+id),active=id===selected;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;}
    const data=$('stage-data'),receipt=$('stage-link'),status=$('stage-result');
    data.replaceChildren();receipt.replaceChildren();status.className='';
    if(!record){status.textContent=receiptState;return;}
    const {p,txs}=record,s=p.snapshots,tx=txs.get(selected);
    status.textContent=tx.status===1?'Confirmed':'Reverted as expected';status.className=tx.status===1?'success':'reverted';
    if(selected==='handoff'){
      addRow(data,'Previous minter',link(p.oldWallet,'address',p.oldWallet,'address'));
      addRow(data,'New minter',link(p.controller,'address',p.controller,'address'));
      addRow(data,'Total supply',tokenUnits(s.handoff.totalSupplyWei));
    }else if(selected==='rejected'){
      addRow(data,'Revert reason',p.rejectedReason); addRow(data,'Requested mint',tokenUnits(p.amountWei));
      addRow(data,'Supply before / after',units(s.handoff.totalSupplyWei)+' / '+tokenUnits(s.rejected.totalSupplyWei));
      addRow(data,'Recipient before / after',units(s.handoff.recipientBalanceWei)+' / '+tokenUnits(s.rejected.recipientBalanceWei));
    }else{
      addRow(data,'Minted to',link(p.recipient,'address',p.recipient,'address'));
      addRow(data,'Supply before / after',units(s.rejected.totalSupplyWei)+' / '+tokenUnits(s.dual.totalSupplyWei));
      addRow(data,'Recipient before / after',units(s.rejected.recipientBalanceWei)+' / '+tokenUnits(s.dual.recipientBalanceWei));
      addRow(data,'Controller nonce',count(s.rejected.nextNonce)+' → '+count(s.dual.nextNonce));
    }
    receipt.append(link('Receipt · block '+count(tx.blockNumber),'tx',tx.hash));
  }
  function renderGas(){
    if(!record)return;
    const {p,total}=record;
    $('gas-summary').textContent='Total network fee paid: '+units(total.toString())+' ETH. Each receipt includes the gas charged for that transaction.';
    const table=node('table',undefined,'tx-table');
    table.setAttribute('aria-label','Actual receipt gas and ETH fees');
    const head=table.createTHead().insertRow();
    for(const title of ['Transaction','Gas used','Fee (ETH)']){const th=node('th',title);th.scope='col';head.append(th);}
    const body=table.createTBody();let gas=0n;
    for(const tx of p.transactions){
      const row=body.insertRow();row.insertCell().append(link(labels[tx.id],'tx',tx.hash,''));
      row.insertCell().textContent=count(tx.gasUsed);row.insertCell().textContent=units(tx.feeWei);gas+=integer(tx.gasUsed);
    }
    const foot=table.createTFoot().insertRow();foot.insertCell().textContent='Total';foot.insertCell().textContent=count(gas.toString());foot.insertCell().textContent=units(total.toString());
    $('gas-table').replaceChildren(table);
  }
  function select(id,focus=false){selected=id;renderStage();if(focus)$('tab-'+id).focus();}
  for(const [i,id] of steps.entries()){
    const button=$('tab-'+id);button.addEventListener('click',()=>select(id));
    button.addEventListener('keydown',e=>{
      let next=i;
      if(['ArrowDown','ArrowRight'].includes(e.key))next=(i+1)%steps.length;
      else if(['ArrowUp','ArrowLeft'].includes(e.key))next=(i+steps.length-1)%steps.length;
      else if(e.key==='Home')next=0;else if(e.key==='End')next=steps.length-1;else return;
      e.preventDefault();select(steps[next],true);
    });
  }
  const small=matchMedia('(max-width:680px)');
  const orientation=()=>document.querySelector('[role=tablist]').setAttribute('aria-orientation',small.matches?'horizontal':'vertical');
  small.addEventListener('change',orientation);orientation();renderStage();
  async function load(){
    try{
      const res=await fetch('./proof.json',{cache:'no-store'});if(!res.ok)throw Error('Receipt file unavailable.');
      record=checkProof(await res.json());
      if(record){
        const {p}=record;receiptState='Mainnet receipts verified';
        $('state').classList.add('live');$('token-address').replaceChildren(link(p.token,'address',p.token,'address'));
        $('actor-token').append(link('Inspect token contract','address',p.token));$('actor-controller').append(link('Inspect mint controller','address',p.controller));renderGas();
      }else{
        $('gas-summary').textContent='Estimated network fees for the full demonstration were 0.00005089107744 ETH at Robinhood block 128,833,183. The final fees will appear here after the receipts are verified.';
        $('gas-review').hidden=false;
      }
    }catch{record=null;receiptState='Proof unavailable';$('token-address').textContent='Verified token address unavailable';$('gas-summary').textContent='A consistent receipt file is required to display gas and fees.';}
    $('state').textContent=receiptState;renderStage();
  }
  load();
})();
