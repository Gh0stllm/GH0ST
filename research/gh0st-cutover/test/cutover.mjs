import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Wallet, ZeroAddress, getBytes, hexlify, parseEther, keccak256 } from 'ethers';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import { compile } from '../scripts/compile.mjs';
import { signMint, mintTypes, domain } from '../scripts/signing.mjs';
import { localEvm, deploy, now, revertData } from './local.mjs';

const build = compile();
const env = await localEvm(4663);
const reports = new URL('../reports/local-rehearsal.json', import.meta.url);
const checks = [];
function pass(description) { checks.push(description); }
async function rejected(intent, iface, error, label) {
  await assert.rejects(intent, failure => revertData(failure)?.slice(0,10) === iface.getError(error).selector);
  pass(label);
}
try {
  const operator = env.sponsor;
  const oldAddress = await operator.getAddress();
  const relayer = await env.provider.getSigner(1);
  const recipient = await (await env.provider.getSigner(2)).getAddress();
  const one = parseEther('1');
  const verifier = '0x891B273174f1F29653841Ff209111227cc3b7d72';
  const verifierHash = '0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
  const code = readFileSync(new URL('guard-verifier-runtime.hex', import.meta.url),'utf8').trim();
  assert.equal(keccak256(code), verifierHash);
  await env.rpc.request({method:'evm_setAccountCode',params:[verifier,code]});
  // All fixture credentials here are deterministic and public. This chain lives in-process.
  const seed = createHash('sha512').update('GH0ST Cutover PUBLIC local fixture, never fund').digest().subarray(0,48);
  const pq = slh.keygen(seed);
  const wallet = new Wallet(env.rpc.getInitialAccounts()[oldAddress.toLowerCase()].secretKey);
  const {contract:token, receipt:deployToken} = await deploy(build,'CutoverDemoToken',operator);
  const id = await token.getAddress();
  const {contract:controller,receipt:deployController} = await deploy(build,'CutoverMintController',operator,[id,oldAddress,hexlify(pq.publicKey),verifier]);
  const gate = await controller.getAddress();
  const gates = controller.connect(relayer);
  assert.equal(await controller.verifierCodeHash(),verifierHash);
  assert.equal(await controller.verifier(),verifier);
  assert.equal(await controller.token(),id);
  assert.equal(await controller.ownerECDSA(),oldAddress);
  assert.equal(await controller.pqPublicKey(),hexlify(pq.publicKey));
  pass('The controller pins the token, both public signing identities and the exact deployed Robinhood verifier bytecode.');
  assert.equal(await token.minter(),oldAddress);
  assert.equal(await token.totalSupply(),0n);
  const baseline = await (await token.mint(recipient,one)).wait();
  assert.equal(await token.totalSupply(),one);
  assert.equal(await token.balanceOf(recipient),one);
  pass('Original minter can mint exactly one CUTDEMO before handoff.');

  const mint={recipient,amount:one,nonce:0n,expiry:await now(env.rpc)+86400n};
  const permit=await signMint({wallet,pqSecretKey:pq.secretKey,controller:gate,token:id,chainId:4663,mint,deterministic:true});
  assert.equal(await controller.mintDigest(mint),permit.digest);
  const submit=(m=mint,ec=permit.ecdsaSignature,pqSig=permit.pqSignature)=>gates.executeMint.staticCall(m,ec,pqSig);
  await rejected(submit(),token.interface,'NotMinter','The valid controller instruction cannot mint before the role is assigned to it.');
  assert.equal(await controller.nextNonce(),0n);
  await rejected(token.connect(relayer).transferMinter.staticCall(gate),token.interface,'NotMinter','A third party cannot transfer the minter role.');
  await rejected(token.transferMinter.staticCall(ZeroAddress),token.interface,'InvalidAddress','The minter role cannot be assigned to the zero address.');
  const handoff = await (await token.transferMinter(gate)).wait();
  const evt = token.interface.parseLog(handoff.logs[0]);
  assert.equal(evt.name,'MinterTransferred');
  assert.equal(evt.args.previousMinter,oldAddress);
  assert.equal(evt.args.newMinter,gate);
  assert.equal(await token.minter(),gate);
  pass('The same token records a handoff from the original EOA to the controller.');
  const oldCall = await token.mint.populateTransaction(recipient,one);
  await rejected(token.mint.staticCall(recipient,one),token.interface,'NotMinter','On the same calldata, the old EOA now returns NotMinter.');
  const failedTx=await operator.sendTransaction({...oldCall,gasLimit:90000n});
  let failed;
  try { await failedTx.wait(); } catch (e) { failed = e.receipt; }
  assert.equal(failed.status,0);
  assert.equal(failed.from,oldAddress);
  assert.equal(failed.to,id);
  assert.equal((await env.provider.getTransaction(failed.hash)).data,(await env.provider.getTransaction(baseline.hash)).data);
  assert.equal(failed.logs.length,0);
  assert.equal(await token.totalSupply(),one);
  assert.equal(await token.balanceOf(recipient),one);
  pass('Mined failing direct mint has status 0, identical sender and calldata, empty logs and unchanged balances.');
  await rejected(token.transferMinter.staticCall(oldAddress),token.interface,'NotMinter','The previous minter cannot reclaim the role.');
  await rejected(submit(mint,'0x'),controller.interface,'InvalidECDSASignature','The post-quantum signature alone is insufficient.');
  await rejected(submit(mint,permit.ecdsaSignature,'0x'),controller.interface,'InvalidPQSignature','The conventional signature alone is insufficient.');
  const altered=getBytes(permit.pqSignature);altered[0]^=1;
  await rejected(submit(mint,permit.ecdsaSignature,hexlify(altered)),controller.interface,'InvalidPQSignature','An altered post-quantum signature fails.');
  for(const [name,value] of [['recipient',oldAddress],['amount',one+1n]]) {
    await rejected(submit({...mint,[name]:value}),controller.interface,'InvalidECDSASignature','Changing the signed '+name+' fails.');
  }
  await rejected(submit({...mint,nonce:1n}),controller.interface,'IncorrectNonce','An out-of-order nonce fails.');
  await rejected(submit({...mint,expiry:0n}),controller.interface,'ExpiredMint','An expired instruction fails.');
  for(const [label,chain,ctrl,asset] of [
    ['chain ID',1,gate,id],['controller',4663,oldAddress,id],['token',4663,gate,oldAddress],
  ]) {
    const different = await wallet.signTypedData(domain(chain,ctrl),mintTypes,{...mint,token:asset});
    await rejected(submit(mint,different),controller.interface,'InvalidECDSASignature','A signature bound to another '+label+' fails.');
  }
  assert.equal(await controller.nextNonce(),0n);
  const success = await (await gates.executeMint(mint,permit.ecdsaSignature,permit.pqSignature,{gasLimit:5_000_000})).wait();
  assert.equal(success.status,1);
  assert.equal(success.from,await relayer.getAddress());
  assert.equal(await token.minter(),gate);
  assert.equal(await token.totalSupply(),2n*one);
  assert.equal(await token.balanceOf(recipient),2n*one);
  assert.equal(await controller.nextNonce(),1n);
  const minted=token.interface.parseLog(success.logs[0]);
  assert.equal(success.logs[0].address,id);
  assert.equal(minted.name,'Transfer');assert.deepEqual([...minted.args],[ZeroAddress,recipient,one]);
  const authorized=controller.interface.parseLog(success.logs[1]);
  assert.equal(success.logs[1].address,gate);
  assert.equal(authorized.name,'MintAuthorized');
  assert.deepEqual([...authorized.args],[permit.digest,recipient,one,0n,await relayer.getAddress()]);
  pass('An independent relayer executes both real signatures and the same token mints exactly one more CUTDEMO.');
  await rejected(submit(),controller.interface,'IncorrectNonce','Replaying the executed signed mint fails.');
  const tokenHolder=token.connect(await env.provider.getSigner(2));
  await (await tokenHolder.transfer(recipient,one)).wait();
  assert.equal(await token.balanceOf(recipient),2n*one);
  await (await tokenHolder.approve(oldAddress,one)).wait();
  await (await token.transferFrom(recipient,oldAddress,one)).wait();
  assert.equal(await token.allowance(recipient,oldAddress),0n);
  assert.equal(await token.balanceOf(oldAddress),one);
  assert.equal(await token.totalSupply(),2n*one);
  pass('Standard ERC-20 transfer and allowance operations preserve supply.');
  const steps={};
  for(const [name,r] of Object.entries({deployToken,deployController,baseline,handoff,failedDirectMint:failed,dualMint:success})) {
    steps[name]={status:r.status,gasUsed:r.gasUsed.toString()};
  }
  const evidence={scope:'Local isolated EVM on chain ID 4663. These are simulated execution costs. No public-chain transaction was broadcast by this test.',tokenName:await token.name(),tokenSymbol:await token.symbol(),decimals:Number(await token.decimals()),verifierCodeHash:verifierHash,steps,checksPassed:checks.length,checks};
  writeFileSync(reports,JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence,null,2));
} finally { await env.close(); }
