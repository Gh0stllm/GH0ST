import {Interface,formatEther,formatUnits,parseUnits,getAddress,getCreateAddress,keccak256,toQuantity,isHexString,ZeroAddress} from 'ethers';
import {OWNER,TOKEN,VERIFIER,TOKEN_HASH,VERIFIER_HASH,asset,checker,digest} from '../protocol.mjs';
import compiled from '../artifact.json';
const contract=new Interface(compiled.abi);
const keyName='gh0st.dev-burn.review.v1';
const $=id=>document.getElementById(id);
let wallet,intent,quote,busy=false,connected=false;
const providers=[];
window.addEventListener('eip6963:announceProvider',e=>{
 const item=e.detail;
 if(!item?.provider?.request||!item.info?.uuid||providers.some(p=>p.info.uuid===item.info.uuid))return;
 providers.push(item);const option=document.createElement('option');option.value=String(providers.length-1);option.textContent=item.info.name||'Browser wallet';$('provider').append(option);$('providers').hidden=providers.length<2;
});
window.dispatchEvent(new Event('eip6963:requestProvider'));
function changedWallet(){quote=null;$('action').disabled=true;$('prepare').disabled=true;if(connected){connected=false;status('Wallet selection changed. Reconnect the dev account before continuing.')}}
$('provider').onchange=changedWallet;
function status(s){$('status').textContent=s}
function rpc(method,params=[]){return wallet.request({method,params})}
function save(){localStorage.setItem(keyName,JSON.stringify(intent))}
function display(n){return formatUnits(n,18)}
function reason(e){return e?.shortMessage||e?.message||'Wallet request failed.'}
async function identity(){
 if(!wallet||BigInt(await rpc('eth_chainId'))!==4663n)throw Error('Select Robinhood Chain (4663) in your wallet and reconnect.');
 const [addr]=await rpc('eth_accounts');
 if(!addr||getAddress(addr)!==OWNER)throw Error('Select the displayed dev address in your wallet and reconnect.');
}
async function stableNonce(){
 const [confirmed,pending]=await Promise.all(['latest','pending'].map(tag=>rpc('eth_getTransactionCount',[OWNER,tag])));
 if(BigInt(confirmed)!==BigInt(pending))throw Error('Your dev account has a pending transaction. Wait for its receipt and refresh.');
 return BigInt(pending);
}
async function read(to,abi,name,args=[]){
 const data=abi.encodeFunctionData(name,args);
 return abi.decodeFunctionResult(name,await rpc('eth_call',[{from:OWNER,to,data},'latest']))[0];
}
async function dependencies(){
 const [t,v]=await Promise.all([TOKEN,VERIFIER].map(addr=>rpc('eth_getCode',[addr,'latest'])));
 if(keccak256(t)!==TOKEN_HASH||keccak256(v)!==VERIFIER_HASH)throw Error('Unexpected token or verifier code. Review stopped.');
}
function createData(p){return compiled.bytecode+contract.encodeDeploy([p.helper,p.amount,p.expiry,p.key]).slice(2)}
function makeTx(p,op){
 if(op==='install')return {from:OWNER,data:createData(p)};
 if(op==='approve'||op==='revoke')return {from:OWNER,to:TOKEN,data:asset.encodeFunctionData('approve',[p.helper,op==='approve'?p.amount:0])};
 if(op==='burn')return {from:OWNER,to:p.helper,data:contract.encodeFunctionData('burn',[p.signature])};
 throw Error('Unrecognized transaction');
}
function signer(data){
 return new Promise((resolve,reject)=>{
  const w=new Worker('/burn/key.js');
  const finish=(err,value)=>{w.terminate();if(err)reject(Error(err));else resolve(value)};
  w.onmessage=e=>finish(e.data.error,e.data);w.onerror=()=>finish('Signature worker failed. Reload and try again.');w.postMessage(data);
 });
}
function receipts(){
 $('receipts').replaceChildren();
 for(const r of intent.receipts||[]){
  if(!isHexString(r.hash,32))continue;
  const link=document.createElement('a');link.textContent=r.op+' receipt ↗';link.href='https://robin.etherscan.io/tx/'+r.hash;link.target='_blank';link.rel='noopener';$('receipts').append(link);
 }
}
function facts(){
 const pairs=[['Amount to burn',display(intent.amount)+' GH0ST'],['From',OWNER],['Token',TOKEN],['One-use contract',intent.helper],['Expires',new Date(Number(intent.expiry)*1000).toLocaleString()],['Post-quantum signature','SLH-DSA-SHA2-128s · 7,856 bytes']];
 $('facts').replaceChildren();
 for(const [k,v] of pairs){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=v;$('facts').append(dt,dd)}
 $('review').hidden=false;$('amount').value=display(intent.amount);$('amount').disabled=true;receipts();
}
function validate(p){
 if(!p||!/^\d+$/.test(p.nonce)||!/^\d+$/.test(p.amount)||BigInt(p.amount)<=0n||!/^\d+$/.test(p.expiry)||!isHexString(p.key,32)||!isHexString(p.signature,7856)||getCreateAddress({from:OWNER,nonce:BigInt(p.nonce)})!==p.helper)throw Error('Invalid saved burn review. Stop and inspect the dev wallet activity.');
}
async function assertInstalled(){
 const code=await rpc('eth_getCode',[intent.helper,'latest']);
 if(code==='0x')return false;
 if(keccak256(code)!==compiled.hash||await read(intent.helper,contract,'digest')!==digest(intent,intent.key))throw Error('The installed contract does not match this signed review.');
 return true;
}
async function state(){
 await identity();await dependencies();
 const [balance,block]=await Promise.all([read(TOKEN,asset,'balanceOf',[OWNER]),rpc('eth_getBlockByNumber',['latest',false])]);
 $('balance').textContent='Available: '+display(balance)+' GH0ST';
 if(!intent)return {};
 validate(intent);const now=BigInt(block.timestamp),amount=BigInt(intent.amount);
 if(!await assertInstalled()){
  if(BigInt(intent.expiry)<=now||await stableNonce()!==BigInt(intent.nonce))return {info:'This unused deployment review has expired or its nonce changed. Clear it and prepare a fresh review.',clear:true};
  if(balance<amount)throw Error('Insufficient GH0ST in the dev wallet.');
  return {op:'install',clear:true,info:'1 of 3 · Install the exact-amount contract. Only ETH gas is spent.'};
 }
 if(await read(intent.helper,contract,'burned'))return {done:true,clear:true,info:'Burn executed on chain. This contract cannot burn again.'};
 const allowance=await read(TOKEN,asset,'allowance',[OWNER,intent.helper]);
 if(now>BigInt(intent.expiry)||allowance!==0n&&allowance!==amount){
  if(allowance>0n)return {op:'revoke',info:'This burn is unavailable. Remove the remaining allowance by approving zero.'};
  return {clear:true,info:'This review has expired. Clear it to prepare another.'};
 }
 if(balance<amount){
  if(allowance>0n)return {op:'revoke',info:'The balance is below the burn amount. You can remove the allowance.'};
  return {clear:true,info:'The balance is below the burn amount. Clear the review or refresh after adding funds.'};
 }
 return allowance===0n?{op:'approve',clear:true,info:'2 of 3 · Authorize only '+display(amount)+' GH0ST for the verified burn contract.'}:{op:'burn',info:'3 of 3 · Permanently reduce total supply by '+display(amount)+' GH0ST.'};
}
function checkProof(receipt){
 const burnLog=receipt.logs.some(l=>{
  if(getAddress(l.address)!==intent.helper)return false;
  const e=contract.parseLog(l);return e?.name==='SupplyBurned'&&e.args.digest===digest(intent,intent.key)&&getAddress(e.args.source)===OWNER&&e.args.amount===BigInt(intent.amount);
 });
 const tokenLog=receipt.logs.some(l=>{
  if(getAddress(l.address)!==TOKEN)return false;
  const e=asset.parseLog(l);return e?.name==='Transfer'&&getAddress(e.args.from)===OWNER&&getAddress(e.args.to)===ZeroAddress&&e.args.value===BigInt(intent.amount);
 });
 if(!burnLog||!tokenLog)throw Error('The receipt lacks the expected burn evidence. Inspect it before continuing.');
}
async function reconcile(){
 const pending=intent.flight;
 if(!pending)return true;
 if(!pending.hash){status('Submission status unknown. Check wallet activity and enter its transaction hash below before doing anything else.');return false}
 const tx=await rpc('eth_getTransactionByHash',[pending.hash]);
 if(!tx){status('Transaction awaiting a network receipt. Refresh to check again.');return false}
 const expected=makeTx(intent,pending.op);
 if(getAddress(tx.from)!==OWNER||(tx.to?getAddress(tx.to):null)!==(expected.to||null)||tx.input.toLowerCase()!==expected.data.toLowerCase()||BigInt(tx.nonce)!==BigInt(pending.nonce)||BigInt(tx.value)!==0n)throw Error('Transaction differs from the reviewed request. Inspect wallet activity.');
 const r=await rpc('eth_getTransactionReceipt',[pending.hash]);if(!r){status('Transaction pending. Refresh state after confirmation.');return false}
 const block=await rpc('eth_getBlockByNumber',[r.blockNumber,false]);if(!block||block.hash!==r.blockHash)throw Error('Receipt is not canonical yet. Refresh in a moment.');
 const success=BigInt(r.status)===1n;
 if(success&&pending.op==='burn')checkProof(r);
 if(success&&pending.op==='install'&&(getAddress(r.contractAddress)!==intent.helper||!await assertInstalled()))throw Error('Unexpected deployed contract.');
 intent.receipts.push({op:pending.op+(success?'':' (reverted)'),hash:pending.hash});delete intent.flight;save();receipts();
 status(success?'Transaction confirmed.':'Transaction reverted. Review the state and a fresh fee estimate.');
 return true;
}
async function fee(op){
 const tx=makeTx(intent,op);const [estimated,price]=await Promise.all([rpc('eth_estimateGas',[tx]),rpc('eth_gasPrice')]);
 const limit=(BigInt(estimated)*120n+99n)/100n,gasPrice=BigInt(price);
 if(limit<=0n||gasPrice<=0n)throw Error('No usable fee quote available.');
 return {op,limit,gasPrice,estimated:BigInt(estimated),nonce:await stableNonce(),at:Date.now()};
}
async function refresh(cancel=false){
 quote=null;$('cancel-allowance').hidden=true;$('action').disabled=true;$('discard').disabled=true;$('quote').textContent='';
 await identity();
 if(!intent){await state();return}
 facts();if(!await reconcile())return;
 const s=await state();
 if(s.op==='burn'&&cancel){s.op='revoke';s.info='Remove the allowance by approving zero GH0ST. Your balance and total supply stay the same.'}
 else if(s.op==='burn')$('cancel-allowance').hidden=false;
 $('step').textContent=s.info;$('discard').disabled=!s.clear;
 if(!s.op)return;
 const q=await fee(s.op);quote=q;
 $('quote').textContent='Estimated fee: '+formatEther(q.estimated*q.gasPrice)+' ETH ('+q.estimated.toLocaleString()+' gas). Requested gas ceiling: '+formatEther(q.limit*q.gasPrice)+' ETH at this price. Check your wallet’s final fee.';
 $('action').textContent={install:'Review installation in wallet',approve:'Review exact allowance in wallet',burn:'Review irreversible burn in wallet',revoke:'Review allowance removal in wallet'}[s.op];$('action').disabled=false;
}
async function prepare(){
 await identity();await dependencies();if(intent)throw Error('A saved review is already active.');
 const raw=$('amount').value.trim();
 if(!/^\d+(?:\.\d{1,18})?$/.test(raw))throw Error('Enter a positive GH0ST amount with at most 18 decimal places.');
 const amount=parseUnits(raw,18);if(amount<=0n||amount>await read(TOKEN,asset,'balanceOf',[OWNER]))throw Error('Enter an amount within the dev wallet balance.');
 const nonce=await stableNonce(),block=await rpc('eth_getBlockByNumber',['latest',false]);
 const p={amount:amount.toString(),expiry:(BigInt(block.timestamp)+7200n).toString(),nonce:nonce.toString(),helper:getCreateAddress({from:OWNER,nonce}),receipts:[]};
 status('Preparing the one-use signature on this device…');const signed=await signer(p);Object.assign(p,signed);validate(p);
 if(!await read(VERIFIER,checker,'verify',[digest(p,p.key),p.signature,p.key]))throw Error('The Robinhood verifier rejected this signature.');
 await identity();if(nonce!==await stableNonce())throw Error('Wallet nonce changed during preparation. Prepare a fresh review.');
 localStorage.setItem(keyName,JSON.stringify(p));intent=p;$('prepare').disabled=true;status('Post-quantum signature verified on Robinhood in a read-only call.');await refresh();
}
async function submit(){
 const q=quote;quote=null;$('action').disabled=true;
 if(!q||Date.now()-q.at>120000){await refresh();throw Error('Fee quote refreshed. Check the new quote before signing.')}
 const s=await state();if((s.op!==q.op&&!(q.op==='revoke'&&s.op==='burn'))||intent.flight){await refresh();throw Error('Wallet state changed. Review the current step.')}
 const fresh=await fee(q.op);if(fresh.nonce!==q.nonce||fresh.estimated>q.limit||fresh.gasPrice>q.gasPrice){await refresh();throw Error('Nonce or gas price changed. Review the new quote.')}
 await identity();
 intent.flight={op:q.op,nonce:q.nonce.toString()};save();
 try{
  const h=await rpc('eth_sendTransaction',[{...makeTx(intent,q.op),chainId:'0x1237',value:'0x0',nonce:toQuantity(q.nonce),gas:toQuantity(q.limit),gasPrice:toQuantity(q.gasPrice)}]);
  if(!isHexString(h,32))throw Error('Wallet did not return a transaction hash.');intent.flight.hash=h;save();
 }catch(e){if(Number(e.code)===4001){delete intent.flight;save()}throw e}
 status('Submitted. Waiting for confirmation…');
 for(let i=0;i<12;i++){if(await reconcile())break;await new Promise(r=>setTimeout(r,1800))}
 await refresh();
}
async function connect(){
 const provider=providers[Number($('provider').value)||0]?.provider||window.ethereum;if(!provider)throw Error('Open this link in the browser where your dev wallet is installed, or in its dapp browser.');
 if(provider!==wallet){for(const event of ['accountsChanged','chainChanged'])wallet?.removeListener?.(event,changedWallet);wallet=provider;for(const event of ['accountsChanged','chainChanged'])wallet.on?.(event,changedWallet)}
 await rpc('eth_requestAccounts');
 if(BigInt(await rpc('eth_chainId'))!==4663n){
  try{await rpc('wallet_switchEthereumChain',[{chainId:'0x1237'}])}
  catch(e){if(Number(e.code)!==4902)throw e;await rpc('wallet_addEthereumChain',[{chainId:'0x1237',chainName:'Robinhood Chain',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:['https://rpc.mainnet.chain.robinhood.com'],blockExplorerUrls:['https://robin.etherscan.io']}])}
 }
 await identity();const raw=localStorage.getItem(keyName);if(raw){const p=JSON.parse(raw);validate(p);intent=p}
 connected=true;$('prepare').disabled=!!intent;$('connect').textContent='Dev wallet connected';status('Connected to Robinhood mainnet.');await refresh();
}
function bind(id,fn){$(id).onclick=async()=>{if(busy)return;busy=true;try{await fn()}catch(e){status(reason(e))}finally{busy=false}}}
bind('connect',connect);bind('prepare',prepare);bind('refresh',refresh);bind('cancel-allowance',()=>refresh(true));bind('action',submit);
bind('recover',async()=>{await identity();if(!intent?.flight)throw Error('There is no pending submission.');const h=$('txhash').value.trim();if(!isHexString(h,32))throw Error('Enter a valid transaction hash.');const old=intent.flight.hash;intent.flight.hash=h;try{if(!await rpc('eth_getTransactionByHash',[h]))throw Error('Transaction not found.');await reconcile();save();await refresh()}catch(e){if(intent.flight)intent.flight.hash=old;throw e}});
bind('discard',async()=>{if(!connected||intent?.flight||!(await state()).clear)throw Error('Resolve the pending transaction or outstanding allowance first.');localStorage.removeItem(keyName);location.reload()});

