import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import ganache from 'ganache';
import {AbiCoder, getAddress, id, parseEther, toQuantity, ZeroHash} from 'ethers';
import {compileWallet} from '../../core/compile.mjs';

test('packaged Chrome home keeps the total when switching accounts and leaves the choice on cancellation', async()=>{
  const chain=ganache.provider({chain:{chainId:4663,hardfork:'shanghai'},wallet:{deterministic:true},logging:{quiet:true}});
  const rpc=(method,params=[])=>chain.request({method,params});
  const dir=process.env.CHROME_EXTENSION_DIR||fileURLToPath(new URL('../unpacked/',import.meta.url));
  const profile=await mkdtemp(join(tmpdir(),'gh0st-home-chrome-'));
  let ctx;
  try{
    const [payer]=await rpc('eth_accounts');
    const verifier='0x891b273174f1f29653841ff209111227cc3b7d72';
    const verifierCode=(await readFile(new URL('../../test/guard-verifier-runtime.hex',import.meta.url),'utf8')).trim();
    await rpc('evm_setAccountCode',[verifier,verifierCode]);
    const params=AbiCoder.defaultAbiCoder().encode(
      ['address','bytes32','bytes32','uint256','tuple(address,uint256,uint256)[]'],
      [verifier,id('home balance fixture'),ZeroHash,0,[]]);
    async function deploy(name){
      const code=compileWallet(name).evm.bytecode.object;
      const hash=await rpc('eth_sendTransaction',[{from:payer,data:'0x'+code+params.slice(2),gas:'0x1000000'}]);
      const receipt=await rpc('eth_getTransactionReceipt',[hash]);
      assert.equal(receipt.status,'0x1');
      return getAddress(receipt.contractAddress);
    }
    const original=await deploy('GhostWalletV2'), trading=await deploy('GhostWalletV5');
    await rpc('evm_setAccountBalance',[original,toQuantity(parseEther('0.005'))]);
    await rpc('evm_setAccountBalance',[payer,toQuantity(parseEther('0.001857386235624'))]);
    ctx=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.CHROME_BIN||chromium.executablePath(),
      ignoreDefaultArgs:['--disable-extensions'],args:['--disable-extensions-except='+dir,'--load-extension='+dir]});
    const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
    const allowed=new Set(['eth_chainId','eth_getBlockByNumber','eth_getBalance','eth_getCode','eth_call','eth_getTransactionCount','eth_gasPrice']);
    const calls=[],errors=[];
    await ctx.addInitScript(()=>{if(chrome.permissions){chrome.permissions.request=async()=>true;chrome.permissions.contains=async()=>true;}});
    await ctx.route('https://rpc.mainnet.chain.robinhood.com/**',async route=>{
      const q=route.request().postDataJSON();
      calls.push(q.method);assert.ok(allowed.has(q.method),q.method);
      const result=await rpc(q.method,q.params);
      await route.fulfill({json:{id:q.id,jsonrpc:'2.0',result},headers:{'access-control-allow-origin':'*'}});
    });
    const home=await ctx.newPage();
    home.on('pageerror',e=>errors.push(e.message));
    await home.setViewportSize({width:320,height:600});
    const url=new URL('popup.html',worker.url()).href;
    await home.goto(url);
    assert.equal(calls.length,0);
    await home.locator('#connect-home').click();
    await home.locator('#home-account').fill(trading);
    await home.locator('#home-fee').fill(payer);
    await home.locator('#home-save').click();
    const total=home.locator('#home-total');
    await home.waitForFunction(()=>document.querySelector('#home-total')?.textContent.includes('0.006857386235624'));
    const rows=home.locator('#home-rows');
    assert.match(await rows.innerText(),/0\.005/);
    assert.match(await rows.innerText(),/0\.001857386235624/);
    const before=await total.innerText();
    const alternate=rows.getByRole('button',{name:/switch/i}).first();
    await alternate.click();
    assert.match((await home.locator('#switch-current').innerText()).toLowerCase(),new RegExp(trading.toLowerCase()));
    assert.match((await home.locator('#switch-next').innerText()).toLowerCase(),new RegExp(original.toLowerCase()));
    await home.locator('#switch-cancel').click();
    assert.equal(await home.evaluate(()=>localStorage.getItem('publicSwapWallet')?.toLowerCase()),trading.toLowerCase());
    await alternate.click();
    await home.locator('#switch-confirm').click();
    await home.waitForFunction(a=>localStorage.getItem('publicSwapWallet')?.toLowerCase()===a,original.toLowerCase());
    await home.reload();
    await home.waitForFunction(()=>document.querySelector('#home-total')?.textContent.includes('0.006857386235624'));
    assert.equal(await total.innerText(),before);
    assert.ok(await home.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'320px layout');
    assert.deepEqual(errors,[]);
    if(process.env.CHROME_HOME_SHOT)await home.screenshot({path:process.env.CHROME_HOME_SHOT,fullPage:true});
  }finally{await ctx?.close();await chain.disconnect();await rm(profile,{force:true,recursive:true});}
});
