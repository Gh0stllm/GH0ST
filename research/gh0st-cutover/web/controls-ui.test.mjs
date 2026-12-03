// Exercise unsigned action drafts, keyboard tabs, and fail-closed receipt presentation.
import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=fileURLToPath(new URL('../site/',import.meta.url));
const base='https://cutover.example/cutover/';
const addr=n=>'0x'+n.repeat(40), hash=n=>'0x'+n.toString(16).padStart(64,'0');
const addresses={v1:addr('1'),v2:addr('2'),proxy:addr('3'),controller:addr('4')};
const ids=['funding','deployV1','deployV2','deployProxy','deployController','handoff','rejectUpgrade','upgrade',
  'rejectGrant','grant','mint','revoke','rejectMint','rejectFee','setFee','feeTransfer','pause','rejectPausedTransfer','rejectReopen','reopen','resumeTransfer','refund'];
const txs=ids.map((id,i)=>({id,from:addr('5'),to:id.startsWith('deploy')?null:addr('6'),
  hash:hash(i+100),blockNumber:100+i,blockHash:hash(i+200),status:id.startsWith('reject')?0:1,
  gasUsed:21000,effectiveGasPriceWei:'15000',feeWei:'315000000'}));
const unit=10n**18n;
const snapshots={rejectUpgrade:{version:'1',supplyWei:String(1000n*unit),holderBalanceWei:String(1000n*unit)},
  upgrade:{version:'2',supplyWei:String(1000n*unit),holderBalanceWei:String(1000n*unit),implementation:addresses.v2,authority:addresses.controller},
  rejectGrant:{hasMintRole:false},grant:{hasMintRole:true,supplyWei:String(1000n*unit)},mint:{supplyWei:String(1001n*unit)},
  revoke:{hasMintRole:false},rejectMint:{hasMintRole:false,supplyWei:String(1001n*unit)},rejectFee:{feeBps:'0'},setFee:{feeBps:'50',feeBalanceWei:'0'},
  feeTransfer:{feeBalanceWei:String(unit/2n)},pause:{paused:true},rejectPausedTransfer:{paused:true},rejectReopen:{paused:true},reopen:{paused:false,pauseEpoch:'1'},resumeTransfer:{paused:false}};
const proof={schemaVersion:1,suite:'cutover-controls',scope:'mainnet',chainId:4663,status:'verified',addresses,snapshots,
  transactions:txs,feeWei:String(BigInt(txs.length)*315000000n)};
