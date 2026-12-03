import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../site/',import.meta.url));
const origin='https://cutover.example',base=origin+'/cutover/';
const token='0x'+'11'.repeat(20), controller='0x'+'22'.repeat(20), oldWallet='0x'+'33'.repeat(20);
const A=10n**18n,addr='0x'+'44'.repeat(20);
const snapshots={};
for(const [id,minter,amount,nonce] of [['baseline',oldWallet,A,0],['handoff',controller,A,0],['rejected',controller,A,0],['dual',controller,2n*A,1]]){
  snapshots[id]={minter,totalSupplyWei:String(amount),recipientBalanceWei:String(amount),nextNonce:nonce};
}
const ids=['funding','token','controller','baseline','handoff','rejected','dual','refund'];
const transactions=ids.map((id,i)=>({id,hash:'0x'+String(i+1).repeat(64),status:id==='rejected'?0:1,blockNumber:123+i,gasUsed:21000,effectiveGasPriceWei:'10000',feeWei:'210000000'}));
const fixture={status:'verified',chainId:4663,tokenSymbol:'CUTDEMO',rejectedReason:'NotMinter()',oldWallet,token,controller,recipient:addr,amountWei:String(A),verifier:'0x891B273174f1F29653841Ff209111227cc3b7d72',transactions,snapshots,feeWei:String(210000000n*BigInt(ids.length))};
const checked=process.env.PROOF_FILE?JSON.parse(await fs.readFile(process.env.PROOF_FILE,'utf8')):fixture;
const errors=[],requests=[];
let chrome;
try {
  chrome=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
  async function pageFor(record,viewport){
    const ctx=await chrome.newContext({viewport,reducedMotion:'reduce'}),p=await ctx.newPage();
    p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>requests.push(r.url()));
    await ctx.route('**/*',async route=>{
      const u=new URL(route.request().url());assert.equal(u.origin,origin);assert.ok(u.pathname.startsWith('/cutover/'));
      const file=u.pathname.slice('/cutover/'.length)||'index.html';
      if(file==='proof.json')return route.fulfill({json:record});
      return route.fulfill({body:await fs.readFile(path.join(root,file)),contentType:({html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml'})[file.split('.').pop()]});
    });
    await p.goto(base);
    await p.waitForFunction(()=>document.getElementById('state').textContent!=='Loading evidence');
    await p.evaluate(()=>document.fonts.ready);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
    return p;
  }
  const desktop=await pageFor(checked,{width:1440,height:920});
  assert.equal(await desktop.locator('#state').innerText(),'Mainnet receipts verified');
  assert.equal(await desktop.locator('#token-address a').innerText(),checked.token);
  assert.equal(await desktop.locator('#gas-table tbody tr').count(),checked.transactions.length);
  assert.equal(await desktop.locator('#gas-review').isVisible(),false);
  await desktop.locator('#tab-handoff').focus();await desktop.keyboard.press('ArrowDown');
  assert.equal(await desktop.locator('#tab-rejected').getAttribute('aria-selected'),'true');
  assert.equal(await desktop.locator('#stage-result').innerText(),'Reverted as expected');
  assert.ok((await desktop.locator('#stage-data').innerText()).includes('NotMinter()'));
  assert.ok((await desktop.locator('#stage-link a').getAttribute('href')).endsWith(checked.transactions.find(t=>t.id==='rejected').hash));
  await desktop.keyboard.press('End');assert.equal(await desktop.locator('#tab-dual').getAttribute('aria-selected'),'true');
  assert.ok((await desktop.locator('#stage-data').innerText()).includes('0 → 1'));
  await desktop.locator('#tab-handoff').click();
  const mobile=await pageFor(checked,{width:390,height:844});
  await mobile.locator('#tab-rejected').click();assert.equal(await mobile.locator('#stage-result').innerText(),'Reverted as expected');
  const pending=await pageFor({chainId:4663,status:'pending'},{width:320,height:720});
  assert.equal(await pending.locator('#state').innerText(),'Awaiting mainnet receipts');assert.equal(await pending.locator('#stage-link a').count(),0);
  const quote=JSON.parse(await fs.readFile(new URL('../reports/mainnet-gas-review.json',import.meta.url),'utf8'));
  assert.ok((await pending.locator('#gas-summary').innerText()).includes(quote.estimatedFeesEth+' ETH'));
  assert.ok((await pending.locator('#gas-summary').innerText()).includes(Number(quote.quotedBlock).toLocaleString('en-US')));
  assert.equal(await pending.locator('#gas-review').isVisible(),true);
  assert.equal(await pending.locator('#gas-table tr').count(),0);
  const broken=structuredClone(checked);broken.snapshots.rejected.totalSupplyWei=String(BigInt(checked.snapshots.rejected.totalSupplyWei)+1n);
  const invalid=await pageFor(broken,{width:390,height:844});assert.equal(await invalid.locator('#state').innerText(),'Proof unavailable');
  assert.equal(await invalid.locator('#token-address a').count(),0);assert.equal(await invalid.locator('#gas-table tbody tr').count(),0);
  assert.equal(await invalid.locator('#gas-review').isVisible(),false);
  if(process.env.SCREENSHOT_DIR){await fs.mkdir(process.env.SCREENSHOT_DIR,{recursive:true});for(const [name,p] of [['desktop',desktop],['mobile',mobile]]){await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'cutover-'+name+'.png')});}}
  assert.deepEqual(errors,[]);assert.ok(requests.every(r=>r.startsWith(base)));console.log('Verified responsive layout, pending and inconsistent evidence, stage selection, keyboard navigation, receipt destinations, fee ledger, same token address and zero page errors. '+(process.env.PROOF_FILE?'Actual proof JSON used.':'Synthetic fixture used.'));
}finally{await chrome?.close();}
