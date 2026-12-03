import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {ContractFactory,Interface,ZeroAddress,keccak256} from 'ethers';
import {localEvm,deploy} from '../test/local.mjs';
import {projectToken} from './templates/project-token.mjs';
import {createPlan,inspectToken,reviewStep,signStep,verifyReceipt,recoverStep,resumeHandoff,VERIFIER} from './plan.mjs';
import {assessToken} from '../site/authority.js';

const mint=JSON.parse(readFileSync(new URL('../artifacts/compiled.json',import.meta.url)));
const controls=JSON.parse(readFileSync(new URL('../controls/artifacts/compiled.json',import.meta.url)));
const guard=readFileSync(new URL('../test/guard-verifier-runtime.hex',import.meta.url),'utf8').trim();
const pqKey='0x'+'e5'.repeat(32);
const expected=['upgrade','mint','fee','emergency'];

test('project setup on an isolated Robinhood EVM',async t=>{
  const env=await localEvm(4663);
  t.after(env.close);
  const rpc=(method,params)=>env.rpc.request({method,params});
  const accounts=await rpc('eth_accounts',[]);
  const [account,owner,responder]=accounts;
  const send=(to,data)=>rpc('eth_sendTransaction',[{from:account,to,data,gas:'0x140000'}]);
  await rpc('evm_setAccountCode',[VERIFIER,guard]);
  const orchard=projectToken();
  async function newOrchard(){
    const f=new ContractFactory(orchard.abi,orchard.evm.bytecode.object,env.sponsor);
    const c=await f.deploy(account);await c.waitForDeployment();return c;
  }
  async function newToken(profile){
    if(profile==='mint')return (await deploy(mint,'CutoverDemoToken',env.sponsor)).contract.getAddress();
    if(profile==='owner-mint')return (await newOrchard()).getAddress();
    const implementation=await deploy(controls,'ControlsTokenV1',env.sponsor);
    return (await deploy(controls,'ControlsProxy',env.sponsor,[await implementation.contract.getAddress(),responder,account])).contract.getAddress();
  }
  for(const profile of ['owner-mint','mint','controls']){
    await t.test(profile+' deploy, recover, handoff and read back both receipts',async()=>{
      const token=await newToken(profile),fit=await inspectToken(rpc,token);
      assert.equal(fit.profile,profile);assert.equal(fit.ready,true);
      assert.deepEqual(fit.controls.map(c=>c.id),expected);
      assert.equal(fit.controls.filter(c=>c.status==='Fits').length,profile==='controls'?4:1);
      const {authority}=fit;
      const p=await createPlan(rpc,{token,account,owner,pqPublicKey:pqKey});
      const badWallet=(m,params)=>m==='eth_accounts'?[responder]:rpc(m,params);
      const edited={...p,steps:[...p.steps.slice(0,1),{...p.steps[1],data:'0x'}]};
      await assert.rejects(reviewStep(rpc,edited,0),/changed/);
      await assert.rejects(reviewStep(rpc,p,1),/nonce|deployed controller/i);
      assert.equal((await recoverStep(rpc,p,0)).status,'unknown');
      const quote=await reviewStep(rpc,p,0);
      assert(BigInt(quote.estimatedFeeWei)>0n);assert(BigInt(quote.maxFeeWei)>BigInt(quote.estimatedFeeWei));
      await assert.rejects(signStep(badWallet,rpc,p,0,quote),/active wallet/);
      await assert.rejects(signStep(rpc,rpc,p,0,{...quote,gasPriceCap:'5'}),/maximum fee/);
      const hash=await signStep(rpc,rpc,p,0,quote);
      const rc=await verifyReceipt(rpc,p,0,hash);
      assert.equal(rc.status,'confirmed');
      assert.equal((await recoverStep(rpc,p,0)).hash,hash);
      assert.equal((await inspectToken(rpc,token)).authority,authority);
      const next=await reviewStep(rpc,p,1);
      await assert.rejects(verifyReceipt(rpc,p,1,hash),/differs/);
      const handed=await signStep(rpc,rpc,p,1,next);
      assert.equal((await verifyReceipt(rpc,p,1,handed)).status,'confirmed');
      assert.equal((await recoverStep(rpc,p,1)).hash,handed);
      assert.equal((await verifyReceipt(rpc,p,0,hash)).status,'confirmed');
      const final=await inspectToken(rpc,token);
      assert.equal(final.authority,p.controller);assert.equal(final.ready,false);
      assert.equal(final.controls.filter(x=>x.status==='Already protected').length,profile==='controls'?4:1);
      const publicChecker=await assessToken(token,{rpc});
      assert.equal(publicChecker.cards[0].status,profile==='controls'?'Mint-role holders':'Two keys required');
      if(profile!=='controls'){
        assert(publicChecker.cards[0].addresses.some(x=>x.address.toLowerCase()===owner.toLowerCase()));
        // Replacing just the verified verifier bytes prevents the positive classification.
        const wrongVerifier=(m,args)=>m==='eth_getCode'&&args[0].toLowerCase()===VERIFIER.toLowerCase()?'0x00':rpc(m,args);
        assert.notEqual((await assessToken(token,{rpc:wrongVerifier})).cards[0].status,'Two keys required');
      }
      await assert.rejects(reviewStep(rpc,p,1),/authority|eligibility/);
    });
  }
  await t.test('unsupported contracts and renounced owner are read-only',async()=>{
    const token=await newOrchard();
    await (await token.renounceOwnership()).wait();
    const r=await inspectToken(rpc,await token.getAddress());
    assert.equal(r.authority,ZeroAddress);assert.equal(r.ready,false);
    assert.match(r.reason,/renounced/);
    const address=await env.provider.getSigner(4).then(s=>s.getAddress());
    await rpc('evm_setAccountCode',[address,'0x60006000fd']);
    const other=await inspectToken(rpc,address);
    assert.equal(other.ready,false);assert.equal(other.controls.length,4);
    await assert.rejects(createPlan(rpc,{token:address,account,owner,pqPublicKey:pqKey}),/review/);
  });
  await t.test('retain the original deployment following reverted or replaced handoff transactions',async()=>{
    const token=await newToken('mint'),p=await createPlan(rpc,{token,account,owner,pqPublicKey:pqKey});
    const hash=await signStep(rpc,rpc,p,0,await reviewStep(rpc,p,0));
    await assert.rejects(resumeHandoff(rpc,p,hash),/still available/);
    const tooLittleGas=await rpc('eth_sendTransaction',[{...base(p.steps[1]),gas:'0x59d8'}]);
    function base(step){return {from:p.account,to:step.to,data:step.data,value:step.value};}
    await assert.rejects(verifyReceipt(rpc,p,1,tooLittleGas),e=>e.code==='CUTOVER_MINED_REVERT' && e.hash===tooLittleGas);
    const retry=await resumeHandoff(rpc,p,hash);
    assert.equal(retry.controller,p.controller);assert.equal(retry.steps[1].nonce,p.steps[1].nonce+1);
    await rpc('eth_sendTransaction',[{from:account,to:responder,value:'0x0'}]);
    const again=await resumeHandoff(rpc,retry,hash);
    assert.equal(again.controller,p.controller);assert.equal(again.steps[1].nonce,p.steps[1].nonce+2);
    const finalHash=await signStep(rpc,rpc,again,1,await reviewStep(rpc,again,1));
    assert.equal((await verifyReceipt(rpc,again,1,finalHash)).status,'confirmed');
  });
  await t.test('reauthorization, verifier identity, changed state and wrong network block writes',async()=>{
    const token=await newToken('mint'),p=await createPlan(rpc,{token,account,owner,pqPublicKey:pqKey});
    await assert.rejects(createPlan(rpc,{token,account:responder,owner,pqPublicKey:pqKey}),/current authority/);
    await assert.rejects(createPlan(rpc,{token,account,owner:VERIFIER,pqPublicKey:pqKey}),/individual wallet/);
    await assert.rejects(inspectToken((m,args)=>m==='eth_chainId'?'0x1':rpc(m,args),token),/Robinhood mainnet/);
    const changed=(m,args)=>m==='eth_getCode'&&args[0].toLowerCase()===VERIFIER.toLowerCase()?'0x00':rpc(m,args);
    await assert.rejects(reviewStep(changed,p,0),/verifier/);
    const changedBlock=(m,args)=>m==='eth_getBlockByNumber'&&args[0]!=='latest'?rpc(m,args).then(b=>({...b,hash:'0x'+'ab'.repeat(32)})):rpc(m,args);
    await assert.rejects(reviewStep(changedBlock,p,0),/reviewed block/);
    const different=await send(token,new Interface(['function transferMinter(address)']).encodeFunctionData('transferMinter',[responder]));
    assert.equal((await recoverStep(rpc,p,0)).status,'unknown');
    await assert.rejects(verifyReceipt(rpc,p,0,different),/differs/);
    await assert.rejects(reviewStep(rpc,p,0),/authority/);
    assert.equal(keccak256(guard),'0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700');
  });
});
