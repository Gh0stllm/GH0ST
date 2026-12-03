import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {Wallet, getBytes, hexlify, TypedDataEncoder} from 'ethers';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {iface, VERIFIER, prepareAction} from '../controls/action.mjs';
import {domain} from '../controls/typed.mjs';
import pins from '../controls/runtime-pins.json' with {type:'json'};

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin='https://cutover.example/';
const wallet=Wallet.createRandom(), proxy=Wallet.createRandom().address, controller=Wallet.createRandom().address,keys=slh.keygen();
const build=JSON.parse(await readFile(new URL('../controls/artifacts/compiled.json',import.meta.url)));
const runtime=getBytes('0x'+build.contracts['contracts/ControlsController.sol'].ControlsController.evm.deployedBytecode.object);
const values={target:proxy,ownerECDSA:wallet.address,pqPublicKey:hexlify(keys.publicKey),verifier:VERIFIER};
for(const [name,locations] of Object.entries(pins.ControlsController.immutableReferences)){
 for(const {start,length}of locations)runtime.set(getBytes('0x'+values[name].slice(2).padStart(length*2,'0')),start);
}
const verifierCode=(await readFile(new URL('../test/guard-verifier-runtime.hex',import.meta.url),'utf8')).trim();
const draft={schemaVersion:1,kind:'cutover-controls-draft',chainId:4663,controller,proxy,action:'fee',nonce:'0',
  expiry:String(Math.floor(Date.now()/1000)+86400),params:{bps:'50',recipient:wallet.address}};
const action=prepareAction(draft);
const ecdsa=await wallet.signTypedData(action.domain,action.schema,action.payload);
const quantum=hexlify(slh.sign(getBytes(action.digest),keys.secretKey));keys.secretKey.fill(0);
const state={...values,responder:wallet.address,authority:controller,nextNonce:0n,paused:false,pauseEpoch:0n,domainSeparator:TypedDataEncoder.hashDomain(domain(4663,controller))};
const block={number:'0x64',hash:'0x'+'aa'.repeat(32),timestamp:'0x'+Math.floor(Date.now()/1000).toString(16)};
const hash='0x'+'88'.repeat(32);
const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:390,height:860}});
 await page.addInitScript(({sender,sig,hash})=>{
   window.captured=[];
   window.ethereum={request:async q=>{
     window.captured.push(q);
     if(q.method==='eth_chainId')return '0x1237';
     if(q.method==='eth_accounts'||q.method==='eth_requestAccounts')return [sender];
     if(q.method==='eth_signTypedData_v4')return sig;
     if(q.method==='eth_sendTransaction')return hash;
     throw Error('Unexpected wallet method');
   }};
 },{sender:wallet.address,sig:ecdsa,hash});
 await page.route(origin+'**',async route=>{
   if(route.request().url()===origin+'controls-wallet.js')return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('../site/controls-wallet.js',import.meta.url))});
   return route.fulfill({contentType:'text/html',body:'<!doctype html><div id="control-draft"><pre id="control-json">'+JSON.stringify(draft)+'</pre></div><div id="controls-wallet-mount"></div><script type="module" src="controls-wallet.js"></script>'});
 });
 await page.route('https://rpc.mainnet.chain.robinhood.com/**',async route=>{
   const j=route.request().postDataJSON();let result;
   if(j.method==='eth_chainId')result='0x1237';
   else if(j.method==='eth_getBlockByNumber')result=block;
   else if(j.method==='eth_getCode')result=j.params[0]===controller?hexlify(runtime):verifierCode;
   else if(j.method==='eth_estimateGas')result='0x123456';
   else if(j.method==='eth_call'){
     const func=iface.getFunction(j.params[0].data.slice(0,10));
     result=func.name==='executeFee'?'0x':iface.encodeFunctionResult(func.name,[state[func.name]]);
   }else throw Error(j.method);
   return route.fulfill({contentType:'application/json',body:JSON.stringify({jsonrpc:'2.0',id:j.id,result})});
 });
 await page.goto(origin);
 await page.getByText('Approve or relay this draft').click();
 await page.getByRole('button',{name:'Check live configuration'}).click();
 await page.waitForFunction(()=>document.querySelector('output').textContent.includes('Approval digest'));
 assert.equal(await page.evaluate(()=>window.captured.length),0);
 await page.getByRole('button',{name:'Sign this action in my wallet'}).click();
 await page.waitForFunction(()=>document.querySelector('[name=ecdsa]').value.length===132);
 const request=await page.evaluate(()=>window.captured.find(q=>q.method==='eth_signTypedData_v4'));
 assert.equal(request.params[0],wallet.address);assert.deepEqual(JSON.parse(request.params[1]),action.typedData);
 await page.locator('input[type=file]').setInputFiles({name:'pq.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({digest:action.digest,signature:quantum}))});
 await page.getByRole('button',{name:'Simulate transaction'}).click();
 await page.getByRole('button',{name:'Review transaction in wallet'}).waitFor({state:'visible'});
 assert.equal(await page.evaluate(()=>window.captured.filter(q=>q.method==='eth_sendTransaction').length),0);
 await page.getByRole('button',{name:'Review transaction in wallet'}).click();
 await page.getByRole('link',{name:'View transaction on Robinhood'}).waitFor();
 const tx=await page.evaluate(()=>window.captured.find(q=>q.method==='eth_sendTransaction').params[0]);
 assert.equal(tx.to,controller);assert.equal(tx.value,'0x0');assert.equal(tx.chainId,'0x1237');
 const [rate,recipient,,,sig,pq]=iface.decodeFunctionData('executeFee',tx.data);assert.deepEqual([rate,recipient,sig,pq],[50n,wallet.address,ecdsa,quantum]);
 assert.equal(await page.getByRole('link',{name:'View transaction on Robinhood'}).getAttribute('href'),'https://robin.etherscan.io/tx/'+hash);
 console.log('Wallet browser flow passed with disposable keys and a mock wallet. Explicit simulation and submission were separate.');
}finally{await browser.close();}
