import test from 'node:test';
import assert from 'node:assert/strict';
import { Wallet, Transaction, keccak256 } from 'ethers';
import { artifacts, buildHash, expectedCode, owner, preflight, quote, signed } from './policy.mjs';
import { publication } from './finalize.mjs';

const art = artifacts(), nonce = 6586;
const targets = expectedCode(art, nonce);
const proxySlot = Object.values(art.runtime.immutableReferences)[0];
const expected = Buffer.from(art.runtime.object,'hex');
for (const {start} of proxySlot) Buffer.from(targets.verifier.slice(2), 'hex').copy(expected,start+12);
const runtime='0x'+expected.toString('hex');
const mutable = {};
function fakeRpc(overrides = mutable) {
  return async (method, params) => {
    const defaults = {eth_chainId:'0x1237', eth_getCode:'0x', eth_getBalance:'0x10000000000000000',
      eth_getBlockByNumber:{number:'0x100',baseFeePerGas:'0x1'}, eth_gasPrice:'0x2',
      eth_getTransactionCount:'0x19ba', eth_estimateGas:'0x100000', eth_call:runtime};
    assert(method in defaults,'Unexpected RPC method.');
    const value = overrides[method] ?? defaults[method];
    return typeof value === 'function' ? value(params) : value;
  };
}

test('creation pins and exact per-address runtime reproduce the release',()=>{
  assert.equal(keccak256(art.init),buildHash);
  assert.equal(keccak256(runtime),targets.factoryHash);
  assert.notEqual(expectedCode(art,nonce+1).factoryHash,targets.factoryHash);
});
test('review pins a zero-value deployment and bounded gas only',async()=>{
  const plan=await quote(fakeRpc()), tx=Transaction.from(plan.unsigned);
  assert.equal(tx.to,null); assert.equal(tx.value,0n); assert.equal(tx.type,2);
  assert.equal(tx.chainId,4663n); assert.equal(tx.nonce,nonce); assert.equal(tx.data,art.init);
  assert.equal(tx.maxPriorityFeePerGas,0n); assert.equal(tx.maxFeePerGas,4n);
  assert.equal(plan.factory,targets.factory);
});
test('wrong factory runtime, pending nonce and changed market fee block review',async()=>{
  await assert.rejects(quote(fakeRpc({eth_call:'0x01'})),/unexpected runtime/);
  await assert.rejects(quote(fakeRpc({eth_getTransactionCount:([,tag])=>tag==='pending'?'0x19bb':'0x19ba'})),/pending transactions/);
  const plan=await quote(fakeRpc());
  await assert.rejects(preflight(fakeRpc({eth_gasPrice:'0x5'}),plan),/fee cap/);
  await assert.rejects(preflight(fakeRpc({eth_getCode:'0x00'}),plan),/already has code/);
  await assert.rejects(preflight(fakeRpc({eth_getBalance:'0x1'}),plan),/Insufficient ETH/);
});
test('the browser signing method preserves all bytes, but other wallets cannot deploy this release',async()=>{
  const plan=await quote(fakeRpc()), tx=Transaction.from(plan.unsigned);
  const fixture=Wallet.createRandom(); assert.notEqual(fixture.address,owner);
  const raw=await fixture.signTransaction(tx);
  assert.equal(Transaction.from(raw).unsignedSerialized,tx.unsignedSerialized);
  assert.throws(()=>signed(raw,plan),/differs from the frozen review/);
  await assert.rejects(publication(fakeRpc(),{raw,plan}),/differs from the frozen review/);
});
