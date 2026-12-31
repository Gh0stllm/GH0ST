'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { Transaction, getAddress, isHexString } = require('ethers');
const C = require('./mainnet-core.cjs');

const file = leaf => path.join(C.chainDir, leaf);
const fundingFile = () => file('funding.signed.json');
const fundingHashFile = () => file('funding-hash.json');
const stageFile = index => file('sponsor-' + index + '.signed.json');
const haveFunding = () => fs.existsSync(fundingFile()) || fs.existsSync(fundingHashFile());

async function withPlanLock(action) {
  const lock = file('updating-review.lock');
  let fd;
  try { fd = fs.openSync(lock, 'wx', 0o600); }
  catch(e) { if (e.code !== 'EEXIST') throw e;
    throw Error('A review update is in progress. If the process was interrupted, reconcile the funding journal before clearing the review lock.'); }
  try {
    fs.writeFileSync(fd, String(process.pid));
    return await action();
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

async function prepare(rpc, keys, f, refresh) {
  if (fs.existsSync(C.reviewPath) && !refresh) {
    const existing = C.read(C.reviewPath); C.checkPlan(existing,keys,f); return existing;
  }
  return withPlanLock(async() => {
    C.must(!haveFunding(), 'Funding is already recorded. Use execute to reconcile.');
    const p = await C.makePlan(rpc, keys, f);
    C.checkPlan(p, keys, f);
    if (!fs.existsSync(C.reviewPath)) return C.saveOnce(C.reviewPath,p);
    const replacement = file('review-' + randomUUID() + '.json');
    C.saveOnce(replacement,p);
    fs.renameSync(replacement,C.reviewPath);
    return p;
  });
}

async function canonical(rpc, hash, status) {
  const receipt = await rpc('eth_getTransactionReceipt',[hash]);
  if (!receipt) return null;
  C.must(receipt.transactionHash?.toLowerCase() === hash && Number(receipt.status) === status,
    'Unexpected outcome for ' + hash + '. Reconcile it before proceeding.');
  const block = await rpc('eth_getBlockByNumber',[receipt.blockNumber,false]);
  C.must(block?.hash === receipt.blockHash && block.transactions[Number(receipt.transactionIndex)] === hash,
    'Receipt is no longer canonical for ' + hash);
  // Sequence the three legs in distinct blocks; a second L2 block confirms the observed block is its ancestor.
  const next = await rpc('eth_getBlockByNumber',[C.Q(BigInt(receipt.blockNumber)+1n),false]);
  if (!next || next.parentHash !== block.hash) return null;
  return receipt;
}

async function waitReceipt(rpc,hash,status) {
  const end = Date.now()+120000;
  while (Date.now()<end) {
    const receipt = await canonical(rpc,hash,status);
    if (receipt) return receipt;
    await delay(1600);
  }
  throw Error('Receipt pending or unknown for ' + hash + '. Use execute to reconcile the same transaction.');
}

async function journaledSend(rpc,tx,status,retryHash) {
  const raw=tx.serialized, hash=tx.hash;
  const receipt = await canonical(rpc,hash,status);
  if (receipt) return receipt;
  const known=await rpc('eth_getTransactionByHash',[hash]);
  const attempt=file('send-' + hash + '.json');
  if (!known && (!fs.existsSync(attempt) || retryHash === hash)) {
    const [latest,pending,price]=await Promise.all([rpc('eth_getTransactionCount',[tx.from,'latest']),
      rpc('eth_getTransactionCount',[tx.from,'pending']),rpc('eth_gasPrice')]);
    C.must(Number(latest)===tx.nonce && Number(pending)===tx.nonce,'Nonce already in use. Reconcile ' + hash);
    C.must(BigInt(price)<=tx.maxFeePerGas,'Network fee exceeds this signed cap. The saved intent has not been replaced.');
    const id=randomUUID();
    const saved=C.saveOnce(attempt,{hash,id});
    // Other processes poll the exact same hash. An uncertain send requires a deliberate same-hash recovery.
    if (saved.id===id || retryHash===hash) {
      try { C.must(await rpc('eth_sendRawTransaction',[raw])===hash,'RPC returned an unexpected transaction hash.'); }
      catch {
        if (!await rpc('eth_getTransactionByHash',[hash]) && !await canonical(rpc,hash,status)) {
          throw Error('Broadcast was unconfirmed for ' + hash + '. Reconcile this saved hash before retrying.');
        }
      }
    }
  }
  return waitReceipt(rpc,hash,status);
}

function checkObservedFunding(actual,plan,hash) {
  C.must(actual && actual.hash === hash && getAddress(actual.from) === C.owner && Number(actual.chainId) === C.chainId,
    'Funding hash is not from the reviewed main account on Robinhood mainnet.');
  const encoded = C.unsigned(Number(actual.nonce),getAddress(actual.to),BigInt(actual.value),actual.input,BigInt(actual.gas),BigInt(actual.maxFeePerGas));
  C.must(encoded===plan.fundingUnsigned && Number(actual.type)===2 && BigInt(actual.maxPriorityFeePerGas)===0n &&
    Array.isArray(actual.accessList) && actual.accessList.length===0,'Funding transaction differs from the signed review.');
}

async function acceptSignature(rpc,plan,raw) {
  const tx=C.signed(raw,plan.fundingUnsigned,C.owner);
  await withPlanLock(async() => {
    C.must(C.read(C.reviewPath).fundingUnsigned===plan.fundingUnsigned,'Review was refreshed. Reopen the current review.');
    if (!haveFunding()) await C.ready(rpc,plan);
    if (fs.existsSync(fundingHashFile())) C.must(C.read(fundingHashFile()).hash===tx.hash,'Another funding transaction is recorded.');
    const saved = C.saveOnce(fundingFile(),{raw:tx.serialized,hash:tx.hash});
    C.must(saved.hash===tx.hash && saved.raw===tx.serialized,'Another funding signature is already recorded.');
  });
  return tx.hash;
}

async function stageGuard(rpc,plan,f,i) {
  const s=f.stages[i], from=plan.sponsor;
  const call = {from,...(s.to?{to:s.to}:{}),value:C.Q(s.value),data:s.data};
  const limit=BigInt(plan.stages[i].gasLimit);
  const [nonce,pending,amount,price]=await Promise.all([
    rpc('eth_getTransactionCount',[from,'latest']),rpc('eth_getTransactionCount',[from,'pending']),
    rpc('eth_getBalance',[from,'latest']),rpc('eth_gasPrice'),
  ]);
  C.must(Number(nonce)===i && Number(pending)===i,'Unexpected dedicated account nonce before ' + s.name);
  C.must(BigInt(amount)>=s.value+limit*BigInt(plan.maxFeePerGasWei),'Dedicated funding is below the reviewed stage requirement.');
  C.must(BigInt(price)<=BigInt(plan.maxFeePerGasWei),'Gas price exceeds the approved cap. Resume when the price falls.');
  if (i === 0) {
    C.must(await rpc('eth_getCode',[plan.contract,'latest']) === '0x', 'Predicted deployment already has bytecode.');
  }
  if (i !== 2) {
    const estimate = await rpc('eth_estimateGas',[call]);
    C.must(BigInt(estimate)<=limit,'Live ' + s.name + ' estimate exceeds the approved gas limit.');
    return;
  }
  try { await rpc('eth_call',[call,'latest']); }
  catch(e) {
    const data = typeof e.rpcData === 'string' ? e.rpcData : e.rpcData?.data ?? e.rpcData?.result;
    if (data === f.iface.getError('AlreadySettled').selector) return;
    throw Error('Duplicate appeal did not return the reviewed AlreadySettled error.');
  }
  throw Error('Duplicate unexpectedly succeeded in preflight.');
}

async function execute(rpc,keys,f,plan,externalHash,retryHash) {
  C.checkPlan(plan,keys,f);
  const funding = fs.existsSync(fundingFile()) ? C.signed(C.read(fundingFile()).raw,plan.fundingUnsigned,C.owner) : null;
  const previous = fs.existsSync(fundingHashFile()) && C.read(fundingHashFile()).hash;
  const hash=externalHash || funding?.hash || previous;
  C.must(isHexString(hash,32),'A reviewed funding signature or confirmed funding transaction hash is required.');
  C.must((!funding || funding.hash===hash) && (!previous || previous===hash),'Funding hash conflicts with the journal.');
  if (funding) await journaledSend(rpc,funding,1,retryHash);
  else await waitReceipt(rpc,hash,1);
  checkObservedFunding(await rpc('eth_getTransactionByHash',[hash]),plan,hash);
  C.must(C.saveOnce(fundingHashFile(),{hash}).hash === hash,'Different funding hash already recorded.');
  const txs={};
  for (const [i,s] of f.stages.entries()) {
    const expected=C.unsigned(i,s.to,s.value,s.data,plan.stages[i].gasLimit,plan.maxFeePerGasWei);
    if (!fs.existsSync(stageFile(i))) {
      await stageGuard(rpc,plan,f,i);
      const raw=await keys.sponsor.signTransaction(Transaction.from(expected));
      C.signed(raw,expected,keys.sponsor.address);
      C.saveOnce(stageFile(i),{raw});
    }
    const tx=C.signed(C.read(stageFile(i)).raw,expected,keys.sponsor.address);
    const receipt=await journaledSend(rpc,tx,s.status,retryHash);
    if (i===0) C.must(getAddress(receipt.contractAddress)===plan.contract,'Deployment address mismatch.');
    txs[s.name]=tx.hash;
    console.log(s.name,tx.hash,'block',Number(receipt.blockNumber),'status',Number(receipt.status));
  }
  const manifest={chainId:C.chainId,contract:plan.contract,transactions:txs,fundingTransaction:hash};
  const stored=C.saveOnce(C.manifestPath,manifest);
  C.must(C.json(stored)===C.json(manifest),'Different live manifest already exists. Preserve it for reconciliation.');
  return manifest;
}

function localStatus() {
  const result={};
  if (fs.existsSync(fundingFile())) result.funding=C.read(fundingFile()).hash;
  if (fs.existsSync(fundingHashFile())) result.confirmedFunding=C.read(fundingHashFile()).hash;
  ['deployment','appeal','duplicate'].forEach((name,i) => {
    if (fs.existsSync(stageFile(i))) result[name]=Transaction.from(C.read(stageFile(i)).raw).hash;
  });
  if (fs.existsSync(C.manifestPath)) result.manifest=C.manifestPath;
  return result;
}

module.exports = { prepare, acceptSignature, execute, localStatus, haveFunding, checkObservedFunding, canonical, journaledSend };
