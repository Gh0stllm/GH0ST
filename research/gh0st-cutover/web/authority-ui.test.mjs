import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('../site/', import.meta.url));
const base = 'https://cutover.example/cutover/';
const demo = '0xbE1952466e8778A84804531D0D3e944F3A69CC71';
const controlsProof = JSON.parse(await fs.readFile(path.join(root,'controls-proof.json'),'utf8'));
const platform = '0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559';
const usdg = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
const unknown = '0x' + '11'.repeat(20);
const failing = '0x' + '22'.repeat(20);
const delayed = '0x' + '33'.repeat(20);
const explorer = 'https://robin.etherscan.io';
const blockHash = '0x' + 'ab'.repeat(32);
const report = address => ({
  address, blockNumber:1234567, blockHash,
  summary:address === demo ? 'The mint role is held by the controller.' : 'Review these token authorities.',
  cards:[
    {title:'Who can mint?',status:'Mint controller',description:'Two keys authorize this action.',addresses:[{label:'Controller',address:demo}]},
    {title:'Who can restore the role?',status:'Requires review',description:'The full role membership is unknown.'},
    {title:'Can an upgrade bypass both keys?',status:'Requires review',description:'Implementation evidence is incomplete.',
      sources:[{label:'Source evidence',url:'https://sourcify.dev/'},{label:'Invalid destination',url:'javascript:alert(1)'}]}
  ],notes:['This is an illustrative browser fixture.']
});
const fakeModule = `export async function assessToken(address,{signal}) {
 window.checkerCalls.push(address);
 if(address==='${failing}')throw Error('This address has no deployed contract on Robinhood Chain.');
 if(address==='${delayed}')await new Promise(res=>{window.releaseRequest=res});
 return (${report.toString()})(address);
}`;
const code = `const demo='${demo}';const blockHash='${blockHash}';\n` + fakeModule;
const browser = await chromium.launch({headless:true,...(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {}),args:['--no-sandbox']});
try {
  for (const width of [1440,390,320]) {
    const context = await browser.newContext({viewport:{width,height:840},reducedMotion:'reduce'});
    const page = await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{window.checkerCalls=[]});
    await context.route('**/*',async route=>{
      const url=route.request().url();
      assert(url.startsWith(base));
      const file=new URL(url).pathname.slice('/cutover/'.length)||'index.html';
      const body=file==='authority.js'?code:await fs.readFile(path.join(root,file));
      const type={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',woff2:'font/woff2',json:'application/json'};
      await route.fulfill({body,contentType:type[path.extname(file).slice(1)]});
    });
    await page.goto(base);
    await page.getByRole('link',{name:'Check your token'}).click();
    assert.equal(await page.evaluate(()=>location.hash),'#checker');
    const input=page.getByLabel('Robinhood Chain contract address');
    const status=page.locator('#checker-message');
    const results=page.locator('#checker-results');
    async function check(value){
      await input.fill(value);await input.press('Enter');
    }
    await check('0x123');
    assert.equal(await input.getAttribute('aria-invalid'),'true');
    assert.deepEqual(await page.evaluate(()=>window.checkerCalls),[]);
    await page.getByRole('button',{name:'CUTCTRL · full controls'}).click();
    await results.waitFor({state:'visible'});
    assert.equal(await input.inputValue(),controlsProof.addresses.proxy);
    assert.equal(await results.locator('.checker-meta a').first().textContent(),controlsProof.addresses.proxy);
    await page.getByRole('button',{name:'CUTDEMO · mint only'}).click();
    await results.waitFor({state:'visible'});
    assert.equal(await input.inputValue(),demo);
    assert.equal(await results.locator('article').count(),3);
    assert.equal(await results.getByRole('link',{name:'Robinhood block 1,234,567'}).getAttribute('href'),explorer+'/block/1234567');
    assert.equal(await results.getByRole('link',{name:'Robinhood block 1,234,567'}).getAttribute('title'),blockHash);
    assert.equal(await results.getByRole('link',{name:'Invalid destination'}).count(),0);
    assert.equal(await results.getByRole('link',{name:'Source evidence'}).count(),1);
    assert.equal(await results.getByText('The full role membership is unknown.').isVisible(),true);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
    await check(delayed);
    await page.waitForFunction(()=>typeof window.releaseRequest==='function');
    await page.getByRole('button',{name:'$GH0ST',exact:true}).click();
    await results.waitFor({state:'visible'});
    await page.evaluate(()=>window.releaseRequest());
    await page.waitForFunction(()=>document.querySelector('#checker-results').getAttribute('aria-busy')==='false');
    assert.equal(await results.locator('.checker-meta a').first().textContent(),platform);
    await page.getByRole('button',{name:'USDG',exact:true}).click();
    await results.waitFor({state:'visible'});
    assert.equal(await results.locator('.checker-meta a').first().textContent(),usdg);
    await check(failing);
    await status.filter({hasText:'no deployed contract'}).waitFor();
    assert.equal(await results.isVisible(),false);
    await check(unknown);
    await results.waitFor({state:'visible'});
    assert.equal(await input.getAttribute('aria-invalid'),null);
    assert.deepEqual(errors,[]);
    await context.close();
  }
  console.log('Checker browser tests passed at 1440, 390 and 320 pixels, including keyboard input, examples, partial evidence, stale responses, RPC errors and safe evidence links.');
} finally { await browser.close(); }
