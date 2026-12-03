// Run the production browser bundles on an in-process chain. Wallet writes and public
// RPC calls are intercepted. No real accounts, external calls or mainnet transactions.
import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {ContractFactory,Wallet} from 'ethers';
import {localEvm} from '../test/local.mjs';
import {projectToken} from '../setup/templates/project-token.mjs';
import {VERIFIER} from '../setup/plan.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base='https://cutover.example/cutover/',root=fileURLToPath(new URL('../site/',import.meta.url));
const storageKey='gh0st.cutover.project-setup.v1';
const env=await localEvm(4663), rpc=(method,params)=>env.rpc.request({method,params});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
const errors=[];
try{
  await rpc('evm_setAccountCode',[VERIFIER,(await readFile(new URL('../test/guard-verifier-runtime.hex',import.meta.url),'utf8')).trim()]);
  const [admin,signer,other]=await rpc('eth_accounts',[]);
  const artifact=projectToken(),token=await new ContractFactory(artifact.abi,artifact.evm.bytecode.object,env.sponsor).deploy(admin);
  await token.waitForDeployment();const address=await token.getAddress();
  const signerKey=new Wallet(env.rpc.getInitialAccounts()[signer.toLowerCase()].secretKey);
  const unsafe=await new ContractFactory('[]','0x6001600c60003960016000f300',env.sponsor).deploy();
  await unsafe.waitForDeployment();
  const context=await browser.newContext({viewport:{width:1380,height:900},reducedMotion:'reduce',acceptDownloads:true,serviceWorkers:'block'});
  let selected=signer, sent=0, lostHash=true;
  await context.exposeBinding('testSetupWallet',async(_,args)=>{
    if(args.method==='eth_accounts'||args.method==='eth_requestAccounts')return [selected];
    if(args.method==='eth_signTypedData_v4'){
      assert.equal(args.params[0].toLowerCase(),signer);
      const {domain,types,message}=JSON.parse(args.params[1]);delete types.EIP712Domain;
      return signerKey.signTypedData(domain,types,message);
    }
    if(args.method==='eth_sendTransaction'){
      sent++;const hash=await rpc(args.method,args.params);
      if(lostHash){lostHash=false;throw Error('Test wallet lost its response after broadcast.');}
      return hash;
    }
    assert(['eth_getBlockByNumber','eth_chainId'].includes(args.method));return rpc(args.method,args.params||[]);
  });
  await context.addInitScript(()=>Object.defineProperty(window,'ethereum',{value:{request:args=>window.testSetupWallet(args)}}));
  await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin==='https://rpc.mainnet.chain.robinhood.com'){
      const {id,method,params}=route.request().postDataJSON();assert(!/send|sign/.test(method));
      let body;try{body={jsonrpc:'2.0',id,result:await rpc(method,params)};}
      catch(e){body={jsonrpc:'2.0',id,error:{code:e.code||-32000,message:String(e.message)}};}
      return route.fulfill({headers:{'access-control-allow-origin':'*','content-type':'application/json'},body:JSON.stringify(body)});
    }
    assert.equal(u.origin,new URL(base).origin,'Unexpected network destination');
    const name=u.pathname.slice('/cutover/'.length)||'index.html';
    const mime={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',json:'application/json',woff2:'font/woff2'};
    await route.fulfill({body:await readFile(path.join(root,name)),contentType:mime[path.extname(name).slice(1)]});
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(14000);
  await page.goto(base+'#setup');
  const setup=page.locator('#setup'),msg=page.locator('#setup-message'),keyStatus=page.locator('[data-key=status]');
  const click=name=>setup.getByRole('button',{name,exact:true}).click();
  const text=async(loc,needle)=>{await loc.filter({hasText:needle}).waitFor({state:'visible'});};
  const fit=async addr=>{await page.locator('#setup-token').fill(addr);await click('Check permissions');await page.locator('#setup-fit .setup-fit-grid').waitFor();};
  await page.locator('#setup-token').fill('0xzz');await click('Check permissions');
  await text(msg,'40 hexadecimal');assert.equal(sent,0);
  await fit(await unsafe.getAddress());assert.equal(await page.locator('#setup-continue').isVisible(),false);
  await fit(address);assert.equal(await page.locator('#setup-fit .setup-fit-item').count(),4);await text(page.locator('#setup-fit'),'Every mint');
  for(const width of [1380,390,320]){
    await page.setViewportSize({width,height:850});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Horizontal overflow at '+width);
    if(process.env.SCREENSHOT_DIR){await mkdir(process.env.SCREENSHOT_DIR,{recursive:true});await setup.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'setup-eligibility-'+width+'.png')});}
  }
  await page.setViewportSize({width:1380,height:900});await click('Continue to keys');
  await click('Use connected wallet');await text(keyStatus,'Wallet selected');await click('Create key request');await text(keyStatus,'Public key request is ready');
  await setup.getByText('Set up the post-quantum key on this device',{exact:true}).click();
  await setup.getByText('Create an encrypted backup',{exact:true}).click();
  const passphrase='temporary-browser-fixture-passphrase';
  await page.locator('[data-key=newpass]').fill(passphrase);
  const backupPromise=page.waitForEvent('download');await click('Download new encrypted backup');const backup=await backupPromise;
  await page.locator('[data-key=backup]').setInputFiles(await backup.path());await page.locator('[data-key=pass]').fill(passphrase);
  await click('Restore backup and prove possession');await text(keyStatus,'Post-quantum proof verified');
  await click('Sign key setup in wallet');await text(keyStatus,'Both keys verified');
  assert.equal(sent,0);
  selected=other;await click('Connect admin & prepare review');await text(msg,'current authority');assert.equal(sent,0);
  selected=admin;await click('Connect admin & prepare review');await text(msg,'Preparing this review has spent no ETH');
  assert.equal(await page.locator('#setup-review .setup-tx').count(),2);assert.equal(sent,0);
  await click('Simulate deployment');await text(msg,'Simulation passed');
  assert.equal(await setup.getByRole('button',{name:'Review deployment in wallet'}).isEnabled(),false);
  assert.equal(sent,0);
  if(process.env.SCREENSHOT_DIR)await setup.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'setup-deployment-review.png')});
  await page.locator('#setup-ack').check();await click('Review deployment in wallet');await text(msg,'Wallet request recorded');assert.equal(sent,1);
  const first=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),storageKey);
  assert(first.records[0].attempted && !first.records[0].hash);assert(!JSON.stringify(first).includes(passphrase));assert(!first.keys.secretKey);
  // A tampered enrollment cannot be resumed, even with a valid recorded plan.
  await page.evaluate(k=>{const r=JSON.parse(localStorage.getItem(k));r.keys.walletSignature='0x'+'00'.repeat(65);localStorage.setItem(k,JSON.stringify(r));},storageKey);
  await page.reload();await click('Resume saved review');await page.waitForFunction(()=>document.querySelector('#setup-message').dataset.error==='true');assert.equal(sent,1);
  await page.evaluate(([k,r])=>localStorage.setItem(k,JSON.stringify(r)),[storageKey,first]);await page.reload();
  await click('Resume saved review');await text(msg,'Review restored');await text(page.locator('#setup-journal'),'Deploy controller confirmed');
  assert.equal(sent,1);
  // Another ordinary transaction consumed the previously reviewed sequential nonce.
  await rpc('eth_sendTransaction',[{from:admin,to:admin,value:'0x0',gas:'0x5208'}]);
  await click('Simulate handoff');await text(msg,'nonce has changed');
  await click('Recheck consumed handoff nonce');await text(msg,'New handoff review ready');
  assert.equal(sent,1);await click('Simulate handoff');await text(msg,'Simulation passed');await page.locator('#setup-ack').check();
  await click('Review handoff in wallet');await text(msg,'Authority handoff verified');assert.equal(sent,2);
  await page.reload();await click('Resume saved review');await text(msg,'Deployment and handoff receipts verified');
  assert.equal(await page.locator('#setup-journal a[href*="/tx/"]').count(),2);assert.equal(sent,2);
  await page.setViewportSize({width:390,height:850});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);await context.close();
  console.log('Desktop and mobile wizard passed. A real local token retained its address. Separate ECDSA/PQ key enrollment, no pre-review writes, permission limits, lost-hash recovery, tampered keys, both wallet steps and canonical receipts verified.');
}finally{await browser.close();await env.close();}
