import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import ganache from 'ganache';
import {BrowserProvider,ContractFactory,Wallet,parseEther,toQuantity} from 'ethers';
import {projectToken} from './project-token.mjs';
import {inspectToken,createPlan,reviewStep,signStep,verifyReceipt,VERIFIER} from '../plan.mjs';
import {keyWork} from '../keys-worker.mjs';
import {enrollmentData,setupRequest,verifySetupKeys} from '../keys.mjs';
import {reviewMint} from '../mint-operator.mjs';

test('a project keeps its token and holder balance, restores its own backup, hands off, and signs its first mint',async()=>{
  const chain=ganache.provider({chain:{chainId:4663,hardfork:'shanghai'},logging:{quiet:true}});
  const rpc=(method,params=[])=>chain.request({method,params});
  try {
    const provider=new BrowserProvider(chain), admin=await provider.getSigner(),account=await admin.getAddress();
    const verifier=readFileSync(new URL('../../test/guard-verifier-runtime.hex',import.meta.url),'utf8').trim();
    await rpc('evm_setAccountCode',[VERIFIER,verifier]);
    const asset=projectToken();
    const token=await new ContractFactory(asset.abi,'0x'+asset.evm.bytecode.object,admin).deploy(account);
    await token.waitForDeployment();
    const target=await token.getAddress(), holderBalance=await token.balanceOf(account);
    const report=await inspectToken(rpc,target);
    assert.equal(report.profile,'owner-mint');assert.equal(report.ready,true);
    const approver=Wallet.createRandom(), pass=Wallet.createRandom().privateKey;
    const backup=await keyWork('generate',{pass}), request=setupRequest(target,approver.address);
    const response=await keyWork('prove',{request,backup,pass});
    const message=enrollmentData(request,response.pqPublicKey);
    const walletSignature=await approver.signTypedData(message.domain,{RegisterProjectKeys:message.types.RegisterProjectKeys},message.message);
    assert.equal(verifySetupKeys({...response,walletSignature},target),true);
    const plan=await createPlan(rpc,{token:target,account,owner:approver.address,pqPublicKey:response.pqPublicKey});
    for(const step of [0,1]) {
      assert.equal(await token.owner(),account);
      const review=await reviewStep(rpc,plan,step);
      const hash=await signStep(rpc,rpc,plan,step,review);
      assert.equal((await verifyReceipt(rpc,plan,step,hash)).status,'confirmed');
    }
    assert.equal(await token.owner(),plan.controller);
    assert.equal(await token.balanceOf(account),holderBalance);
    await assert.rejects(token.mint.staticCall(account,1n));
    const recipient=(await provider.getSigner(1)).address,amount=parseEther('1');
    const draft={schemaVersion:1,kind:'cutover-mint-draft',chainId:4663,controller:plan.controller,
      token:target,recipient,amount:amount.toString(),nonce:'0',expiry:String(Math.floor(Date.now()/1000)+900)};
    const reviewed=await reviewMint(rpc,draft);
    const pq=await keyWork('operation',{draft,backup,pass,expectedKey:response.pqPublicKey,reviewedDigest:reviewed.digest});
    const typed=reviewed.typedData;
    const wallet={digest:reviewed.digest,signature:await approver.signTypedData(typed.domain,{Mint:typed.types.Mint},typed.message)};
    const approved=await reviewMint(rpc,draft,{wallet,pq});
    const hash=await rpc('eth_sendTransaction',[{...approved.transaction,from:account,gas:toQuantity(BigInt(approved.estimatedGas)*12n/10n)}]);
    assert.equal((await rpc('eth_getTransactionReceipt',[hash])).status,'0x1');
    assert.equal(await token.balanceOf(recipient),amount);
    assert.equal(await token.balanceOf(account),holderBalance);
    await assert.rejects(reviewMint(rpc,draft,{wallet,pq}));
  } finally {await chain.disconnect();}
});
