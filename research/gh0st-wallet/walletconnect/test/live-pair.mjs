// A public relay smoke test. No blockchain RPC, signing keys or transactions are used.
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {Core} from '@walletconnect/core';
import {SignClient} from '@walletconnect/sign-client';
const require=createRequire(new URL('../../extension/package.json',import.meta.url));
const {chromium}=require('playwright-core');
const assets=new URL('../../android/app/src/main/assets/walletconnect/',import.meta.url);
const projectId=(await readFile(new URL('project-id.txt',assets),'utf8')).trim();
const chain=process.argv.includes('--ethereum')?'eip155:1':'eip155:4663',account='0x0000000000000000000000000000000000000001';
const origin='https://gh0st-walletconnect.invalid';
const data=new Map();
const storage={getKeys:async()=>Array.from(data.keys()),getEntries:async()=>Array.from(data.entries()),getItem:async k=>data.get(k),setItem:async(k,v)=>{data.set(k,v);},removeItem:async k=>{data.delete(k);}};
let browser,step='launch browser',status,lastError='';
const timer=setTimeout(()=>{console.error('Timed out during '+step+(lastError?'. '+lastError:''));process.exit(1);},95000);
function mask(s){return String(s).replace(/wc:[^\s]+/g,'<pairing>').replace(/\b[a-z0-9_-]{32,}\b/gi,'<redacted>').slice(0,250);}
function emit(s){step=s;console.log(s);}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function poll(test){const start=Date.now();while(Date.now()-start<25000){if(test())return;await delay(120);}throw Error('Timed out during '+step+(lastError?'. '+lastError:''));}
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--no-first-run','--disable-background-networking']});
  const context=await browser.newContext();
  await context.route(origin+'/**',async route=>{
    const pathname=new URL(route.request().url()).pathname;
    if(!['/index.html','/bridge.js'].includes(pathname))return route.abort();
    await route.fulfill({body:await readFile(new URL(pathname.slice(1),assets)),contentType:pathname.endsWith('.js')?'application/javascript':'text/html'});
  });
  const page=await context.newPage();
  page.on('pageerror',e=>{lastError=mask(e.message);console.error('browser error: '+lastError);});
  page.on('console',m=>{if(m.type()==='error')console.error('browser: '+mask(m.text().replace(/wss?:\/\/[^ ]+/g,'relay endpoint').replace(/https?:\/\/[^ ]+/g,'HTTPS endpoint')));});
  page.on('websocket',s=>{console.log('WebSocket '+new URL(s.url()).hostname);s.on('socketerror',e=>{lastError=mask(String(e).replace(/wss?:\/\/[^ ]+/g,'relay endpoint'));console.error(lastError);});});
  await page.exposeFunction('nativeEvent',msg=>{const s=JSON.parse(msg);if(s.kind==='snapshot')status=s;if(s.kind==='error'){lastError=mask(s.message);console.error('SDK: '+lastError);}});
  await page.addInitScript(()=>{window.GhostWalletConnect={event:s=>window.nativeEvent(s)};});
  const cmd=c=>page.evaluate(c=>window.WalletConnectCommand(c),c);
  emit('open packaged SDK and connect to relay');
  await page.goto(origin+'/index.html');await cmd({op:'init',account,projectId,chain});await poll(()=>status);
  emit('connect independent dapp SDK');
  const core=new Core({projectId,storage,customStoragePrefix:'test-peer',logger:'silent',telemetryEnabled:false});
  const dapp=await SignClient.init({core,logger:'silent',metadata:{name:'GH0ST test dapp',description:'Read-only relay test',url:'https://gh0st.fyi',icons:[]}});
  emit('generate pairing and receive proposal');
  const proposal=await dapp.connect({requiredNamespaces:{eip155:{chains:[chain],methods:['eth_sendTransaction'],events:[]}}});
  await cmd({op:'pair',uri:proposal.uri});await poll(()=>status?.proposals?.length===1);
  emit('accept '+chain+' session');
  await cmd({op:'approve',account,id:status.proposals[0].id});
  const session=await proposal.approval();assert.equal(session.namespaces.eip155.accounts[0],chain+':'+account);
  emit('reload packaged SDK and recover session');
  status=null;await page.reload();await cmd({op:'init',account,projectId,chain});await poll(()=>status?.sessions?.[0]?.topic===session.topic&&status.connected);
  emit('send dapp request and decline without signing');
  const req=dapp.request({topic:session.topic,chainId:chain,request:{method:'eth_sendTransaction',params:[{from:account,to:account,value:'0x0'}]}}).then(()=>{throw Error('Expected a declined request.');},e=>e);
  await poll(()=>status?.requests?.length===1);assert.equal(status.requests[0].account,account);
  await cmd({op:'answer',topic:session.topic,id:status.requests[0].id,error:{code:4001,message:'User declined.'}});
  assert.equal((await req).code,4001);
  emit('disconnect and confirm session removal');
  const ended=new Promise(resolve=>dapp.once('session_delete',resolve));
  await cmd({op:'disconnect',topic:session.topic});await ended;await poll(()=>status?.sessions?.length===0);
  console.log('PASS: public relay, independent peers, chain-scoped connection, persisted session, declined request and disconnection. No transaction signed or broadcast.');
  await browser.close();clearTimeout(timer);process.exit(0);
}catch(e){console.error('Failed during '+step+': '+mask(e.message)+(lastError?' | '+lastError:''));if(browser)await browser.close();clearTimeout(timer);process.exit(1);}
