'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ganache = require('ganache');
const vm = require('node:vm');
const ethers = require('ethers');
const { Wallet, Transaction, formatEther, getCreateAddress, keccak256 } = ethers;
const { setTimeout: delay } = require('node:timers/promises');
const main = Wallet.createRandom(), sponsor = Wallet.createRandom();
const workers = Array.from({ length: 4 }, () => Wallet.createRandom());
// Replace the import of public deployment configuration only inside this test process.
const config = require('../mainnet.json');
config.fundingWallet = main.address;
config.sponsor = sponsor.address;
config.contract = getCreateAddress({ from: sponsor.address, nonce: 0 });
config.wallets = workers.map(w => w.address);
const C = require('../scripts/mainnet-core.cjs');
const R = require('../scripts/mainnet-run.cjs');
const { serve, encryptedWallet } = require('../scripts/mainnet-review.cjs');


async function run() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'recall-offline-'));
  // Give this process a private, isolated journal. No production funding or sponsor key is consulted.
  C.chainDir=temp;C.reviewPath=path.join(temp,'review.json');C.manifestPath=path.join(temp,'manifest.json');
  const keys={sponsor,workers};
  const local=ganache.provider({logging:{quiet:true},chain:{chainId:C.chainId,hardfork:'shanghai'},
    wallet:{accounts:[{secretKey:main.privateKey,balance:C.Q(10n**18n)}]},miner:{defaultGasPrice:20000000}});
  const baseRpc=(method,params=[])=>local.request({method,params});
  let server;
  try {
    for(let i=0;i<50;i++)await baseRpc('evm_mine');
    const f=await C.fixture(keys);
    const gasLimits=[1400000n,250000n,45000n],price=25000000n,fundingGas=30000n,payout=18000000000000n;
    const sponsorFee=gasLimits.reduce((a,b)=>a+b,0n)*price, value=payout+sponsorFee,total=value+fundingGas*price;
    const review={version:1,chainId:C.chainId,owner:C.owner,sponsor:sponsor.address,contract:f.contract,workers:C.config.wallets,sourceHash:C.sourceHash,
      block:50,quotedAt:'offline',mainBalanceWei:String(10n**18n),payoutWei:String(payout),maxFeePerGasWei:String(price),sponsorFeeCapWei:String(sponsorFee),
      fundingWei:String(value),mainFeeCapWei:String(fundingGas*price),totalMaxWei:String(total),totalMaxEth:formatEther(total),estimatedTotalFeesWei:'25000000000000',
      fundingUnsigned:C.unsigned(0,sponsor.address,value,'0x',fundingGas,price),stages:f.stages.map((s,i)=>({name:s.name,nonce:s.nonce,status:s.status,dataHash:keccak256(s.data),gasLimit:String(gasLimits[i])}))};
    C.saveOnce(C.reviewPath,review);
    assert.equal(C.checkPlan(review,keys,f).value,value);
    assert.throws(()=>C.checkPlan({...review,owner:sponsor.address},keys,f));
    assert.throws(()=>C.checkPlan({...review,fundingWei:'1'},keys,f));
    assert.throws(()=>C.checkPlan({...review,stages:[...review.stages].reverse()},keys,f));
    const fundingRaw=await main.signTransaction(Transaction.from(review.fundingUnsigned));
    const wrongRaw=await sponsor.signTransaction(Transaction.from(review.fundingUnsigned));
    assert.throws(()=>C.signed(wrongRaw,review.fundingUnsigned,C.owner),/Signature/);
    assert.equal(C.signed(fundingRaw,review.fundingUnsigned,main.address).hash,keccak256(fundingRaw));
    await assert.rejects(R.acceptSignature(baseRpc,review,wrongRaw),/Signature/);
    assert.deepEqual(R.localStatus(),{});
    const keystorePath=path.join(temp,'disposable-owner.json');
    const testPassword='temporary offline test passphrase';
    fs.writeFileSync(keystorePath,await main.encrypt(testPassword),{mode:0o600});
    assert.equal('0x'+encryptedWallet(keystorePath).address.toLowerCase(), C.owner.toLowerCase());

    const fundingHash=keccak256(fundingRaw);
    let sends=0, published=0, loseFirstResponse=false;
    async function rpc(method,params=[]) {
      if(method==='eth_sendRawTransaction')sends++;
      if(method==='eth_getBlockByNumber' && params[0]!=='latest' && params[0]!=='pending' &&
        Number(params[0])===Number(await baseRpc('eth_blockNumber'))+1) await baseRpc('evm_mine');
      let result;
      try {result=await baseRpc(method,params);}catch(e){e.rpcData=e.data;throw e;}
      if(method==='eth_sendRawTransaction' && loseFirstResponse){loseFirstResponse=false;throw Error('Simulated lost response after node accepted bytes.');}
      return result;
    }
    const reviewServer=await serve(rpc,keys,f,review,{keystorePath,publish:async()=>{published++;}});server=reviewServer.server;
    const url=reviewServer.url;
    const html=await(await fetch(url)).text();
    assert.ok(html.includes('Sign and send funding') && html.includes(sponsor.address) && html.includes(review.totalMaxEth));
    assert.ok(!html.includes('ciphertext') && html.includes('unused gas funding stays'));
    const bundle=await fetch(url+'ethers.js');assert.equal(bundle.status,200);assert.ok((await bundle.text()).length>200000);
    const client=await(await fetch(url+'app.js')).text();assert.doesNotThrow(()=>new Function(client));
    assert.equal((await fetch(url+'keystore')).status,403);
    assert.equal((await fetch(url+'submit',{method:'POST',headers:{'content-type':'application/json',origin:'https://unrelated.example'},body:JSON.stringify({raw:fundingRaw})})).status,403);
    const rejected=await fetch(url+'submit',{method:'POST',headers:{'content-type':'application/json',origin:new URL(url).origin},body:JSON.stringify({raw:wrongRaw})});
    assert.equal(rejected.status,400);assert.equal((await(await fetch(url+'status')).json()).state,'ready');
    assert.equal((await fetch(new URL('/wrong/',url))).status,404);
    // Drive the served signing JavaScript with isolated browser controls. Decryption, signing,
    // the submitted bytes, HTTP checks and all four disposable local transactions are real.
    const elements=Object.fromEntries(['msg','secret','external','local'].map(id=>[id,{}]));
    const browserFetch=async(route,opts={})=>{
      assert.ok(!String(opts.body).includes(testPassword));
      const headers={...opts.headers,'sec-fetch-site':'same-origin','sec-fetch-dest':'empty'};
      if(opts.method==='POST')headers.origin=new URL(url).origin;
      return fetch(url+route,{...opts,headers});
    };
    vm.runInNewContext(client,{ethers,document:{getElementById:id=>elements[id]},window:{},fetch:browserFetch,setTimeout:()=>{}});
    elements.secret.value=testPassword;
    loseFirstResponse=true;
    await elements.local.onclick();
    assert.equal(elements.secret.value,'');
    const deadline=Date.now()+30000;
    let state;
    do {
      state=await(await fetch(url+'status')).json();
      if(state.state==='complete')break;
      assert.ok(['running','publishing'].includes(state.state), JSON.stringify({state, browser:elements.msg.textContent}));
      await delay(80);
    }while(Date.now()<deadline);
    assert.equal(state.state,'complete',elements.msg.textContent);
    assert.equal(published,1);
    assert.equal(R.localStatus().confirmedFunding,fundingHash);
    const manifest=state.manifest;
    assert.ok(manifest.transactions.deployment && manifest.transactions.appeal && manifest.transactions.duplicate);
    assert.equal(sends,4);
    const verified=await Promise.all(Object.values(manifest.transactions).map(h=>rpc('eth_getTransactionReceipt',[h])));
    assert.deepEqual(verified.map(r=>Number(r.status)),[1,1,0]);
    assert.deepEqual(verified.map(r=>r.logs.length),[4,5,0]);
    assert.equal(Number(await rpc('eth_getTransactionCount',[sponsor.address,'latest'])),3);
    const repeated=await R.execute(rpc,keys,f,review,fundingHash);
    assert.deepEqual(repeated,manifest);assert.equal(sends,4);
    const observed=await rpc('eth_getTransactionByHash',[fundingHash]);
    assert.throws(()=>R.checkObservedFunding({...observed,value:'0x1'},review,fundingHash));
    assert.throws(()=>R.checkObservedFunding({...observed,to:main.address},review,fundingHash));
    assert.throws(()=>R.checkObservedFunding({...observed,from:sponsor.address},review,fundingHash));
    assert.throws(()=>R.checkObservedFunding({...observed,nonce:'0x1'},review,fundingHash));
    await assert.rejects(R.execute(rpc,keys,f,review,'0x'+'12'.repeat(32)),/conflicts/);
    console.log('Passed local browser decryption and one-sign funding, mainnet account and fee guards, three-stage execution, publication callback, lost-response recovery, and replay idempotence.');
  }finally{if(server)await new Promise(resolve=>server.close(resolve));await local.disconnect();fs.rmSync(temp,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