const pending={schemaVersion:1,suite:'cutover-controls',chainId:4663,status:'pending'};
const actual=process.env.CONTROLS_PROOF_FILE ? JSON.parse(await readFile(process.env.CONTROLS_PROOF_FILE,'utf8')) : null;
const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
const errors=[];
try {
  async function pageWith(data,width) {
    const context=await browser.newContext({viewport:{width,height:880},reducedMotion:'reduce',acceptDownloads:true});
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await context.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.origin==='https://rpc.mainnet.chain.robinhood.com') {
        const {id,method,params}=route.request().postDataJSON();
        const slot=value=>'0x'+value.replace(/^0x/,'').padStart(64,'0');
        const readers={'0xd4b83992':slot(addresses.proxy),'0xbf7e214f':slot(addresses.controller),'0xd69c3d30':slot('5'),'0xb139603c':slot('1'),'0x5c975abb':slot('1'),'0x25efc91d':slot(addr('7'))};
        const result=method==='eth_chainId'?'0x1237':method==='eth_getBlockByNumber'?{number:'0x65',hash:hash(101)}:method==='eth_call'?readers[params[0].data]:method==='eth_getCode'?'0x60016002':undefined;
        assert.notEqual(result,undefined,'Only read-only RPC should be used');
        if(['eth_call','eth_getCode'].includes(method))assert.equal(params[1],'0x65');
        return route.fulfill({headers:{'access-control-allow-origin':'*','content-type':'application/json'},body:JSON.stringify({id,jsonrpc:'2.0',result})});
      }
      assert.equal(u.origin,new URL(base).origin);
      const name=u.pathname.slice('/cutover/'.length)||'index.html';
      if(name==='controls-proof.json')return route.fulfill({json:data});
      const mime={html:'text/html',js:'text/javascript',svg:'image/svg+xml',css:'text/css',woff2:'font/woff2',json:'application/json'};
      await route.fulfill({body:await readFile(path.join(root,name)),contentType:mime[path.extname(name).slice(1)]});
    });
    await page.goto(base+'#controls');
    await page.waitForFunction(()=>document.querySelector('#controls-proof-state').textContent!=='Loading controls evidence');
    await page.evaluate(()=>document.fonts.ready);
    return {page,context};
  }
  for (const width of [1440,390,320]) {
    const {page,context}=await pageWith(pending,width);
    const form=page.locator('#control-form'),info=page.locator('#control-message'),draft=page.locator('#control-draft');
    const tab=name=>page.getByRole('tab',{name,exact:true});
    assert.equal(await page.locator('#controls-proof-state').innerText(),'Awaiting controls receipts');
    assert.equal(await page.locator('#control-receipts a[href*="etherscan.io/tx/"]').count(),0);
    assert.equal(await page.locator('#control-receipts').getByRole('link',{name:'Mainnet gas estimate'}).count(),1);
    const submit=()=>form.getByRole('button',{name:'Prepare review'}).click();
    const fill=(name,value)=>form.locator('[name="'+name+'"]').fill(value);
    const record=async()=>JSON.parse(await page.locator('#control-json').innerText());
    await submit();
    assert.equal(await form.locator('[name=controller]').getAttribute('aria-invalid'),'true');
    await fill('controller',addresses.controller);await fill('proxy',addresses.proxy);
    await fill('implementation',addresses.v2);await fill('codeHash',hash(123));await fill('initData','0x1');await fill('nonce','0');await submit();
    assert.equal(await form.locator('[name=initData]').getAttribute('aria-invalid'),'true');
    await fill('initData','0x1234');await submit();
    const upgrade=await record();
    assert.deepEqual(upgrade.params,{implementation:addresses.v2,codeHash:hash(123),initData:'0x1234'});assert.equal(upgrade.action,'upgrade');
    assert.equal(upgrade.chainId,4663);assert.equal(upgrade.nonce,'0');assert(+upgrade.expiry*1000>Date.now());
    const download=page.waitForEvent('download');await form.getByRole('button',{name:'Download JSON'}).click();
    const file=await download;assert.equal(file.suggestedFilename(),'cutover-upgrade-review.json');
    assert.deepEqual(JSON.parse(await readFile(await file.path(),'utf8')),upgrade);
    await form.getByRole('button',{name:'Read current controller values'}).click();
    await info.getByRole('link',{name:'Robinhood block 101'}).waitFor();
    assert.equal(await form.locator('[name=nonce]').inputValue(),'5');
    assert.equal(await form.locator('[name=codeHash]').inputValue(),hash(123));
    await form.getByRole('button',{name:'Use onchain implementation hash'}).click();
    await info.getByRole('link',{name:'Robinhood block 101'}).waitFor();
    assert.notEqual(await form.locator('[name=codeHash]').inputValue(),hash(123));
    let notifyStart;
    const delayed=new Promise(resolve=>{notifyStart=resolve;});
    await page.route('https://rpc.mainnet.chain.robinhood.com/**',async route=>{
      const {method}=route.request().postDataJSON();
      if(method==='eth_chainId'){
        await new Promise(finish=>notifyStart(finish));await route.abort().catch(()=>{});
      }else await route.fallback();
    });
    await form.getByRole('button',{name:'Read current controller values'}).click();
    const release=await delayed;
    await fill('nonce','7');release();
    assert.equal(await form.locator('[name=nonce]').inputValue(),'7');
    assert.equal(await form.getByRole('button',{name:'Read current controller values'}).isEnabled(),true);
    await tab('Upgrades').focus();await page.keyboard.press('ArrowRight');
    assert.equal(await tab('Mint roles').getAttribute('aria-selected'),'true');assert.equal(await draft.isVisible(),false);
    await fill('account',addr('6'));await submit();assert.equal((await record()).action,'grant');
    await form.locator('[name=operation]').selectOption('revoke');await submit();
    assert.equal((await record()).action,'revoke');assert.deepEqual((await record()).params,{account:addr('6')});
    await tab('Protocol fees').click();
    await fill('bps','101');await fill('recipient',addr('7'));await submit();
    assert.match(await info.innerText(),/0 to 100/);assert.equal(await draft.isVisible(),false);
    await fill('bps','50');await submit();assert.deepEqual((await record()).params,{bps:'50',recipient:addr('7')});
    await form.locator('[name=recipient]').fill(addr('8'));assert.equal(await draft.isVisible(),false);
    if (process.env.SCREENSHOT_DIR) {
      await mkdir(process.env.SCREENSHOT_DIR,{recursive:true});
      await page.locator('#controls').scrollIntoViewIfNeeded();
      await page.locator('#controls').screenshot({path:path.join(process.env.SCREENSHOT_DIR,'control-builder-'+width+'.png')});
    }
    await tab('Emergency').click();await submit();
    assert.deepEqual(await record(),{schemaVersion:1,kind:'cutover-controls-draft',chainId:4663,controller:addresses.controller,proxy:addresses.proxy,action:'pause',params:{}});
    await form.locator('[name=operation]').selectOption('reopen');await fill('pauseEpoch','0');await submit();assert.match(await info.innerText(),/starting at 1/);
    await fill('pauseEpoch','2');await fill('nonce','3');await submit();assert.equal((await record()).params.pauseEpoch,'2');assert.equal((await record()).nonce,'3');
    await fill('expiry','2020-01-01T00:00');await submit();assert.match(await info.innerText(),/future expiry/);
    await tab('Emergency').focus();await page.keyboard.press('Home');assert.equal(await tab('Upgrades').getAttribute('aria-selected'),'true');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await context.close();
  }
  const verified=actual||proof;
  const {page,context}=await pageWith(verified,390);
  assert.equal(await page.locator('#controls-proof-state').innerText(),'Mainnet controls verified');
  await page.locator('#controls-ledger summary').click();
  const links=page.locator('#controls-ledger tbody a');
  assert.equal(await links.count(),verified.transactions.length);
  assert.deepEqual(await links.evaluateAll(nodes=>nodes.map(n=>n.href)),verified.transactions.map(t=>'https://robin.etherscan.io/tx/'+t.hash));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(await page.locator('#control-receipts li').count(),2);
  await page.getByRole('button',{name:'Use these demo addresses'}).click();
  assert.equal(await page.locator('[name=controller]').inputValue(),verified.addresses.controller);
  await page.getByRole('tab',{name:'Emergency',exact:true}).click();
  const reopen=verified.transactions.find(t=>t.id==='reopen');
  assert.equal(await page.locator('#control-receipts').getByRole('link',{name:'Two-key reopen'}).getAttribute('href'),'https://robin.etherscan.io/tx/'+reopen.hash);
  await context.close();
  const corrupted=structuredClone(verified);corrupted.transactions.find(t=>t.id==='rejectMint').status=1;
  const bad=await pageWith(corrupted,320);assert.equal(await bad.page.locator('#controls-proof-state').innerText(),'Controls evidence unavailable');assert.equal(await bad.page.locator('#control-receipts a').count(),0);await bad.context.close();
  assert.deepEqual(errors,[]);
  console.log('Desktop and mobile controls checks passed for all six draft actions, validation, keyboard, export, pending/verified/corrupt receipt states and unchanged viewport width. '+(actual?'Used verified controls evidence.':'Used a synthetic verified receipt fixture.'));
} finally {await browser.close();}
