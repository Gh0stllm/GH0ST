import { BrowserProvider, Contract, formatEther, getAddress, isHexString, keccak256, parseEther, verifyTypedData, ZeroHash } from 'ethers';
import { address, chainId, detailRows, domain, readPayment, types } from './protocol.js';
import { instrument } from './art.js';

const $=id=>document.getElementById(id);
const factoryABI=['function verifier() view returns(address)','function isVault(address) view returns(bool)','function createVault(bytes32,address[],uint256,uint256) returns(address)','event VaultCreated(address indexed owner,address indexed vault,bytes32 indexed pqPublicKey)'];
const vaultABI=['function ownerECDSA() view returns(address)','function pqPublicKey() view returns(bytes32)','function verifier() view returns(address)','function verifierCodeHash() view returns(bytes32)','function perTransactionCap() view returns(uint256)','function dailyCap() view returns(uint256)','function dailySpent(uint256) view returns(uint256)','function nextNonce() view returns(uint256)','function allowedRecipient(address) view returns(bool)','function actionDigest((address recipient,uint256 amount,uint256 nonce,uint256 expiry)) view returns(bytes32)','function execute((address recipient,uint256 amount,uint256 nonce,uint256 expiry),bytes,bytes)'];
const paint=instrument($('instrument'));
let provider,signer,account,config,factory,activeVault,planned,payment,publicKey,unlockedKey,lockTimer,busy=false,submitted=false;
let worker,sequence=0;const jobs=new Map();
function invoke(op,fields={}){
  if(!crypto.subtle)throw Error('Key operations require HTTPS or localhost.');
  if(!worker){worker=new Worker(new URL('key-worker.js',document.baseURI));worker.onmessage=e=>{const job=jobs.get(e.data.id);if(job){jobs.delete(e.data.id);e.data.error?job.reject(Error(e.data.error)):job.resolve(e.data.result);}};
    worker.onerror=()=>{for(const j of jobs.values())j.reject(Error('Key worker unavailable. Reload the page and try again.'));jobs.clear();worker?.terminate();worker=undefined;locked();};}
  return new Promise((resolve,reject)=>{const id=++sequence;jobs.set(id,{resolve,reject});worker.postMessage({id,op,...fields});});
}
function locked(){clearTimeout(lockTimer);unlockedKey=undefined;$('key-info').textContent='Second key locked';$('lock').disabled=true;$('public-export').disabled=true;renderPayment();}
function lock(){locked();if(worker)invoke('lock').catch(()=>{});}
window.addEventListener('pagehide',()=>{worker?.terminate();worker=undefined;locked();});
function status(message,error=false){const el=$('status');el.replaceChildren(document.createTextNode(message));el.classList.toggle('error',error);}
function receiptLink(hash){if(!isHexString(hash,32))return;const link=document.createElement('a');link.href='https://robin.etherscan.io/tx/'+hash;link.target='_blank';link.rel='noopener noreferrer';link.textContent=' View transaction';$('status').append(link);}
function details(id,rows){const items=rows.flatMap(([label,value])=>{const a=document.createElement('dt'),b=document.createElement('dd');a.textContent=label;b.textContent=value;return [a,b];});$(id).replaceChildren(...items);}
function view(name){document.querySelectorAll('[data-pane]').forEach(p=>p.hidden=p.dataset.pane!==name);document.querySelectorAll('.tabs [data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===name)));}
for(const b of document.querySelectorAll('[data-view]'))b.addEventListener('click',()=>view(b.dataset.view));
function action(id,fn,event='click'){
  $(id).addEventListener(event,async e=>{
    if(busy)return;
    busy=true;$('workspace').setAttribute('aria-busy','true');
    try{await fn(e);}
    catch(error){status(clean(error),true);$('status').scrollIntoView({block:'nearest'});}
    finally{busy=false;$('workspace').removeAttribute('aria-busy');if(e.target.type==='file'&&e.target.id!=='backup-file')e.target.value='';}
  });
}
function clean(error){if(error?.code==='ACTION_REJECTED'||error?.code===4001)return 'Request declined in wallet.';const msg=String(error?.shortMessage||error?.message||'The operation failed.');return msg.length>360?'The request failed. Reopen the vault and check the network, balance, limits and signatures.':msg;}
function money(input){const v=input.trim();if(!/^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/.test(v))throw Error('Enter a positive ETH amount with up to 18 decimal places.');const n=parseEther(v);if(n<=0n)throw Error('The amount must be greater than zero.');return n;}
async function readFile(input){const f=input.files?.[0];if(!f||f.size>90000)throw Error('Choose a Guard JSON file smaller than 90 KB.');try{return JSON.parse(await f.text());}catch{throw Error('The selected file is not valid JSON.');}}
function download(data,name){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function short(v){return v.slice(0,6)+'…'+v.slice(-6);}
function clearPlan(){planned=undefined;$('create-review').hidden=true;}
function setPublic(key){clearPlan();publicKey=key;$('create-pub').textContent=key;}
function renderPayment(){
  const ec=Boolean(payment?.ecdsaSignature),pq=Boolean(payment?.pqSignature);
  paint(ec,pq);$('sig-count').textContent=(Number(ec)+Number(pq))+' / 2 verified';$('ec-lamp').classList.toggle('on',ec);$('pq-lamp').classList.toggle('on',pq);
  $('payment-review').hidden=!payment;$('wallet-sign').hidden=ec;$('export').disabled=!ec;$('go-second').hidden=!ec||pq;
  $('send-payment').hidden=!pq||submitted;$('pq-sign').disabled=!ec||pq||unlockedKey!==payment?.pqPublicKey;
  $('export-offline').disabled=!pq;details('payment-details',payment?detailRows(payment):[]);details('offline-details',ec?detailRows(payment):[]);
  $('payment-hint').textContent=pq?(submitted?'Submitted. Check the transaction receipt.':'Both signatures match. Any connected wallet can pay gas to submit this exact payment.'):(ec?'Use the second signer on this device, or export the payment for your separate signing device.':'Check the full recipient and amount before signing.');
}
function invalidatePayment(){payment=undefined;submitted=false;renderPayment();}
function validateConfig(c){
  if(!c||c.chainId!==chainId||!c.factory||!c.verifier)throw Error('Public vault creation opens after the mainnet deployment is verified.');
  c={...c,factory:address(c.factory),verifier:address(c.verifier)};
  if(!isHexString(c.factoryCodeHash,32)||!isHexString(c.verifierCodeHash,32)||c.factoryCodeHash===ZeroHash||c.verifierCodeHash===ZeroHash)throw Error('Missing verified deployment fingerprints.');
  return c;
}
async function rightNetwork(){
  if(!window.ethereum)throw Error('Open this page in an EVM wallet browser or connect a browser wallet extension.');
  if(BigInt(await window.ethereum.request({method:'eth_chainId'}))!==BigInt(chainId))throw Error('Switch your wallet to Robinhood (chain 4663) and reconnect.');
}
async function connect(){
  if(!window.ethereum)throw Error('Open this page in an EVM wallet browser or install an EVM wallet extension.');
  const eth=window.ethereum;
  if(BigInt(await eth.request({method:'eth_chainId'}))!==BigInt(chainId)){
    try{await eth.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x1237'}]});}
    catch(e){if(e.code!==4902)throw e;await eth.request({method:'wallet_addEthereumChain',params:[{chainId:'0x1237',chainName:'Robinhood Chain',rpcUrls:['https://rpc.mainnet.chain.robinhood.com'],nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},blockExplorerUrls:['https://robin.etherscan.io']}]});}
  }
  await rightNetwork();await eth.request({method:'eth_requestAccounts'});provider=new BrowserProvider(eth,chainId,{cacheTimeout:-1});signer=await provider.getSigner();account=getAddress(await signer.getAddress());
  if(!bound){eth.on?.('accountsChanged',invalidateSession);eth.on?.('chainChanged',invalidateSession);bound=true;}
  $('connect').textContent=short(account);$('owner').textContent=account;$('chain-state').textContent='Robinhood · '+short(account);
  status('Wallet connected on Robinhood.');showRecent();
  if($('vault').value.trim()&&!activeVault&&document.querySelector('[data-pane="manage"]').hidden===false)await openVault($('vault').value.trim());
}
let bound=false;
function invalidateSession(){location.reload();}
async function prepared(){
  if(!account)throw Error('Connect your wallet on Robinhood first.');await rightNetwork();
  const accounts=await window.ethereum.request({method:'eth_accounts'});
  if(!accounts.length||getAddress(accounts[0])!==account)throw Error('Wallet account changed. Reconnect before continuing.');
  if(!config){const r=await fetch('./deployment.json',{cache:'no-store',credentials:'omit'});if(!r.ok)throw Error('Cannot read the verified deployment.');config=validateConfig(await r.json());}
  factory=new Contract(config.factory,factoryABI,signer);
  const [f,v,pointer]=await Promise.all([provider.getCode(config.factory),provider.getCode(config.verifier),factory.verifier()]);
  if(f==='0x'||v==='0x'||keccak256(f)!==config.factoryCodeHash||keccak256(v)!==config.verifierCodeHash||pointer!==config.verifier)throw Error('The deployment fingerprints do not match. Recheck the network and deployment.');
}
function rules(){
  if(!publicKey)throw Error('Verify your second-key backup or import its public key first.');
  if(!$('policy-ok').checked)throw Error('Confirm you checked the permanent vault rules and key backups.');
  const recipients=$('recipients').value.trim().split(/[\n,]+/).map(s=>address(s.trim()));
  if(new Set(recipients).size!==recipients.length)throw Error('Remove duplicate recipients.');
  const per=money($('per').value),daily=money($('daily').value);if(daily<per)throw Error('The daily limit must cover at least one maximum payment.');
  return [publicKey,recipients,per,daily];
}
async function prepareCreate(){
  clearPlan();await prepared();
  if(await provider.getCode(account)!=='0x')throw Error('Choose a standard ECDSA wallet for this vault. Smart-contract and delegated wallet accounts are unsupported in this version.');
  const params=rules(),creator=account,gas=await factory.createVault.estimateGas(...params);
  const setupDomain={name:'GH0ST Guard Setup',version:'1',chainId,verifyingContract:config.factory};
  const setupTypes={VaultSetup:[{name:'owner',type:'address'},{name:'secondKey',type:'bytes32'},{name:'recipients',type:'address[]'},{name:'perPaymentWei',type:'uint256'},{name:'dailyWei',type:'uint256'}]};
  const setup={owner:creator,secondKey:params[0],recipients:params[1],perPaymentWei:params[2],dailyWei:params[3]};
  status('Sign the free setup message to check that this wallet can authorize payments with ECDSA.');
  const proof=await signer.signTypedData(setupDomain,setupTypes,setup);
  let recovered;try{recovered=verifyTypedData(setupDomain,setupTypes,setup,proof);}catch{/* Contract-wrapped signatures do not authorize this vault. */}
  if(recovered!==creator)throw Error('This owner needs a wallet that signs directly with ECDSA. Its signature did not recover the connected address.');
  const current=rules();if(current[0]!==params[0]||current[1].join()!==params[1].join()||current[2]!==params[2]||current[3]!==params[3]||account!==creator)throw Error('Vault rules changed. Review the updated setup.');
  planned={params,account};details('create-details',[['Wallet owner',account],['Second key',params[0]],...params[1].map((r,i)=>['Recipient '+(i+1),r]),['Per payment',formatEther(params[2])+' ETH'],['Per UTC day',formatEther(params[3])+' ETH'],['Estimated gas',gas.toString()+' units'],['Initial deposit','0 ETH']]);$('create-review').hidden=false;status('Check your permanent rules below, then create the empty vault.');
}
async function confirm(tx,message){status('Transaction submitted. Waiting for its Robinhood receipt.');receiptLink(tx.hash);
  const receipt=await tx.wait(1);if(receipt?.status!==1)throw Error('The transaction was not confirmed successfully.');status(message+' '+receipt.gasUsed.toString()+' gas used.');receiptLink(receipt.hash);return receipt;}
async function createVault(){
  if(!planned||planned.account!==account)throw Error('Review your vault again.');
  const review=planned;await prepared();const params=review.params;
  const predicted=await factory.createVault.staticCall(...params);
  if(planned!==review||account!==review.account)throw Error('The vault setup changed. Review it again.');clearPlan();
  if(params[1].some(recipient=>recipient===predicted))throw Error('A vault cannot include itself as a recipient.');
  const tx=await factory.createVault(...params,{chainId}),rcpt=await confirm(tx,'Vault created.');
  const parsed=rcpt.logs.filter(x=>getAddress(x.address)===config.factory).map(x=>{try{return factory.interface.parseLog(x);}catch{return null;}}).find(x=>x?.name==='VaultCreated'&&x.args.owner===account&&x.args.pqPublicKey===params[0]);
  if(!parsed)throw Error('The transaction was mined, but the expected vault event was missing. Check its receipt before retrying.');
  $('vault').value=parsed.args.vault;view('manage');await openVault(parsed.args.vault);status('Your empty vault is ready. Save its address before funding.');receiptLink(rcpt.hash);
}
function remember(v){try{const old=listRecent().filter(a=>a!==v);localStorage.setItem('gh0st-guard/vaults',JSON.stringify([v,...old].slice(0,12)));}catch{/* Storage can be disabled. */}showRecent();}
function listRecent(){try{return JSON.parse(localStorage.getItem('gh0st-guard/vaults')||'[]').map(address);}catch{return [];}}
function showRecent(){const items=listRecent();$('recent-wrap').hidden=!items.length;$('recent').replaceChildren(new Option('Select a saved address',''),...items.map(a=>new Option(short(a),a)));}
async function inspect(target){
  const id=address(target);await prepared();
  if(!await factory.isVault(id))throw Error('This address was not created by the verified Guard factory.');
  const c=new Contract(id,vaultABI,signer),b=await provider.getBlock('latest');if(!b)throw Error('Latest Robinhood block unavailable.');
  const opts={blockTag:b.number};const [owner,pub,ver,hash,per,daily,spent,nonce,balance]=await Promise.all([c.ownerECDSA(opts),c.pqPublicKey(opts),c.verifier(opts),c.verifierCodeHash(opts),c.perTransactionCap(opts),c.dailyCap(opts),c.dailySpent(Math.floor(b.timestamp/86400),opts),c.nextNonce(opts),provider.getBalance(id,b.number)]);
  if(ver!==config.verifier||hash!==config.verifierCodeHash)throw Error('Vault verifier does not match the verified deployment.');
  return {id,c,owner,pub,per,daily,spent,nonce,balance,block:b};
}
async function openVault(target){
  const v=await inspect(target);activeVault=v;$('vault').value=v.id;$('vault-panel').hidden=false;
  $('other-funding').hidden=v.owner===account;$('other-ok').checked=false;$('other-owner').textContent=v.owner;
  if(payment&&payment.vault!==v.id)invalidatePayment();
  details('vault-details',[['Vault',v.id],['Wallet owner',v.owner],['SLH public key',v.pub],['ETH balance',formatEther(v.balance)+' ETH'],['Per payment',formatEther(v.per)+' ETH'],['Daily budget left',formatEther(v.daily-v.spent)+' of '+formatEther(v.daily)+' ETH'],['Next payment number',String(v.nonce)]]);remember(v.id);
  const u=new URL(location.href);u.searchParams.set('vault',v.id);history.replaceState(null,'',u);return v;
}
async function fund(){
  if(!activeVault)throw Error('Open your vault first.');const target=activeVault.id,value=money($('fund-amount').value),v=await inspect(target);
  if(activeVault?.id!==target||address($('vault').value.trim())!==target||money($('fund-amount').value)!==value)throw Error('The deposit details changed. Review the vault and amount again.');
  if(v.owner!==account&&!$('other-ok').checked)throw Error('Confirm that the displayed other wallet controls withdrawals from this vault.');
  const tx=await signer.sendTransaction({to:v.id,value,chainId});const rcpt=await confirm(tx,'Deposit confirmed.');await openVault(v.id);$('fund-amount').value='';status('Deposited '+formatEther(value)+' ETH to '+v.id+'.');receiptLink(rcpt.hash);
}
async function checkCurrent(p){
  const v=await inspect(p.vault),s=p.payment;if(p.owner!==v.owner||p.pqPublicKey!==v.pub||p.digest!==await v.c.actionDigest(s))throw Error('Payment details differ from the on-chain vault.');
  if(BigInt(s.nonce)!==v.nonce)throw Error('This payment number is no longer current. Reopen the vault to prepare a new payment.');
  if(BigInt(s.expiry)<=BigInt(v.block.timestamp))throw Error('This payment has expired.');
  if(!await v.c.allowedRecipient(s.recipient))throw Error('The recipient is outside the fixed approved list.');
  const n=BigInt(s.amount);if(n>v.per||n>v.daily-v.spent||n>v.balance)throw Error('The amount exceeds the vault balance or its remaining limits.');return v;
}
async function preparePayment(){
  if(!activeVault)throw Error('Open a verified vault first.');
  const v=await inspect(activeVault.id);const p=readPayment({format:'gh0st-guard/payment-v1',chainId,vault:v.id,owner:v.owner,pqPublicKey:v.pub,payment:{recipient:address($('pay-to').value.trim()),amount:String(money($('pay-amount').value)),nonce:String(v.nonce),expiry:String(v.block.timestamp+Number($('ttl').value))}});
  await checkCurrent(p);payment=p;submitted=false;renderPayment();status('Review the payment below. Both signing keys must authorize these details.');
}
async function ecSign(){
  if(!payment)throw Error('Prepare a payment first.');const original=payment;
  await checkCurrent(original);if(payment!==original||activeVault?.id!==original.vault)throw Error('The payment changed. Review it again.');if(account!==original.owner)throw Error('Connect the vault owner’s wallet to sign this payment.');
  const sig=await signer.signTypedData(domain(original.vault),types,original.payment);
  if(payment!==original)throw Error('The payment changed. Review it again.');payment=readPayment({...original,ecdsaSignature:sig},true);renderPayment();status('Wallet signature verified. Sign with the second key on this device or export the payment.');
}
async function importPayment(input,online){
  const p=readPayment(await readFile(input),true);if(p.pqSignature)await invoke('verify',{file:p});
  if(Number(p.payment.expiry)<=Date.now()/1000)throw Error('This payment has expired.');
  if(online){await checkCurrent(p);await openVault(p.vault);}
  payment=p;submitted=false;renderPayment();status(online?'Payment imported and checked against its Robinhood vault.':'Wallet signature verified locally. Review the full address, vault and amount before signing.');
}
async function pqSign(){
  if(!payment||!payment.ecdsaSignature)throw Error('Load a wallet-signed payment first.');
  if(!unlockedKey||unlockedKey!==payment.pqPublicKey)throw Error('Unlock the matching second key.');
  const original=payment;status('Generating the post-quantum signature on this device…');const sig=await invoke('sign',{file:original});
  const signed=readPayment({...original,pqSignature:sig},true);await invoke('verify',{file:signed});
  if(payment!==original)throw Error('Payment changed. Review it again.');
  payment=signed;renderPayment();status('Both signatures verified. Export the signed file or return to the vault to submit it.');
}
async function send(){
  if(!payment?.pqSignature||submitted)throw Error('A payment needs both verified signatures.');
  const p=payment,v=await checkCurrent(p);await invoke('verify',{file:p});
  await v.c.execute.staticCall(p.payment,p.ecdsaSignature,p.pqSignature);
  if(payment!==p||submitted||activeVault?.id!==p.vault)throw Error('The payment changed. Review its recipient and amount again.');
  const tx=await v.c.execute(p.payment,p.ecdsaSignature,p.pqSignature,{chainId});submitted=true;renderPayment();
  const rcpt=await confirm(tx,'Payment confirmed.');await openVault(p.vault);status('Paid '+formatEther(p.payment.amount)+' ETH to '+p.payment.recipient+'. '+rcpt.gasUsed+' gas used.');receiptLink(rcpt.hash);
}
async function makeKey(){
  const pass=$('new-password').value;if(pass!==$('confirm-password').value)throw Error('The two new passphrases differ.');
  status('Generating and encrypting your second key on this device…');
  try{const b=await invoke('generate',{pass});download(b,'gh0st-guard-backup-'+b.publicKey.slice(2,12)+'.json');status('Backup downloaded. Reopen that file below to verify it before creating your vault.');}
  finally{$('new-password').value='';$('confirm-password').value='';}
}
async function unlock(){
  const file=await readFile($('backup-file')),pass=$('key-password').value;$('key-password').value='';locked();status('Checking the encrypted backup on this device…');
  const key=await invoke('unlock',{file,pass});unlockedKey=key;setPublic(key);$('key-info').textContent='Unlocked for five minutes · '+key;$('lock').disabled=false;$('public-export').disabled=false;lockTimer=setTimeout(lock,300000);renderPayment();status('Backup verified. You can use its public key to create a vault or sign a matching payment.');
}
const exportPayment=()=>{if(!payment?.ecdsaSignature)throw Error('Sign with the wallet first.');download(payment,'gh0st-payment-'+payment.digest.slice(2,12)+(payment.pqSignature?'-signed':'-wallet')+'.json');};
action('connect',connect);action('prepare-create',prepareCreate);action('create-vault',createVault);action('load-vault',async()=>{await openVault($('vault').value.trim());status('Verified vault loaded.');});
action('fund',fund);action('prepare-payment',preparePayment);action('wallet-sign',ecSign);action('send-payment',send);action('pq-sign',pqSign);action('export',exportPayment);action('export-offline',exportPayment);
action('make-key',makeKey);action('unlock',unlock);action('lock',()=>{lock();status('Second key locked.');});
action('public-export',async()=>{const pub=await invoke('export-public');download(pub,'gh0st-guard-public-'+pub.publicKey.slice(2,12)+'.json');status('Public key exported. Keep the encrypted backup on this signing device.');});
action('public-file',async e=>{const key=await invoke('import-public',{file:await readFile(e.target)});setPublic(key);status('Public key and proof of possession verified.');},'change');
action('import-payment',e=>importPayment(e.target,true),'change');action('offline-file',e=>importPayment(e.target,false),'change');
action('recent',async e=>{if(e.target.value){await openVault(e.target.value);status('Verified vault loaded.');}},'change');
for(const id of ['recipients','per','daily','policy-ok'])$(id).addEventListener('input',clearPlan);
for(const id of ['pay-to','pay-amount','ttl'])$(id).addEventListener('input',invalidatePayment);
$('vault').addEventListener('input',()=>{activeVault=undefined;$('vault-panel').hidden=true;invalidatePayment();});
const initial=new URLSearchParams(location.search).get('vault');if(initial){$('vault').value=initial;view('manage');}
renderPayment();showRecent();
if(crypto.subtle)invoke('ready').then(()=>{$('offline-ready').textContent='Signing code loaded. This tab can now sign offline.';}).catch(()=>{$('offline-ready').textContent='Signing code unavailable. Reload this page online.';});
