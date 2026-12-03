import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Wallet, keccak256, parseEther } from 'ethers';
import { deploy, localEvm, balance } from '../test/local.mjs';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../',import.meta.url)),base='https://guard.example/guard/';
const env=await localEvm(4663);let chrome;
const errors=[];
const gates=new Map();
function holdNextCodeRead(address){
  let signal,resume;const entered=new Promise(r=>{signal=r;}),release=new Promise(r=>{resume=r;});
  gates.set(address,{signal,release});return {entered,resume};
}
const asFile=(name,json)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(json))});
try{
  await env.rpc.request({method:'evm_setTime',params:[Date.now()]});
  const build=JSON.parse(await fs.readFile(path.join(root,'artifacts/compiled.json')));
  const {contract:f}=await deploy(build,'GhostGuardFactory',env.sponsor);
  const ids=await env.rpc.request({method:'eth_accounts',params:[]});
  const owner=ids[0],recipient=ids[2],sponsor=ids[1];
  const ephemeral=env.rpc.getInitialAccounts(),wallet=new Wallet(ephemeral[owner].secretKey);
  const factory=await f.getAddress(),verifier=await f.verifier(),manifest={chainId:4663,factory,verifier,factoryCodeHash:keccak256(await env.provider.getCode(factory)),verifierCodeHash:keccak256(await env.provider.getCode(verifier)),deploymentBlock:1};
  chrome=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
  async function pageFor(connected,viewport){
    const ctx=await chrome.newContext({viewport:viewport||{width:1280,height:900},acceptDownloads:true});
    await ctx.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='https://guard.example'||!url.pathname.startsWith('/guard/'))throw Error('Unexpected external request: '+url.href);
      const file=url.pathname.slice('/guard/'.length)||'index.html';
      if(file==='deployment.json')return route.fulfill({json:manifest});
      const contentType=({html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',woff2:'font/woff2'})[file.split('.').pop()]||'application/octet-stream';
      return route.fulfill({body:await fs.readFile(path.join(root,'site',file)),contentType});
    });
    const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);
    if(connected){
      await page.exposeFunction('testWallet',async({method,params})=>{
        if(method==='eth_getCode'&&gates.has(connected)){
          const gate=gates.get(connected);gates.delete(connected);gate.signal();await gate.release;
        }
        if(method==='eth_accounts'||method==='eth_requestAccounts')return [connected];
        if(method==='eth_signTypedData_v4'){
          const {domain,types,message}=JSON.parse(params[1]);delete types.EIP712Domain;
          if(connected!==owner)throw Error('The sponsor cannot authorize payments.');
          return wallet.signTypedData(domain,types,message);
        }
        return env.rpc.request({method,params:params||[]});
      });
      await page.addInitScript(()=>{window.ethereum={request:args=>window.testWallet(args),on:()=>{}};});
    }
    await page.goto(base);await page.locator('#offline-ready').filter({hasText:'Signing code loaded'}).waitFor({state:'attached'});return page;
  }
  const online=await pageFor(owner),offline=await pageFor(null,{width:390,height:844});
  const waitText=(page,text)=>page.waitForFunction(s=>document.querySelector('#status').textContent.includes(s),text,{timeout:90000});
  const dl=async(page,selector)=>{const [d]=await Promise.all([page.waitForEvent('download',{timeout:90000}),page.click(selector)]);return JSON.parse(await fs.readFile(await d.path(),'utf8'));};
  if(process.env.SCREENSHOT_DIR){await fs.mkdir(process.env.SCREENSHOT_DIR,{recursive:true});await online.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'guard-desktop.png')});await offline.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'guard-mobile.png')});}
  await offline.context().setOffline(true);
  await offline.locator('.tabs [data-view=key]').click();const backupPassword='isolated-test-key-passphrase-only';
  await offline.fill('#new-password',backupPassword);await offline.fill('#confirm-password',backupPassword);
  const backup=await dl(offline,'#make-key');assert.equal(backup.cipher,'AES-256-GCM');
  await offline.setInputFiles('#backup-file',asFile('backup.json',backup));await offline.fill('#key-password','wrong');await offline.click('#unlock');await waitText(offline,'Unable to unlock');
  await offline.fill('#key-password',backupPassword);await offline.click('#unlock');await waitText(offline,'Backup verified.');
  const pub=await dl(offline,'#public-export');assert.equal(pub.publicKey,backup.publicKey);
  await online.click('#connect');await waitText(online,'Wallet connected');await online.setInputFiles('#public-file',asFile('public.json',pub));await waitText(online,'proof of possession verified');
  await online.fill('#recipients',recipient);await online.fill('#per','0.01');await online.fill('#daily','0.02');await online.check('#policy-ok');
  await online.click('#prepare-create');await online.locator('#create-review').waitFor();await online.click('#create-vault');await waitText(online,'Your empty vault is ready');
  const vault=await online.inputValue('#vault');assert(await f.isVault(vault));
  await online.fill('#fund-amount','0.01');
  const depositGate=holdNextCodeRead(owner);await online.click('#fund');await depositGate.entered;
  await online.fill('#fund-amount','0.02');depositGate.resume();await waitText(online,'deposit details changed');
  assert.equal(await balance(env.rpc,vault),0n);
  await online.fill('#fund-amount','0.01');await online.click('#fund');await waitText(online,'Deposited 0.01 ETH');
  await online.fill('#pay-to',recipient);await online.fill('#pay-amount','0.001');await online.click('#prepare-payment');await waitText(online,'Review the payment below');
  await online.click('#wallet-sign');await waitText(online,'Wallet signature verified');const partial=await dl(online,'#export');
  const changed=structuredClone(partial);changed.payment.amount='999';await offline.setInputFiles('#offline-file',asFile('changed.json',changed));await waitText(offline,'do not match');
  await offline.setInputFiles('#offline-file',asFile('wallet.json',partial));await waitText(offline,'verified locally');await offline.click('#pq-sign');await waitText(offline,'Both signatures verified.');
  const signed=await dl(offline,'#export-offline');
  const submit=await pageFor(sponsor);await submit.click('#connect');await waitText(submit,'Wallet connected');await submit.locator('.tabs [data-view=manage]').click();
  const broken=structuredClone(signed);broken.pqSignature=broken.pqSignature.slice(0,-2)+(broken.pqSignature.endsWith('ff')?'00':'ff');
  await submit.setInputFiles('#import-payment',asFile('bad.json',broken));await waitText(submit,'signature is invalid');
  await submit.setInputFiles('#import-payment',asFile('signed.json',signed));await waitText(submit,'checked against its Robinhood vault');const before=await balance(env.rpc,recipient);
  await submit.fill('#fund-amount','0.00001');await submit.click('#fund');await waitText(submit,'other wallet');
  const paymentGate=holdNextCodeRead(sponsor);await submit.click('#send-payment');await paymentGate.entered;
  await submit.fill('#pay-amount','0.002');paymentGate.resume();await waitText(submit,'payment changed');
  assert.equal(await balance(env.rpc,recipient),before);
  await submit.setInputFiles('#import-payment',asFile('signed.json',signed));await waitText(submit,'checked against its Robinhood vault');
  await submit.click('#send-payment');await waitText(submit,'Paid 0.001 ETH');assert.equal(await balance(env.rpc,recipient)-before,parseEther('0.001'));
  await submit.setInputFiles('#import-payment',asFile('replay.json',signed));await waitText(submit,'no longer current');
  const mobileFits=await offline.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);assert(mobileFits);assert.deepEqual(errors,[]);
  console.log('PASS: encrypted backup round trip, wrong-password refusal, public-key proof, compatible wallet, factory creation, funding, wallet authorization, disconnected signing device, other-owner deposit acknowledgement, edited deposit and payout cancellation, tamper checks, independent sponsor, exact payout, replay refusal, 390px layout, zero uncaught browser errors. Isolated EVM only.');
}finally{await chrome?.close();await env.close();}
