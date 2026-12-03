// In-process, disposable fixtures only. The verifier is the Robinhood Guard runtime.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { Contract, Wallet, TypedDataEncoder, hexlify, id, getBytes, keccak256, parseEther, ZeroAddress } from 'ethers';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import { localEvm, deploy, artifact, now, revertData } from '../test/local.mjs';
import { compile } from './compile.mjs';
import { domain, types, MINTER_ROLE, MAX_FEE_BPS } from './typed.mjs';

const build=compile(), env=await localEvm(4663), checks=[], transactions=[];
const unit=parseEther, limit={gasLimit:5000000};
const verifier='0x891B273174f1F29653841Ff209111227cc3b7d72';
const verifierHash='0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
function mark(label){checks.push(label);}
function record(label,receipt) {
  transactions.push({label,status:receipt.status,gasUsed:receipt.gasUsed.toString()});
}
async function successful(label,transaction){const r=await (await transaction).wait();assert.equal(r.status,1);record(label,r);return r;}
async function reject(call,iface,error,label) {
  await assert.rejects(call,e=>revertData(e)?.slice(0,10)===iface.getError(error).selector);
  mark(label);
}
async function minedFailure(label,sender,to,data,gasLimit=250000){
  const tx=await sender.sendTransaction({to,data,gasLimit});let receipt;
  try{await tx.wait();}catch(e){receipt=e.receipt;}
  assert.equal(receipt?.status,0);assert.equal(receipt.logs.length,0);assert(receipt.gasUsed<BigInt(gasLimit));record(label,receipt);
}
try {
  const legacy=env.sponsor, legacyAddress=await legacy.getAddress();
  const responder=await env.provider.getSigner(1),relayer=await env.provider.getSigner(2), feeWallet=await env.provider.getSigner(3), user=await env.provider.getSigner(4);
  const responderAddress=await responder.getAddress(),receiver=await user.getAddress(),recipient=await feeWallet.getAddress();
  const signing=new Wallet(env.rpc.getInitialAccounts()[legacyAddress.toLowerCase()].secretKey);
  const seed=createHash('sha512').update('GH0ST Cutover Controls public local fixture; never fund').digest().subarray(0,48);
  const kp=slh.keygen(seed);
  const verifierCode=readFileSync(new URL('../test/guard-verifier-runtime.hex',import.meta.url),'utf8').trim();
  assert.equal(keccak256(verifierCode),verifierHash);
  await env.rpc.request({method:'evm_setAccountCode',params:[verifier,verifierCode]});
  async function create(name,args=[]){const v=await deploy(build,name,legacy,args);record('deploy '+name,v.receipt);return v.contract;}
  const v1=await create('ControlsTokenV1'), v2=await create('ControlsTokenV2');
  const v1Address=await v1.getAddress(), v2Address=await v2.getAddress();
  const proxy=await create('ControlsProxy',[v1Address,responderAddress,legacyAddress]);
  const target=await proxy.getAddress(), token=new Contract(target,artifact(build,'ControlsTokenV2').abi,legacy);
  const gate=await create('ControlsController',[target,legacyAddress,hexlify(kp.publicKey),verifier]), controller=await gate.getAddress();
  const d=domain(env.chainId,controller),expiry=(await now(env.rpc))+3600n;
  const v2Hash=keccak256(await env.provider.getCode(v2Address));
  assert.equal(await gate.domainSeparator(),TypedDataEncoder.hashDomain(d));
  assert.equal(await gate.verifierCodeHash(),verifierHash);assert.equal(await gate.MINTER_ROLE(),MINTER_ROLE);
  assert.equal(await gate.MAX_FEE_BPS(),BigInt(MAX_FEE_BPS));assert.equal(await proxy.MAX_FEE_BPS(),BigInt(MAX_FEE_BPS));
  assert.equal(await proxy.authority(),legacyAddress);assert.equal(await proxy.implementation(),v1Address);
  assert.equal(await token.version(),1n);assert.equal(await token.balanceOf(legacyAddress),unit('1000'));
  assert.equal(await token.totalSupply(),unit('1000'));assert.equal(await token.hasMintRole(legacyAddress),false);
  mark('Initial proxy holds 1000 CUTCTRL at the original address with no mint-role holders granted at construction.');
  const marker=id('Cutover V2. Local rehearsal.');
  const init=v2.interface.encodeFunctionData('initializeV2',[marker]);
  const upgradeFields={target,implementation:v2Address,codeHash:v2Hash,initHash:keccak256(init),nonce:0n,expiry};
  async function sign(kind,fields,signingDomain=d) {
    const typed={[kind]:types[kind]},digest=TypedDataEncoder.hash(signingDomain,typed,fields);
    return {digest,ecdsa:await signing.signTypedData(signingDomain,typed,fields),pq:hexlify(slh.sign(getBytes(digest),kp.secretKey,{extraEntropy:false}))};
  }
  function authorization(receipt,digest,kind,nonce) {
    const logs=receipt.logs.filter(log=>log.address.toLowerCase()===controller.toLowerCase()&&log.topics[0]===gate.interface.getEvent('Authorized').topicHash);
    assert.equal(logs.length,1);const e=gate.interface.parseLog(logs[0]);assert.deepEqual([...e.args],[digest,BigInt(kind),BigInt(nonce)]);
  }
  const approved=await sign('Upgrade',upgradeFields);
  const upgrades=gate.connect(relayer).executeUpgrade;
  const U=[v2Address,v2Hash,init,0n,expiry];
  const directUpgrade=proxy.interface.encodeFunctionData('upgradeToAndCall',[v2Address,init]);
  await token.approve(receiver,unit('11')).then(t=>t.wait());
  // Snapshot before handoff includes an existing holder, allowance and supply.
  await successful('handoff',proxy.handoff(controller));
  assert.equal(await proxy.handedOff(),true);assert.equal(await proxy.authority(),controller);mark('Sole authority moved to the immutable four-policy controller.');
  await reject(proxy.upgradeToAndCall.staticCall(v2Address,init),proxy.interface,'NotAuthority','Former authority cannot upgrade.');
  await minedFailure('former admin upgrade rejected',legacy,target,directUpgrade);
  assert.equal(await token.version(),1n);
  await reject(proxy.handoff.staticCall(legacyAddress),proxy.interface,'NotAuthority','Former authority cannot hand the controller back.');
  await reject(upgrades.staticCall(...U,'0x',approved.pq),gate.interface,'InvalidECDSASignature','Upgrade requires the ECDSA signature.');
  await reject(upgrades.staticCall(...U,approved.ecdsa,'0x'),gate.interface,'InvalidPQSignature','Upgrade requires the SLH-DSA signature.');
  await reject(upgrades.staticCall(v2Address,v2Hash,'0x',0,expiry,approved.ecdsa,approved.pq),gate.interface,'InvalidECDSASignature','Substituting initializer calldata invalidates the approval.');
  await reject(upgrades.staticCall(v2Address,id('different code'),init,0,expiry,approved.ecdsa,approved.pq),gate.interface,'CodeHashMismatch','Code hash must match the implementation actually deployed.');
  await reject(upgrades.staticCall(legacyAddress,v2Hash,init,0,expiry,approved.ecdsa,approved.pq),gate.interface,'CodeHashMismatch','An address without code cannot become the implementation.');
  await reject(upgrades.staticCall(v1Address,keccak256(await env.provider.getCode(v1Address)),init,0,expiry,approved.ecdsa,approved.pq),gate.interface,'InvalidECDSASignature','Substituting the implementation address and matching hash invalidates the approval.');
  await reject(upgrades.staticCall(v2Address,v2Hash,init,0,0,approved.ecdsa,approved.pq),gate.interface,'Expired','Expired approvals are refused.');
  for(const [label,fields,signDomain] of [
    ['address', {...upgradeFields,target:responderAddress},d],
    ['chain', upgradeFields,domain(1,controller)],
    ['controller', upgradeFields,domain(env.chainId,responderAddress)]
  ]) {
    const wrong=await sign('Upgrade',fields,signDomain);
    await reject(upgrades.staticCall(...U,wrong.ecdsa,wrong.pq),gate.interface,'InvalidECDSASignature','The signatures bind the '+label+'.');
  }
  // A downstream initializer failure must rollback both the implementation slot and the consumed nonce.
  const badInit=v2.interface.encodeFunctionData('initializeV2',['0x'+'00'.repeat(32)]);
  const bad=await sign('Upgrade',{...upgradeFields,initHash:keccak256(badInit)});
  await reject(upgrades.staticCall(v2Address,v2Hash,badInit,0,expiry,bad.ecdsa,bad.pq),v2.interface,'InvalidInitialization','Rejected V2 initialization propagates.');
  await minedFailure('failed initialization rolls back',relayer,controller,gate.interface.encodeFunctionData('executeUpgrade',[v2Address,v2Hash,badInit,0,expiry,bad.ecdsa,bad.pq]),limit.gasLimit);
  assert.equal(await proxy.implementation(),v1Address);assert.equal(await gate.nextNonce(),0n);mark('Failed initialization leaves the previous implementation and authority nonce unchanged.');
  authorization(await successful('dual approved upgrade',upgrades(...U,approved.ecdsa,approved.pq,limit)),approved.digest,0,0);
  assert.equal(await token.version(),2n);assert.equal(await token.v2Marker(),marker);assert.equal(await proxy.implementation(),v2Address);
  assert.equal(await token.totalSupply(),unit('1000'));assert.equal(await token.balanceOf(legacyAddress),unit('1000'));
  assert.equal(await token.allowance(legacyAddress,receiver),unit('11'));
  mark('The same proxy and holder retain supply, balance and allowance after V2 runs its exact initializer.');
  await reject(upgrades.staticCall(...U,approved.ecdsa,approved.pq),gate.interface,'IncorrectNonce','The original upgrade cannot be replayed.');
  await reject(token.initializeV2.staticCall(marker),token.interface,'NotAuthority','Former admin cannot call the initializer.');
  const roles=gate.connect(relayer).executeMintRole;
  const roleFields={target,role:MINTER_ROLE,account:legacyAddress,enabled:true,nonce:1n,expiry};
  const role=await sign('MintRole',roleFields);
  await reject(proxy.setMintRole.staticCall(legacyAddress,true),proxy.interface,'NotAuthority','Direct role regrant by former admin is refused.');
  await minedFailure('former admin grant rejected',legacy,target,proxy.interface.encodeFunctionData('setMintRole',[legacyAddress,true]));
  await reject(roles.staticCall(receiver,true,1,expiry,role.ecdsa,role.pq),gate.interface,'InvalidECDSASignature','Changing the role recipient invalidates approvals.');
  await reject(roles.staticCall(legacyAddress,false,1,expiry,role.ecdsa,role.pq),gate.interface,'InvalidECDSASignature','An approval for grant cannot be used for revocation.');
  const adminRoleSignature=await sign('MintRole',{...roleFields,role:id('ADMIN_ROLE')});
  await reject(roles.staticCall(legacyAddress,true,1,expiry,adminRoleSignature.ecdsa,adminRoleSignature.pq),gate.interface,'InvalidECDSASignature','Signing an admin role cannot authorize a mint role.');
  authorization(await successful('dual approved mint grant',roles(legacyAddress,true,1,expiry,role.ecdsa,role.pq,limit)),role.digest,1,1);
  assert.equal(await token.hasMintRole(legacyAddress),true);await successful('grantee mints',token.mint(legacyAddress,unit('1')));
  assert.equal(await token.totalSupply(),unit('1001'));mark('Granted minter successfully minted one CUTCTRL.');
  const revoke=await sign('MintRole',{...roleFields,enabled:false,nonce:2n});
  authorization(await successful('dual approved mint revocation',roles(legacyAddress,false,2,expiry,revoke.ecdsa,revoke.pq,limit)),revoke.digest,1,2);
  assert.equal(await token.hasMintRole(legacyAddress),false);
  await reject(token.mint.staticCall(legacyAddress,unit('1')),token.interface,'NotMinter','Revocation prevents the same wallet from minting.');
  await minedFailure('mint after revocation rejected',legacy,target,token.interface.encodeFunctionData('mint',[legacyAddress,unit('1')]));
  const fees=gate.connect(relayer).executeFee;
  const fee=await sign('Fee',{target,feeBps:50,recipient,nonce:3n,expiry});
  await reject(proxy.setFee.staticCall(50,recipient),proxy.interface,'NotAuthority','Former admin cannot set fees directly.');
  await minedFailure('former admin fee rejected',legacy,target,proxy.interface.encodeFunctionData('setFee',[50,recipient]));
  await reject(fees.staticCall(101,recipient,3,expiry,fee.ecdsa,fee.pq),gate.interface,'FeeOutOfRange','Fees beyond the one percent ceiling are rejected.');
  await reject(fees.staticCall(50,ZeroAddress,3,expiry,fee.ecdsa,fee.pq),gate.interface,'InvalidAddress','Fee recipients must be nonzero.');
  await reject(fees.staticCall(49,recipient,3,expiry,fee.ecdsa,fee.pq),gate.interface,'InvalidECDSASignature','Fee bps cannot be substituted.');
  await reject(fees.staticCall(50,receiver,3,expiry,fee.ecdsa,fee.pq),gate.interface,'InvalidECDSASignature','Fee recipient cannot be redirected.');
  authorization(await successful('dual approved fee',fees(50,recipient,3,expiry,fee.ecdsa,fee.pq,limit)),fee.digest,2,3);
  await successful('fee-bearing transfer',token.transfer(receiver,unit('100')));
  assert.equal(await token.feeBps(),50n);assert.equal(await token.feeRecipient(),recipient);
  assert.equal(await token.balanceOf(legacyAddress),unit('901'));assert.equal(await token.balanceOf(receiver),unit('99.5'));assert.equal(await token.balanceOf(recipient),unit('.5'));
  mark('50 bps on 100 CUTCTRL delivered 99.5 to the recipient and 0.5 to the signed fee destination.');
  await reject(proxy.pause.staticCall(),proxy.interface,'NotResponder','Former admin cannot use the separate responder key.');
  await successful('emergency responder pauses',proxy.connect(responder).pause());
  assert.equal(await proxy.paused(),true);assert.equal(await proxy.pauseEpoch(),1n);
  await reject(proxy.connect(responder).pause.staticCall(),proxy.interface,'InvalidPauseState','Duplicate pause cannot advance the incident number.');
  await reject(token.transfer.staticCall(receiver,unit('10')),token.interface,'TransfersPaused','Paused transfers revert.');
  await reject(token.connect(user).transferFrom.staticCall(legacyAddress,receiver,unit('1')),token.interface,'TransfersPaused','Allowances cannot move tokens during a pause.');
  await minedFailure('transfer during pause rejected',legacy,target,token.interface.encodeFunctionData('transfer',[receiver,unit('10')]));
  await reject(proxy.connect(responder).reopen.staticCall(),proxy.interface,'NotAuthority','The emergency responder cannot reopen the token.');
  await minedFailure('single-key reopen rejected',responder,target,proxy.interface.encodeFunctionData('reopen'));
  const reopen=gate.connect(relayer).executeReopen, reopenFields={target,pauseEpoch:1n,nonce:4n,expiry};
  const open=await sign('Reopen',reopenFields);
  await reject(reopen.staticCall(2,4,expiry,open.ecdsa,open.pq),gate.interface,'WrongPauseEpoch','Reopen is restricted to the current incident.');
  await reject(reopen.staticCall(1,4,expiry,open.ecdsa,'0x'),gate.interface,'InvalidPQSignature','Responder plus wallet signature alone cannot reopen.');
  authorization(await successful('dual approved reopening',reopen(1,4,expiry,open.ecdsa,open.pq,limit)),open.digest,3,4);
  assert.equal(await proxy.paused(),false);assert.equal(await gate.nextNonce(),5n);
  await successful('transfer after reopening',token.transfer(receiver,unit('10')));
  assert.equal(await token.balanceOf(receiver),unit('109.45'));assert.equal(await token.balanceOf(recipient),unit('.55'));
  assert.equal(await token.balanceOf(legacyAddress),unit('891'));assert.equal(await token.totalSupply(),unit('1001'));
  mark('Reopening resumed transfers, preserved the fee rule, and conserved total token supply.');
  await (await proxy.connect(responder).pause()).wait();
  assert.equal(await proxy.pauseEpoch(),2n);
  const stale=await sign('Reopen',{...reopenFields,nonce:5n});
  await reject(reopen.staticCall(1,5,expiry,stale.ecdsa,stale.pq),gate.interface,'WrongPauseEpoch','Approval for an earlier incident cannot reopen a new one even with the correct next nonce.');
  await env.rpc.request({method:'evm_setAccountCode',params:[verifier,'0x00']});
  await reject(reopen.staticCall(2,5,expiry,open.ecdsa,open.pq),gate.interface,'VerifierCodeChanged','A changed verifier cannot pass the approval check.');
  kp.secretKey.fill(0);
  const report={scope:'Local isolated EVM rehearsal with the Robinhood verifier runtime. Gas values are local measurements.',chainId:env.chainId,
    verifierCodeHash:verifierHash,checks,transactions,finalDemonstration:{totalSupply:'1001',initialHolder:'891',recipient:'109.45',feeRecipient:'0.55',feeBps:50,authorizedActions:5}};
  const reports=new URL('./reports/',import.meta.url);
  mkdirSync(reports,{recursive:true});writeFileSync(new URL('local.json',reports),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({checks:checks.length,transactions:transactions.length,gas:transactions.filter(r=>r.label.startsWith('dual'))}));
} finally {await env.close();}
