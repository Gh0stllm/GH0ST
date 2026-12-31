import {ZeroAddress,ZeroHash,formatEther,getAddress,isHexString,parseEther} from "ethers";
import {parsePayment,paymentDigest,verifyPaymentSignature} from "../../core/payment.mjs";
import {chains,readRpc,readAccount,inspectRequest,simulate} from "./review.mjs";
import {readWireFile} from "./wire-file.mjs";
import {loadPortfolio} from "./portfolio.mjs";

const el=id=>document.getElementById(id);
const roles=["primary","second"];
let request=null,revision=0,keyAccount="",expiryTimer;
const signed={primary:null,second:null};
const lastEditableSecond=253402300799n;

function say(id,message="",tone="") {
  const target=el(id+"-status");
  target.textContent=message;
  target.dataset.tone=tone;
  if(id==="preflight")el("check-panel").dataset.tone=tone;
}
function errorText(error) {
  return String(error?.shortMessage || error?.message || "Could not complete the request.").slice(0,220);
}
function localTime(seconds) {
  if(BigInt(seconds)>lastEditableSecond)return "";
  const d=new Date(Number(seconds)*1000);
  if(d.getFullYear()>9999)return "";
  const n=x=>String(x).padStart(2,"0");
  return d.getFullYear()+"-"+n(d.getMonth()+1)+"-"+n(d.getDate())+"T"+n(d.getHours())+":"+n(d.getMinutes())+":"+n(d.getSeconds());
}
function setNetworkLabels() {
  const c=chains[Number(el("network").value)], native=el("asset").value==="native";
  el("asset").options[0].textContent="Native "+c.symbol;
  el("amount-label").textContent=native?"Amount in "+c.symbol:"Amount in token base units";
  el("amount").placeholder=native?"0.00":"Whole base units";
  el("amount").inputMode=native?"decimal":"numeric";
  el("token-label").hidden=native;
  el("token").required=!native;
}
function clearRole(role) {
  signed[role]=null;
  el(role+"-file").value="";
  say(role);
}
function selectAccount(address) {
  const next=address.trim().toLowerCase();
  if(keyAccount===next)return;
  keyAccount=next;
  for(const role of roles)el(role+"-key").value="";
  el("nonce").value="";
}
function addressInput(id) {
  const value=el(id).value.trim();
  if(!isHexString(value,20))throw Error("Enter a 0x-prefixed, 20-byte wallet or contract address.");
  return getAddress(value);
}
function refreshExpiry() {
  clearTimeout(expiryTimer);
  if(!request)return;
  const remaining=BigInt(request.expiry)*1000n-BigInt(Date.now());
  if(remaining>0n){
    expiryTimer=setTimeout(refreshExpiry,Number(remaining>2147483647n?2147483647n:remaining));
    return;
  }
  revision++;
  request=null;
  for(const role of roles)clearRole(role);
  for(const id of ["save-request","copy-request","simulate","preflight"])el(id).disabled=true;
  say("preflight");say("simulate");
  say("handoff","This request has expired. Edit the transfer to choose a new expiry.","error");
}
window.addEventListener("focus",refreshExpiry);
document.addEventListener("visibilitychange",refreshExpiry);
function reset() {
  revision++;
  request=null;
  clearTimeout(expiryTimer);
  el("review").hidden=true;
  el("compose-screen").hidden=false;el("import-screen").hidden=true;
  el("transaction-details").open=false;el("verify-panel").open=false;el("cosign").open=false;
  el("check-panel").dataset.tone="";say("handoff");
  for(const role of roles)clearRole(role);
  el("simulate").disabled=true;
  say("simulate");say("preflight");say("form");
}
function readForm() {
  const chainId=Number(el("network").value),native=el("asset").value==="native",qty=el("amount").value.trim();
  const when=new Date(el("expiry").value).valueOf();
  if(!Number.isSafeInteger(when)||when<=Date.now()) throw Error("Select a future expiry time.");
  if(native&&!/^(0|[1-9]\d*)(\.\d{1,18})?$/.test(qty)) throw Error("Enter a positive amount with at most 18 decimal places.");
  const token=native?ZeroAddress:addressInput("token");
  if(!native&&token===ZeroAddress)throw Error("The zero address denotes the native asset. Select Native instead.");
  return parsePayment({schema:"gh0st-wallet/payment-v1",chainId,account:el("account").value.trim(),
    token,recipient:el("recipient").value.trim(),amount:native?parseEther(qty).toString():qty,
    nonce:el("nonce").value.trim(),expiry:String(Math.floor(when/1000))});
}
function present(p) {
  if(p.chainId!==4663)throw Error("This preview accepts Robinhood Chain payments only.");
  if(BigInt(p.expiry)<=BigInt(Math.floor(Date.now()/1000)))throw Error("This payment request has expired.");
  const digest=paymentDigest(p),native=p.token===ZeroAddress;
  el("send-amount").textContent=native?formatEther(p.amount):p.amount;
  el("send-unit").textContent=native?"ETH":"base units";
  el("asset-icon").className="asset-icon "+(native?"eth-icon":"token-icon");
  el("to").textContent=p.recipient;
  el("from").textContent=p.account;
  el("review-asset").textContent=native?"Native ETH":p.token;
  el("review-asset").classList.toggle("address",!native);
  const list=el("details-list");list.replaceChildren();
  const expiryRow=BigInt(p.expiry)<=lastEditableSecond?["Expires (UTC)",new Date(Number(p.expiry)*1000).toISOString()]:["Expiry (Unix seconds)",p.expiry];
  for(const [label,value] of [["Chain ID",String(p.chainId)],["Base units",p.amount],
    ["Nonce",p.nonce],expiryRow,["Digest",digest]]) {
    const row=document.createElement("div"),term=document.createElement("dt"),detail=document.createElement("dd");
    term.textContent=label;detail.textContent=value;row.append(term,detail);list.append(row);
  }
  request=Object.freeze({...p});
  for(const id of ["save-request","copy-request","preflight"])el(id).disabled=false;
  refreshExpiry();
  el("compose-screen").hidden=true;el("import-screen").hidden=true;el("review").hidden=false;
  el("edit").focus({preventScroll:true});window.scrollTo(0,0);
}
async function readFile(input,kind) {
  const f=input.files?.[0];if(!f)throw Error("Choose a JSON file.");
  if(f.size>64000)throw Error("File is larger than a GH0ST payment or signature file.");
  const raw=await f.text();
  return readWireFile(raw,kind);
}
function requireRequest() {
  if(!request)throw Error("Review a payment request first.");
  if(BigInt(request.expiry)<=BigInt(Math.floor(Date.now()/1000)))throw Error("This request has expired. Prepare a new request.");
  return request;
}
el("compose").addEventListener("input",event=>{
  reset();
  if(event.target===el("account"))selectAccount(event.target.value);
  if(event.target===el("asset")||event.target===el("token"))el("amount").value="";
  setNetworkLabels();
});
el("compose").addEventListener("submit",ev=>{ev.preventDefault();reset();try{present(readForm());}catch(e){say("form",errorText(e),"error");}});
el("import-request").addEventListener("change",async()=>{
  const input=el("import-request");reset();const v=revision;
  try{
    const p=parsePayment(await readFile(input,"payment"));
    if(revision!==v)return;
    if(p.chainId!==4663)throw Error("This preview accepts Robinhood Chain payments only.");
    const date=localTime(p.expiry);
    selectAccount(p.account);
    el("network").value=String(p.chainId);el("asset").value=p.token===ZeroAddress?"native":"erc20";setNetworkLabels();
    for(const f of ["account","recipient","nonce"])el(f).value=p[f];
    el("token").value=p.token===ZeroAddress?"":p.token;el("amount").value=p.token===ZeroAddress?formatEther(p.amount):p.amount;el("expiry").value=date;
    present(p);
  }catch(e){if(v===revision)say("form",errorText(e),"error");}finally{input.value="";}
});
function jsonDownload(name,data) {
  const uri=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+"\n"],{type:"application/json"}));
  const a=document.createElement("a");a.href=uri;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(uri),2000);
}
el("save-request").addEventListener("click",()=>{
  try{const p=requireRequest();jsonDownload("gh0st-payment-"+p.chainId+"-"+p.nonce+".json",p);say("handoff","Open the downloaded request in GH0ST Wallet on Android. Compare the recipient and amount on your phone.","ok");}
  catch(e){say("handoff",errorText(e),"error");}
});
el("copy-request").addEventListener("click",async()=>{
  const current=request;
  try{await navigator.clipboard.writeText(JSON.stringify(requireRequest(),null,2));if(request===current)say("handoff","Payment request copied.","ok");}
  catch(e){if(request===current)say("handoff","Copy unavailable. Use Save for Android.","error");}
});
function validateKey(role){
  const key=el(role+"-key").value.trim();
  if(!isHexString(key,32)||key.toLowerCase()===ZeroHash)throw Error("Enter the 32-byte public key shown by the signing device first.");
  return key;
}
for(const role of roles) {
  el(role+"-key").addEventListener("input",()=>{
    revision++;clearRole(role);say("simulate");el("simulate").disabled=!signed.primary;
  });
  el(role+"-file").addEventListener("change",async()=>{
    revision++;const v=revision;
    signed[role]=null;say(role);say("simulate");el("simulate").disabled=!signed.primary;
    try {
      const p=requireRequest(),pk=validateKey(role);
      const response=await readFile(el(role+"-file"),"signature");
      if(v!==revision)return;
      const otherRole=role==="second"?"primary":"second";
      if(el(otherRole+"-key").value.trim().toLowerCase()===pk.toLowerCase())throw Error("The second custodian needs a distinct public key.");
      requireRequest();
      verifyPaymentSignature(p,response,pk);
      signed[role]=response;
      say(role,"Signature matches this request and the entered public key.","ok");
    }catch(e){if(v===revision)say(role,errorText(e),"error");}
    finally{if(v===revision){el(role+"-file").value="";el("simulate").disabled=!signed.primary;}}
  });
}
async function permission(chainId) {
  const c=chains[chainId];
  if(!globalThis.chrome?.permissions?.request)throw Error("Open the installed Chrome extension for a live network read.");
  if(!await chrome.permissions.request({origins:[c.rpc+"/*"]}))throw Error("Network access was declined. Local verification is still available.");
}
function displayLimit(p,token,chainId){
  const value=n=>token===ZeroAddress?formatEther(n)+" "+chains[chainId].symbol:n+" base units";
  return "Per payment "+(p.perPayment===0n?"uncapped":value(p.perPayment))+" · UTC day "+(p.perDay===0n?"uncapped":value(p.perDay))+
    " · used today "+value(p.spentToday)+".";
}
el("preflight").addEventListener("click",async()=>{
  const current=request,button=el("preflight");button.disabled=true;
  try{
    const p=requireRequest();
    await permission(p.chainId);
    if(current!==request)return;
    say("preflight","Reading the onchain account and spending policy…");
    const checked=await inspectRequest(readRpc(p.chainId),p);
    if(current!==request)return;
    const balance=p.token===ZeroAddress?formatEther(checked.balance)+" ETH":checked.balance+" token base units";
    say("preflight","Unsigned check passed at block "+checked.blockNumber+". Account code, nonce, expiry and digest match. Asset balance "+
      balance+". "+displayLimit(checked,p.token,p.chainId)+" "+(checked.needsSecond?"A second signer is required.":"One signer is required.")+
      " Transfer execution is simulated after signature import.","ok");
  }catch(e){if(current===request)say("preflight",errorText(e),"error");}
  finally{if(current===request)button.disabled=!request;}
});
el("read").addEventListener("click",async()=>{
  reset();const v=revision,button=el("read");button.disabled=true;
  try {
    const chainId=Number(el("network").value),account=addressInput("account");
    const token=el("asset").value==="native"?ZeroAddress:addressInput("token");
    await permission(chainId);if(v!==revision)return;
    say("form","Checking the account implementation and verifier…");
    const state=await readAccount(readRpc(chainId),chainId,account,token);
    if(v!==revision)return;
    for(const [role,chainKey] of [["primary",state.publicKey],["second",state.secondPublicKey]]) {
      const entered=el(role+"-key").value.trim();
      if(entered && entered.toLowerCase()!==chainKey.toLowerCase())throw Error("A public key you entered differs from the onchain account. Compare the account and key again.");
    }
    el("nonce").value=state.nextNonce;el("primary-key").value=state.publicKey;
    el("second-key").value=state.secondPublicKey===ZeroHash?"":state.secondPublicKey;
    const cosign=state.secondPublicKey===ZeroHash?"One signer.":"Second signature for ERC-20s and native sends from "+formatEther(state.nativeCosignThreshold)+" "+chains[chainId].symbol+".";
    say("form","Verified at block "+state.blockNumber+". Nonce "+state.nextNonce+". "+cosign+" "+displayLimit(state,token,chainId),"ok");
  }catch(e){if(v===revision)say("form",errorText(e),"error");}finally{button.disabled=false;}
});
el("simulate").addEventListener("click",async()=>{
  const v=revision;el("simulate").disabled=true;
  try {
    const p=requireRequest(),primary=signed.primary,secondary=signed.second;
    if(!primary)throw Error("Import a matching primary approval first.");
    await permission(p.chainId);if(v!==revision)return;
    say("simulate","Verifying the deployed code, signing policy and simulated execution…");
    const sim=await simulate(readRpc(p.chainId),p,primary,secondary);
    if(v===revision)say("simulate","Simulation passed at block "+sim.blockNumber+". "+
      (sim.needsSecond?"Two onchain signing keys matched. ":"The onchain signing key matched. ")+
      "Estimated fee "+sim.fee+" "+chains[p.chainId].symbol+" ("+sim.gas.toLocaleString()+" gas). "+displayLimit(sim,p.token,p.chainId)+" No transaction was sent.","ok");
  }catch(e){if(v===revision)say("simulate",errorText(e),"error");}
  finally{el("simulate").disabled=!signed.primary;}
});
el("edit").addEventListener("click",()=>{reset();el("recipient").focus();});
el("show-compose").addEventListener("click",()=>{reset();el("account").focus();});
for(const id of ["import-link","choose-file"]) {
  el(id).addEventListener("click",()=>el("import-request").click());
}
const homeAccount=loadPortfolio().account;
if(homeAccount){
  selectAccount(homeAccount);
  el("account").value=homeAccount;
}
if(location.hash==="#import") {
  el("compose-screen").hidden=true;el("import-screen").hidden=false;
  el("choose-file").focus({preventScroll:true});
}
el("expiry").value=localTime(Math.floor(Date.now()/1000)+30*60);
setNetworkLabels();
