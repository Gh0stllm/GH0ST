'use strict';
const byId=id=>document.getElementById(id),button=byId('sign'),password=byId('password'),message=byId('message');
async function call(url,options){const r=await fetch(url,{cache:'no-store',...options}),v=await r.json();if(!r.ok)throw Error(v.error||'Review unavailable.');return v;}
let timer;
function retryStatus(){
  clearTimeout(timer);
  timer=setTimeout(refreshStatus,3500);
}
async function refreshStatus(){
  try{
    if(!await poll())button.disabled=password.disabled=false;
  }catch{
    button.disabled=password.disabled=true;
    message.textContent='Reconnecting to the saved review. Wait here while the funding status is checked.';
    retryStatus();
  }
}
async function poll(){clearTimeout(timer);const state=await call('status');if(!state.signed)return false;
  button.disabled=password.disabled=true;message.textContent=state.state==='verified'?'Verified on Robinhood. The six demonstration transactions and gas accounting are complete.':state.state==='attention'?'Your signed funding instruction is recorded. The operator is reconciling the receipt.':'Signed. Current step: '+state.message;
  if(state.state!=='verified')retryStatus();return true;
}
byId('form').addEventListener('submit',async event=>{
  event.preventDefault();button.disabled=true;const pass=password.value;password.value='';password.disabled=true;
  try{
    if(await poll())return;
    const p=await call('plan'),tx=ethers.Transaction.from(p.unsigned);
    if(tx.unsignedHash!==byId('intent').textContent||tx.type!==2||tx.chainId!==4663n||tx.accessList.length||tx.maxPriorityFeePerGas!==0n||tx.to!==byId('sponsor').textContent||tx.data!==byId('commitment').textContent||p.owner!==byId('owner').textContent||ethers.formatEther(tx.value)!==byId('amount').textContent||ethers.formatEther(tx.value+tx.gasLimit*tx.maxFeePerGas)!==byId('max').textContent)throw Error('Funding request differs from the review on screen.');
    message.textContent='Unlocking locally and signing the displayed funding transfer…';
    const encrypted=await call('keystore'),wallet=await ethers.Wallet.fromEncryptedJson(JSON.stringify(encrypted),pass);
    if(wallet.address!==p.owner)throw Error('Wallet address mismatch.');
    const raw=await wallet.signTransaction(tx),signed=ethers.Transaction.from(raw);
    if(signed.from!==p.owner||signed.unsignedHash!==tx.unsignedHash)throw Error('Signed bytes differ.');
    await call('submit',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({raw})});await poll();
  }catch(e){message.textContent=e.message.toLowerCase().includes('incorrect password')?'Incorrect password.':e.message;await refreshStatus();}
});
button.disabled=password.disabled=true;
refreshStatus();
