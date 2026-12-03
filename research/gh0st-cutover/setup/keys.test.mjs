import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Wallet,TypedDataEncoder,getBytes} from 'ethers';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {setupRequest,verifyPublicResponse,verifySetupKeys,enrollmentData} from './keys.mjs';
import {generateBackup,keyWork} from './keys-worker.mjs';
import {prepareOperation,mintRuntime} from './keys-operations.mjs';
import {matchesRuntime} from '../controls/action.mjs';
import {compile} from '../scripts/compile.mjs';

test('encrypted backup must be restored, possession proofs bind token, signer, PQ key and session',async()=>{
  const owner=Wallet.createRandom(),token=Wallet.createRandom().address,pass='only ephemeral fixture passphrase';
  await assert.rejects(generateBackup('short'),/14 characters/);
  const backup=await generateBackup(pass),r=setupRequest(token,owner.address);
  assert.deepEqual(Object.keys(backup).sort(),['format','algorithm','kdf','iterations','cipher','salt','iv','ciphertext','publicKey'].sort());
  await assert.rejects(keyWork('prove',{request:r,backup,pass:'incorrect'}),/unlock/);
  await assert.rejects(keyWork('prove',{request:r,backup:{...backup,publicKey:'0x'+'ff'.repeat(32)},pass}),/match/);
  const response=await keyWork('prove',{request:r,backup,pass}),keys=verifyPublicResponse(r,response);
  const eip=enrollmentData(r,keys.pqPublicKey),{EIP712Domain,...types}=eip.types;
  const walletSignature=await owner.signTypedData(eip.domain,types,eip.message);
  const state={token,ownerECDSA:owner.address,challenge:r.challenge,...keys,walletSignature};
  assert.equal(verifySetupKeys(state,token),true);
  for(const s of [{...state,token:owner.address},{...state,ownerECDSA:token},{...state,challenge:'0x'+'ff'.repeat(32)},{...state,pqProof:'0x'+'00'.repeat(7856)},{...state,walletSignature:'0x00'}])
    assert.throws(()=>verifySetupKeys(s,token));
  assert.throws(()=>verifyPublicResponse(setupRequest(token,owner.address),response),/another/);
  const base={schemaVersion:1,chainId:4663,nonce:'0',expiry:String(Math.floor(Date.now()/1000)+3600)};
  for(const draft of [
    {...base,kind:'cutover-controls-draft',controller:owner.address,proxy:token,action:'fee',params:{bps:'10',recipient:token}},
    {...base,kind:'cutover-mint-draft',controller:owner.address,token,recipient:owner.address,amount:'100'}
  ]){
    const {digest}=prepareOperation(draft);
    const op={draft,backup,pass,reviewedDigest:digest,expectedKey:keys.pqPublicKey};
    assert.equal(slh.verify(getBytes((await keyWork('operation',op)).signature),getBytes(digest),getBytes(keys.pqPublicKey)),true);
    await assert.rejects(keyWork('operation',{...op,expectedKey:'0x'+'ff'.repeat(32)}),/different controller/);
    await assert.rejects(keyWork('operation',{...op,reviewedDigest:'0x'+'ff'.repeat(32)}),/changed/);
  }
});
test('mint draft uses exactly the compiled mint controller template and EIP-712 fields',()=>{
  const c=compile().contracts['contracts/CutoverMintController.sol'].CutoverMintController.evm.deployedBytecode;
  assert(matchesRuntime('0x'+c.object,mintRuntime));
  assert.deepEqual(Object.values(mintRuntime.immutableReferences),Object.values(c.immutableReferences));
  const token=Wallet.createRandom().address,controller=Wallet.createRandom().address,recipient=Wallet.createRandom().address;
  const draft={kind:'cutover-mint-draft',chainId:4663,schemaVersion:1,token,controller,recipient,amount:'11',nonce:'1',expiry:'100'};
  const action=prepareOperation(draft);
  const fields=['address token','address recipient','uint256 amount','uint256 nonce','uint256 expiry'].map(s=>{const [type,name]=s.split(' ');return {name,type};});
  assert.equal(action.digest,TypedDataEncoder.hash({name:'GH0ST Cutover',version:'1',chainId:4663,verifyingContract:controller},{Mint:fields},action.payload));
  assert.throws(()=>prepareOperation({...draft,amount:0}));
});
