// Disposable keys. No real wallet, external network or transaction submission.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {Wallet} from 'ethers';
import {verifySetupKeys} from '../setup/keys.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
const origin='https://cutover.example',token=Wallet.createRandom().address,signer=Wallet.createRandom(),calls=[];
const base=new URL('../site/',import.meta.url),pass='only disposable test material';
async function download(page,click){
  const [d]=await Promise.all([page.waitForEvent('download'),click()]);
  const stream=await d.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);
  return Buffer.concat(chunks);
}
const jsonFile=(name,buffer)=>({name,mimeType:'application/json',buffer});
try{
  const context=await browser.newContext();
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());if(url.origin!==origin){throw Error('Unexpected network request '+url.origin);}
    const path=url.pathname.slice(1);
    if(path==='host')return route.fulfill({contentType:'text/html',body:'<div id="host"></div>'});
    const safe=new Set(['keys.html','setup-keys.js','setup-keys-worker.js','cutover.css','setup-keys.css','mark.svg']);
    if(!safe.has(path))return route.fulfill({status:404,body:''});
    return route.fulfill({contentType:path.endsWith('.js')?'text/javascript':path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'image/svg+xml',body:await readFile(new URL(path,base))});
  });
  const host=await context.newPage();await host.goto(origin+'/host');
  await host.exposeFunction('walletProof',async q=>{
    calls.push(q.method);
    if(q.method==='eth_chainId')return '0x1237';
    if(q.method==='eth_requestAccounts'||q.method==='eth_accounts')return [signer.address];
    assert.equal(q.method,'eth_signTypedData_v4');const typed=JSON.parse(q.params[1]),{EIP712Domain,...types}=typed.types;
    assert.equal(typed.domain.name,'GH0ST Cutover Key Setup');return signer.signTypedData(typed.domain,types,typed.message);
  });
  await host.evaluate(async ({token})=>{
    const {mountSetupKeys}=await import('/setup-keys.js');window.ethereum={request:window.walletProof};
    mountSetupKeys(document.querySelector('#host'),{token,onReady:s=>{window.keys=s;}});
  },{token});
  await host.getByRole('button',{name:'Use connected wallet'}).click();await host.getByRole('button',{name:'Create key request'}).click();
  const req=await download(host,()=>host.getByRole('button',{name:'Download public request'}).click());
  const desk=await context.newPage();await desk.goto(origin+'/keys.html');
  await desk.locator('[data-key=input]').setInputFiles(jsonFile('request.json',req));await desk.getByRole('button',{name:'Review request'}).click();
  await desk.waitForFunction(token=>document.querySelector('[data-key=details]').textContent.includes(token),token);
  await desk.getByText('Create an encrypted backup',{exact:true}).click();await desk.locator('[data-key=newpass]').fill(pass);
  const backup=await download(desk,()=>desk.getByRole('button',{name:'Download new encrypted backup'}).click());
  await desk.locator('[data-key=backup]').setInputFiles(jsonFile('backup.json',backup));await desk.locator('[data-key=pass]').fill(pass);
  const pub=await download(desk,()=>desk.getByRole('button',{name:'Restore and sign reviewed request'}).click());
  assert.equal(JSON.parse(pub).format,'cutover/key-response-v1');assert(!pub.includes('ciphertext'));
  await host.locator('[data-key=response]').setInputFiles(jsonFile('proof.json',pub));await host.getByRole('button',{name:'Verify public proof'}).click();
  await host.getByRole('button',{name:'Sign key setup in wallet'}).click();await host.waitForFunction(()=>Boolean(window.keys));
  const proof=await host.evaluate(()=>window.keys);
  assert(verifySetupKeys(proof,token));assert(!calls.includes('eth_sendTransaction'));
  await host.locator('[data-key=owner]').fill('0x');assert.equal(await host.evaluate(()=>window.keys),null);
  console.log('Cross-device backup, restore, public-key response, actual wallet signature and invalidation all passed in Chrome.');
}finally{await browser.close();}
