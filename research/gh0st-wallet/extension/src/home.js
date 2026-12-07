import {formatEther, getAddress} from "ethers";
import {readRpc, chains} from "./review.mjs";
import {loadPortfolio, savePortfolio, clearPortfolio, readPortfolio} from "./portfolio.mjs";

const byId=id=>document.getElementById(id);
const form=byId("home-form"), dialog=byId("home-switch");
const permission={origins:[chains[4663].rpc+"/*"]};
const rpc=readRpc(4663);
const initial=location.hash;
let saved=loadPortfolio(), snapshot=null, pending=null, revision=0;
const same=(a,b)=>a.account===b.account && a.fee===b.fee;
const isCurrent=id=>revision===id && same(saved,loadPortfolio());
const short=address=>address.slice(0,6)+"…"+address.slice(-4);
const eth=value=>value==null?"Unavailable":formatEther(value).replace(/\.0$/,"")+" ETH";
const status=(message="",error=false)=>{
  byId("home-status").textContent=message;
  byId("home-status").dataset.tone=error?"error":"";
};
const errorText=error=>error?.name==="TimeoutError" || error?.name==="TypeError"
  ?"Robinhood could not be reached. Try Refresh when you’re online."
  :error.message || "Could not read Robinhood balances.";
function textElement(tag,className,content){
  const element=document.createElement(tag);
  element.className=className;
  element.textContent=content;
  return element;
}
function render(){
  const connected=Boolean(saved.account), editing=!form.hidden;
  document.querySelector(".desk-card").classList.toggle("with-total",connected);
  byId("home-title").textContent=!connected?"Your wallet":saved.fee?"Total ETH":"Wallet ETH";
  byId("home-total").hidden=!connected;
  byId("home-total").textContent=snapshot?eth(snapshot.total):"—";
  byId("home-onboard").hidden=connected||editing;
  byId("home-accounts").hidden=!connected||editing;
  byId("home-forget").hidden=!connected;
  byId("home-block").textContent=snapshot?"Robinhood block "+snapshot.block.toLocaleString():"";
  const rows=byId("home-rows");
  rows.replaceChildren();
  if(!connected||editing)return;
  if(!snapshot){
    rows.append(textElement("p","subtle",short(saved.account)+" · Selected"));
    return;
  }
  const ordered=[...snapshot.accounts].sort((a,b)=>Number(a.kind==="fee")-Number(b.kind==="fee")
    || Number(Boolean(b.original))-Number(Boolean(a.original)) || a.address.localeCompare(b.address));
  for(const item of ordered){
    const fee=item.kind==="fee", selected=item.address.toLowerCase()===saved.account.toLowerCase();
    const name=fee?"Network fees":item.original?"Original wallet":item.version>=4?"Trading wallet":"Wallet";
    const row=textElement("div","home-row","");
    row.append(textElement("strong","",name));
    const addr=textElement("span","addr",short(item.address));
    addr.title=item.address;
    row.append(addr);
    if(fee||selected) row.append(textElement("span","row-action"+(selected?" selected":""),fee?"Gas only":"Selected"));
    else{
      const action=textElement("button","text-button row-action","Switch");
      action.type="button";
      action.setAttribute("aria-label","Switch to "+name+" "+item.address);
      action.onclick=()=>reviewSwitch({account:item.address,fee:saved.fee},snapshot);
      row.append(action);
    }
    row.append(textElement("span","amount",eth(item.balance)));
    rows.append(row);
  }
}
function openForm(){
  ++revision;
  form.hidden=false;
  byId("setup-title").textContent=saved.account?"Manage public addresses":"Connect your wallet";
  byId("home-account").value=saved.account;
  byId("home-fee").value=saved.fee;
  byId("home-save").disabled=false;
  status();
  render();
  byId("home-account").focus();
}
function reviewSwitch(next,result){
  pending={before:{...saved}, next, result};
  byId("switch-current").textContent=saved.account;
  byId("switch-next").textContent=next.account;
  dialog.showModal();
}
function finish(next,result){
  savePortfolio(next);
  saved=loadPortfolio();
  snapshot=result;
  ++revision;
  form.hidden=true;
  byId("home-save").disabled=false;
  render();
  announceRead();
}
function announceRead(){
  if(!snapshot)return;
  if(snapshot.scanLimited){
    status("Showing verified accounts from the first and latest 16 fee transactions. A complete total is unavailable.");
  }else if(!snapshot.complete || snapshot.total==null){
    status("Some balances could not be verified. Refresh to check again.");
  }else if(!saved.fee){
    status("Showing this wallet only. Add the network fee address in Manage to see your total ETH.");
  }else status();
}
async function refresh(requestPermission=false){
  if(!saved.account||!form.hidden)return;
  const id=++revision;
  const before={...saved};
  status("Checking Robinhood…");
  try{
    const granted=requestPermission?await chrome.permissions.request(permission):await chrome.permissions.contains(permission);
    if(!isCurrent(id))return;
    if(!granted)throw Error("Allow Robinhood access with Refresh to see current balances.");
    const result=await readPortfolio(rpc,before);
    if(!isCurrent(id))return;
    snapshot=result;
    render();
    announceRead();
  }catch(error){
    if(!isCurrent(id))return;
    snapshot=null;
    render();
    status(errorText(error),true);
  }
}
// Chrome can close toolbar popups while displaying a host-permission prompt.
function inToolbar(){return !initial && chrome.extension.getViews({type:"popup"}).includes(window);}
async function openStable(view){
  try{
    await chrome.windows.create({url:chrome.runtime.getURL("popup.html#"+view),type:"popup",width:448,height:715,focused:true});
    window.close();
  }catch{
    status("Chrome could not open the wallet window.",true);
  }
}
byId("connect-home").onclick=()=>inToolbar()?openStable("connect"):openForm();
byId("home-manage").onclick=()=>inToolbar()?openStable("connect"):openForm();
byId("home-refresh").onclick=async()=>{
  if(!inToolbar())return refresh(true);
  if(await chrome.permissions.contains(permission))return refresh();
  return openStable("refresh");
};
byId("home-cancel").onclick=()=>{
  ++revision;form.hidden=true;status();render();
  if(saved.account)refresh();else byId("connect-home").focus();
};
form.oninput=()=>{++revision;byId("home-save").disabled=false;status();};
form.onsubmit=async event=>{
  event.preventDefault();
  const id=++revision;
  try{
    const next={account:getAddress(byId("home-account").value.trim()),fee:byId("home-fee").value.trim()};
    if(next.fee)next.fee=getAddress(next.fee);
    byId("home-save").disabled=true;
    if(!await chrome.permissions.request(permission))throw Error("Robinhood access was declined. Your saved addresses are unchanged.");
    if(!isCurrent(id))return;
    status("Verifying your public accounts on Robinhood…");
    const result=await readPortfolio(rpc,next);
    if(!isCurrent(id))return;
    if(next.fee&&!result.feeVerified)throw Error("The fee address could not be verified. Check both addresses in Receive and try again.");
    if(saved.account&&saved.account.toLowerCase()!==next.account.toLowerCase())reviewSwitch(next,result);
    else finish(next,result);
  }catch(error){
    if(isCurrent(id))status(/invalid address|checksum/i.test(error.message)?"Paste the full public address from Receive on Android.":errorText(error),true);
  }finally{if(isCurrent(id))byId("home-save").disabled=false;}
};
byId("switch-confirm").onclick=()=>{
  const change=pending;
  dialog.close();
  if(!change || !same(change.before,loadPortfolio())){syncStorage();return;}
  finish(change.next,change.result);
};
byId("switch-cancel").onclick=()=>dialog.close();
dialog.addEventListener("close",()=>{pending=null;});
byId("home-forget").onclick=()=>{
  ++revision;clearPortfolio();saved=loadPortfolio();snapshot=null;
  form.reset();form.hidden=true;render();status("Public addresses cleared from Chrome.");byId("connect-home").focus();
};
function syncStorage(){
  const now=loadPortfolio();
  if(same(saved,now))return;
  ++revision;saved=now;snapshot=null;pending=null;
  if(dialog.open)dialog.close();
  form.hidden=true;render();status();refresh();
}
window.addEventListener("storage",syncStorage);
render();
if(initial)history.replaceState(null,"",location.pathname);
if(initial==="#connect")openForm();
else if(initial==="#refresh"){
  status("Select Refresh to allow Robinhood access.");
  byId("home-refresh").focus();
}else refresh();
