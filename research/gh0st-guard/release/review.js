'use strict';
const byId = id => document.getElementById(id);
const message = byId('message'), sign = byId('sign'), password = byId('password');
let receiptPoll;
function show(text) { message.textContent = text; }
async function read(name, options) {
  const response = await fetch(name, {cache:'no-store', ...options});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'The local review is unavailable.');
  return result;
}
async function poll() {
  const {state, transactionHash, factory} = await read('status');
  if (state === 'ready') return false;
  sign.disabled = true; password.disabled = true;
  const hash = transactionHash || '';
  const labels = {verified:'Confirmed. Both deployed contracts match the release.', pending:'Signature accepted. Waiting for the Robinhood receipt.',
    'signed-unconfirmed':'Signature saved. Waiting for Robinhood to acknowledge the transaction.', reverted:'The deployment reverted.',
    'nonce-consumed':'The nonce was used and this hash is unconfirmed. Check the chain before taking further action.'};
  show([labels[state] || 'Checking the transaction.', hash, state === 'verified' ? 'Factory ' + factory : ''].filter(Boolean).join(' '));
  if (state === 'pending' || state === 'signed-unconfirmed') receiptPoll = setTimeout(() => poll().catch(e => show(e.message)), 5000);
  return true;
}
async function submit() {
  sign.disabled = true;
  const pass = password.value; password.value = ''; password.disabled = true;
  try {
    if (await poll()) return;
    const plan = await read('plan');
    const tx = ethers.Transaction.from(plan.unsigned);
    if (tx.unsignedHash !== byId('intent').textContent || tx.chainId !== 4663n || tx.type !== 2 ||
      tx.to !== null || tx.value !== 0n || tx.accessList.length || tx.maxPriorityFeePerGas !== 0n ||
      ethers.keccak256(tx.data) !== byId('build').textContent || ethers.getCreateAddress({from:plan.owner,nonce:tx.nonce}) !== byId('factory').textContent ||
      plan.owner !== byId('owner').textContent || ethers.formatEther(tx.gasLimit*tx.maxFeePerGas) !== byId('max').textContent) {
      throw Error('The transaction differs from the review on screen.');
    }
    if (!pass) throw Error('Enter the encrypted wallet password to continue.');
    show('Unlocking locally and signing the displayed deployment…');
    const encrypted = await read('keystore');
    const wallet = await ethers.Wallet.fromEncryptedJson(JSON.stringify(encrypted), pass);
    if (wallet.address !== plan.owner) throw Error('The wallet address does not match the deployment.');
    const raw = await wallet.signTransaction(tx);
    const recovered = ethers.Transaction.from(raw);
    if (recovered.from !== plan.owner || recovered.unsignedHash !== tx.unsignedHash) throw Error('The signature failed verification.');
    show('Submitting the signed deployment to Robinhood…');
    await read('submit', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({raw})});
    clearTimeout(receiptPoll); await poll();
  } catch(e) {
    show(e.message?.includes('incorrect password') ? 'Incorrect password. Try again.' : e.message);
    try { if (await poll()) return; } catch { /* Original error stays visible. */ }
    sign.disabled = false; password.disabled = false;
  }
}
byId('form').addEventListener('submit', event => {event.preventDefault(); void submit();});
poll().catch(e => show(e.message));
