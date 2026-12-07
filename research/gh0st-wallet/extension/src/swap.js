import qr from "qrcode-generator";
import {getAddress,ZeroAddress} from "ethers";
import {assets,identify,quote,part,format,walletBalance,draftText} from "./swap-core.mjs";
import {readRpc,chains} from "./review.mjs";
import {loadPortfolio} from "./portfolio.mjs";
const $=id=>document.getElementById(id),rpc=readRpc(4663);
const perm={origins:[chains[4663].rpc+"/*"]};
const chips=[...document.querySelectorAll(".presets button")];
let wallet=loadPortfolio().account,generation=0,balanceRun=0,timer,staleTimer,review=null,busy=false,preset=0;
function say(id,value){$(id).textContent=value;}
function short(addr){return addr.slice(0,6)+"…"+addr.slice(-4);}
function errorText(e){return /fetch|timeout|abort/i.test(e.message)?"Couldn’t reach Robinhood. Try again.":e.message;}
async function allow(){if(!await chrome.permissions.request(perm))throw Error("Allow Robinhood network access to load a live price.");}
let selecting="from";
function coinMark(asset){
  const mark=document.createElement("span");
  mark.className="coin-mark";
  mark.setAttribute("aria-hidden","true");
  switch(asset.ticker){
    case "ETH":
    case "WETH":
      mark.dataset.tone="eth";
      break;
    case "GH0ST":
      mark.dataset.tone="ghost";
      break;
    case "USDG":
    case "USDC":
    case "USDT":
      mark.dataset.tone="stable";
      mark.textContent="$";
      break;
    default:
      mark.textContent=asset.decimals==null?"?":asset.ticker.slice(0,2);
  }
  return mark;
}
function paintToken(side){
  const a=identify($(side).value);
  const name=a.decimals==null?short(a.address):a.ticker;
  const btn=$(side+"-picker");
  btn.replaceChildren(coinMark(a),document.createTextNode(name));
  btn.setAttribute("aria-label",(side==="from"?"You pay, ":"You receive, ")+name+". Choose token");
}
function renderTokens(){
  const query=$("search").value.trim().toLowerCase();
  const rows=assets.filter(a=>[a.name,a.ticker,a.address].some(s=>s.toLowerCase().includes(query)));
  if(!rows.length&&query.length===42){
    try{rows.push(identify($("search").value));}catch{/* Show the empty state. */}
  }
  const list=$("results");list.replaceChildren();
  if(!rows.length){list.textContent="No matching tokens. Try a symbol or paste a Robinhood contract address.";return;}
  const currentAddress=identify($(selecting).value).address;
  for(const asset of rows){
    const button=document.createElement("button");
    const symbol=document.createElement("strong"),name=document.createElement("span");
    symbol.textContent=asset.ticker;name.textContent=asset.decimals==null?asset.address:asset.name;
    name.className="asset-name";
    button.setAttribute("aria-current",String(asset.address===currentAddress));
    button.append(coinMark(asset),symbol,name);
    button.onclick=()=>{
      const prior=identify($(selecting).value).address;
      $(selecting).value=asset.address;
      if(asset.address!==prior)$(selecting).oninput();
      paintToken(selecting);$("picker").close();
    };
    list.append(button);
  }
}
for(const side of ["from","to"]){
  paintToken(side);
  $(side+"-picker").onclick=()=>{
    selecting=side;say("picker-title",side==="from"?"Choose what you pay":"Choose what you receive");
    $("search").value="";renderTokens();$("picker").showModal();$("search").focus();
  };
}
$("search").oninput=renderTokens;
$("picker").addEventListener("keydown",e=>{
  if(e.key==="Escape"){e.preventDefault();e.stopPropagation();$("picker").close();}
},true);
$("dismiss").onclick=()=>$("picker").close();
function showAccount(){
  say("account-toggle",wallet?short(wallet):"Add wallet");$("forget").hidden=!wallet;$("address").value=wallet;
}
function accountPanel(show){$("account-panel").hidden=!show;$("account-toggle").setAttribute("aria-expanded",String(show));if(show)$("address").focus();}
$("account-toggle").onclick=()=>{accountFormRun++;accountPanel($("account-panel").hidden);};
let accountFormRun=0;
$("address").oninput=()=>{accountFormRun++;say("account-status","");};
$("account-panel").onsubmit=async e=>{
  e.preventDefault();const id=++accountFormRun;
  try{
    const next=getAddress($("address").value.trim());await allow();
    say("account-status","Checking your wallet…");await walletBalance(rpc,next,assets[0]);
    if(id!==accountFormRun)return;
    wallet=next;accountPanel(false);showAccount();say("account-status","");
    clearPreset();changed();loadBalance();
  }catch(error){if(id===accountFormRun)say("account-status",/invalid address|checksum/i.test(error.message)?"Paste the full address from Receive on Android.":errorText(error));}
};
$("forget").onclick=()=>{accountFormRun++;wallet="";showAccount();accountPanel(false);clearPreset();changed();loadBalance();};
function clearPreset(){preset=0;for(const c of chips)c.setAttribute("aria-pressed","false");}
async function loadBalance(percent=0){
  const id=++balanceRun,account=wallet,original=$("size").value,editNumber=generation;
  $("retry-balance").hidden=true;
  for(const c of chips)c.disabled=true;
  if(!account){say("balance","Add a wallet to use balance shortcuts.");return;}
  try{
    const asset=identify($("from").value);
    if(!await chrome.permissions.contains(perm)){if(id===balanceRun){say("balance","Allow Robinhood access to read your balance.");$("retry-balance").hidden=false;}return;}
    if(id!==balanceRun)return;
    say("balance","Checking balance…");
    const s=await walletBalance(rpc,account,asset);
    if(id!==balanceRun||account!==wallet)return;
    say("balance","Available  "+format(s.balance,s.source.decimals)+" "+s.source.ticker);
    for(const chip of chips)chip.disabled=part(s.balance,parseInt(chip.textContent))===0n;
    if(!percent||editNumber!==generation||original!==$("size").value)return;
    const amount=part(s.balance,percent);
    if(!amount){say("status","The balance is too small for this percentage.");return;}
    $("size").value=format(amount,s.source.decimals);
    preset=percent;
    for(const c of chips)c.setAttribute("aria-pressed",String(parseInt(c.textContent)===preset));
    changed();
  }catch(error){if(id===balanceRun){say("balance",errorText(error));$("retry-balance").hidden=false;}}
}
$("retry-balance").onclick=async()=>{
  try{await allow();loadBalance();}catch(error){say("balance",errorText(error));}
};
for(const c of chips)c.onclick=()=>loadBalance(parseInt(c.textContent));
function terms(){
  const from=identify($("from").value),to=identify($("to").value),size=$("size").value.trim().replace(/^\./,"0.");
  if(from.address===to.address)throw Error("Choose two different tokens.");
  if(!/^(0|[1-9]\d*)(\.\d+)?$/.test(size)||!/[1-9]/.test(size))throw Error("Enter an amount greater than zero.");
  const slip=$("slip").value.trim();
  if(!/^(0|[1-9]\d?)(\.\d{1,2})?$/.test(slip))throw Error("Use a price tolerance from 0 to 99.99%.");
  const [whole,fraction=""]=slip.split(".");
  return [from,to,size,Number(whole)*100+Number(fraction.padEnd(2,"0")),wallet];
}
function compact(units,decimals){
  const full=format(units,decimals);const [whole,fraction=""]=full.split(".");
  const digits=whole==="0"?(fraction.search(/[1-9]/)+7):Math.max(0,7-whole.length);
  return fraction.length>digits?"≈ "+(whole+(digits?"."+fraction.slice(0,digits):"")):full;
}
function changed(){
  const id=++generation;busy=false;clearTimeout(timer);clearTimeout(staleTimer);review=null;
  say("estimate","");say("status","");$("preview").disabled=true;let fields;
  try{fields=terms();}catch(e){if($("size").value)say("status",e.message);return;}
  $("preview").disabled=false;
  timer=setTimeout(async()=>{
    try{
      if(!await chrome.permissions.contains(perm)||id!==generation)return;
      say("estimate","Finding price…");const q=await quote(rpc,...fields);
      if(id!==generation)return;
      say("estimate",compact(q.expected,q.to.decimals)+" "+q.to.ticker);
      staleTimer=setTimeout(()=>{if(id===generation)say("estimate","Preview to refresh price");},30000);
    }catch(e){if(id===generation)say("estimate",errorText(e));}
  },550);
}
$("from").oninput=()=>{clearPreset();$("size").value="";changed();loadBalance();};
$("to").oninput=changed;$("slip").oninput=changed;$("size").oninput=()=>{clearPreset();changed();};
$("size").addEventListener("blur",()=>{
  // Keep shorthand input convenient while presenting a leading zero in the review.
  const field=$("size");
  if(/^\.\d+$/.test(field.value))field.value="0"+field.value;
});
$("flip").onclick=()=>{const prev=$("from").value;$("from").value=$("to").value;$("to").value=prev;$("from").oninput();paintToken("from");paintToken("to");};
$("preview").onclick=async()=>{
  if(busy)return;const id=++generation;busy=true;clearTimeout(timer);clearTimeout(staleTimer);$("preview").disabled=true;
  try{
    const fields=terms();await allow();if(id!==generation)return;
    say("status","Finding your price…");const q=await quote(rpc,...fields);
    if(id!==generation)return;
    review=q;$("compose").hidden=true;$("review").hidden=false;$("handoff").hidden=true;
    say("output",compact(q.expected,q.to.decimals)+" "+q.to.ticker);
    say("pay",format(q.amount,q.from.decimals)+" "+q.from.ticker);
    say("floor",format(q.minimum,q.to.decimals)+" "+q.to.ticker);say("fee",format(q.cap,18)+" ETH");
    say("exact",format(q.expected,q.to.decimals)+" "+q.to.ticker);
    say("route","Uniswap V"+q.pool.version+" · "+q.pool.fee/10000+"%");
    say("source",q.from.address===ZeroAddress?"Native ETH":q.from.address);say("dest",q.to.address===ZeroAddress?"Native ETH":q.to.address);
    say("owner",q.wallet||"Choose on Android");say("tolerance",q.bps/100+"%");
    const shortfall=q.balance!==null&&q.balance<q.amount;
    say("notice",shortfall?"Your wallet needs another "+format(q.amount-q.balance,q.from.decimals)+" "+q.from.ticker+".":!q.compatible?"Select a compatible trading wallet on Android before swapping.":q.bps>=500?"High price tolerance. Check the minimum carefully.":"Review and sign on Android using a fresh price.");
    $("continue").disabled=shortfall||!q.compatible;$("review-title").focus();
    staleTimer=setTimeout(()=>{if(review===q){review=null;$("handoff").hidden=true;$("continue").disabled=true;say("notice","This preview expired. Edit the swap to refresh the price.");}},60000);
  }catch(e){if(id===generation)say("status",errorText(e));}
  finally{if(id===generation){busy=false;$("preview").disabled=false;}}
};
$("edit").onclick=()=>{$("review").hidden=true;$("compose").hidden=false;changed();loadBalance();$("size").focus();};
$("continue").onclick=()=>{
  if(!review||$("continue").disabled)return;
  const code=qr(0,"M");code.addData(draftText(review),"Byte");code.make();
  const n=code.getModuleCount(),scale=5,canvas=$("qr");canvas.width=canvas.height=(n+8)*scale;
  const ctx=canvas.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle="black";
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(code.isDark(y,x))ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
  $("handoff").hidden=false;$("handoff").scrollIntoView({block:"nearest"});
};
showAccount();clearPreset();changed();loadBalance();
