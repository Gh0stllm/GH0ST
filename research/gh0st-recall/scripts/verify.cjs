'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const {
  AbiCoder, Interface, JsonRpcProvider, TypedDataEncoder, getAddress,
  getCreateAddress, isHexString, keccak256, toQuantity, verifyTypedData,
} = require('ethers');
const { compile } = require('./compile.cjs');
const mainnet = require('../mainnet.json');

const TESTNET = 46630;
const PUBLIC_RPC = 'https://rpc.testnet.chain.robinhood.com';
const EXPLORER = 'https://explorer.testnet.chain.robinhood.com';
const RATE = 10n ** 12n;
const UNITS = [3n, 4n, 5n, 6n];
const ORIGINAL = [2n, 2n, 2n, 6n].map(n => n * RATE);
const SHORTFALL = UNITS.map((n, i) => n * RATE - ORIGINAL[i]);
const RESERVE = 6n * RATE;
const FUNDED = 18n * RATE;
const TYPES = { Appeal: [{ name: 'receiptIndex', type: 'uint8' }] };

async function checkedTransaction(provider, hash, expectedStatus) {
  assert.ok(isHexString(hash, 32), 'Expected a 32-byte transaction hash');
  const [tx, receipt] = await Promise.all([
    provider.getTransaction(hash), provider.getTransactionReceipt(hash),
  ]);
  assert.ok(tx && receipt, 'Missing mined transaction ' + hash);
  const block = await provider.getBlock(receipt.blockNumber);
  assert.ok(block, 'Missing canonical receipt block');
  assert.equal(block.hash, receipt.blockHash, 'Orphaned receipt');
  assert.equal(block.transactions[receipt.index], tx.hash, 'Wrong transaction at receipt index');
  assert.equal(tx.hash, hash.toLowerCase());
  assert.equal(receipt.hash, tx.hash);
  assert.equal(tx.blockHash, block.hash);
  assert.equal(tx.blockNumber, block.number);
  assert.equal(receipt.from, tx.from);
  assert.equal(receipt.to, tx.to);
  assert.equal(receipt.status, expectedStatus, 'Unexpected transaction status');
  return { tx, receipt, block };
}

function verifyRuntime(artifact, deployed) {
  const actual = Buffer.from(deployed.slice(2), 'hex');
  const template = Buffer.from(artifact.deployedBytecode.slice(2), 'hex');
  assert.equal(actual.length, template.length, 'Runtime length mismatch');
  const normalized = Buffer.from(actual);
  const observed = [];
  for (const references of Object.values(artifact.immutableReferences)) {
    let groupValue;
    for (const { start, length } of references) {
      assert.equal(length, 32);
      assert.ok(start >= 0 && start + length <= actual.length);
      const value = BigInt('0x' + actual.subarray(start, start + length).toString('hex'));
      if (groupValue !== undefined) assert.equal(value, groupValue, 'Inconsistent immutable');
      groupValue = value;
      assert.ok(template.subarray(start, start + length).every(byte => byte === 0));
      normalized.fill(0, start, start + length);
    }
    observed.push(groupValue);
  }
  assert.deepEqual(new Set(observed), new Set([RATE, RESERVE]), 'Unexpected immutable values');
  assert.ok(normalized.equals(template), 'Deployed code differs from compiled Solidity runtime');
}

function checkEvents(receipt, contract, iface, expected) {
  const actual = receipt.logs.filter(log => log.address === contract).map(log => {
    assert.notEqual(log.removed, true);
    assert.equal(log.transactionHash, receipt.hash);
    assert.equal(log.blockHash, receipt.blockHash);
    const event = iface.parseLog(log);
    assert.ok(event, 'Unknown contract event');
    return [event.name, ...event.args];
  });
  assert.deepEqual(actual, expected, 'Unexpected contract events');
  return actual;
}

async function expectSettledRevert(provider, call, block, iface) {
  try {
    await provider.send('eth_call', [call, toQuantity(block)]);
  } catch (error) {
    const supplied = error.data ?? error.info?.error?.data ?? error.error?.data;
    const data = typeof supplied === 'string' ? supplied : supplied?.result ?? supplied?.data;
    assert.equal(data, iface.getError('AlreadySettled').selector, 'Expected AlreadySettled revert data');
    return;
  }
  throw new Error('Duplicate appeal unexpectedly succeeded');
}

async function verify(provider, manifest, { expectedChainId = manifest.chainId, officialRpc = false } = {}) {
  assert.equal(manifest.chainId, expectedChainId);
  assert.equal(BigInt(await provider.send('eth_chainId', [])), BigInt(expectedChainId), 'RPC chain ID mismatch');
  const contract = getAddress(manifest.contract);
  const hashes = manifest.transactions;
  const [deployment, appeal, duplicate] = await Promise.all([
    checkedTransaction(provider, hashes.deployment, 1),
    checkedTransaction(provider, hashes.appeal, 1),
    hashes.duplicate == null ? null : checkedTransaction(provider, hashes.duplicate, 0),
  ]);
  const deployBlock = deployment.block.number;
  const appealBlock = appeal.block.number;
  const duplicateBlock = duplicate?.block.number;
  assert.ok(deployBlock > 0 && deployBlock < appealBlock, 'Distinct deployment and appeal blocks required');
  if (duplicate) assert.ok(appealBlock < duplicateBlock, 'Distinct appeal and duplicate blocks required');
  const stages = [deployment, appeal, ...(duplicate ? [duplicate] : [])];
  for (const { tx } of stages) assert.equal(tx.chainId, BigInt(expectedChainId));
  assert.equal(deployment.tx.to, null);
  assert.equal(deployment.receipt.contractAddress, contract);
  assert.equal(getCreateAddress(deployment.tx), contract);
  assert.equal(deployment.tx.value, FUNDED);

  const artifact = compile();
  const iface = new Interface(artifact.abi);
  const deploymentData = deployment.tx.data;
  assert.ok(deploymentData.startsWith(artifact.bytecode), 'Deployment bytecode differs from compiled source');
  const encodedArgs = '0x' + deploymentData.slice(artifact.bytecode.length);
  const args = AbiCoder.defaultAbiCoder().decode(iface.deploy.inputs, encodedArgs);
  const wallets = Array.from(args[0], getAddress);
  assert.equal(new Set(wallets).size, 4);
  if (expectedChainId === mainnet.chainId) assert.deepEqual(wallets, mainnet.wallets, 'Unexpected mainnet demo wallets');
  assert.equal(iface.encodeDeploy([wallets, UNITS, ORIGINAL, RATE]), encodedArgs, 'Unexpected cohort or rule');
  for (const { tx } of stages) {
    assert.ok(!wallets.includes(tx.from), 'Receipt wallet paid transaction fees');
  }

  const [code, priorCode] = await Promise.all([
    provider.getCode(contract, deployBlock), provider.getCode(contract, deployBlock - 1),
  ]);
  assert.equal(priorCode, '0x');
  verifyRuntime(artifact, code);
  const originalEvents = checkEvents(deployment.receipt, contract, iface,
    wallets.map((wallet, i) => ['OriginalPaid', BigInt(i), wallet, ORIGINAL[i]]));
  assert.equal(appeal.tx.to, contract);
  assert.equal(appeal.tx.value, 0n);
  const [index, signature] = iface.decodeFunctionData('appeal', appeal.tx.data);
  assert.equal(index, 0n, 'Expected Wallet A to appeal');
  assert.equal(iface.encodeFunctionData('appeal', [index, signature]), appeal.tx.data);
  const domain = { name: 'GH0ST Recall', version: '1', chainId: expectedChainId, verifyingContract: contract };
  const message = { receiptIndex: 0 };
  const signer = verifyTypedData(domain, TYPES, message, signature);
  assert.equal(signer, wallets[0]);
  const digest = TypedDataEncoder.hash(domain, TYPES, message);
  const appealEvents = checkEvents(appeal.receipt, contract, iface, [
    ['AppealAccepted', 0n, signer],
    ...wallets.slice(0, 3).map((wallet, i) => ['RestitutionPaid', BigInt(i), wallet, SHORTFALL[i]]),
    ['RecallSettled', RESERVE],
  ]);

  const blockTags = [...new Set([
    deployBlock - 1, deployBlock, appealBlock - 1, appealBlock,
    ...(duplicate ? [duplicateBlock - 1, duplicateBlock] : []),
  ])];
  // Each snapshot is taken at the end of the named block. Also check for reorgs after all reads.
  const snapshots = new Map();
  for (const height of blockTags) {
    const balances = await Promise.all([...wallets, contract].map(async address =>
      BigInt(await provider.send('eth_getBalance', [address, toQuantity(height)]))));
    snapshots.set(height, balances);
  }
  const originalPre = snapshots.get(deployBlock - 1);
  const originalPost = snapshots.get(deployBlock);
  const appealPre = snapshots.get(appealBlock - 1);
  const appealPost = snapshots.get(appealBlock);
  assert.deepEqual(originalPost.map((v, i) => v - originalPre[i]), [...ORIGINAL, RESERVE]);
  assert.equal(originalPre[4], 0n);
  assert.deepEqual(appealPre, originalPost, 'Balances changed between original payments and appeal');
  assert.deepEqual(appealPost.map((v, i) => v - appealPre[i]), [...SHORTFALL, -RESERVE]);

  async function read(name, values, block) {
    const data = iface.encodeFunctionData(name, values);
    const raw = await provider.send('eth_call', [{ to: contract, data }, toQuantity(block)]);
    return iface.decodeFunctionResult(name, raw)[0];
  }
  const [rate, reserve, onchainDigest, settledBefore, settledAfter, ...corrections] = await Promise.all([
    read('agreedRate', [], deployBlock), read('totalRestitution', [], deployBlock),
    read('appealDigest', [0], deployBlock), read('settled', [], appealBlock - 1),
    read('settled', [], appealBlock), ...wallets.map((_, i) => read('corrected', [i], appealBlock)),
  ]);
  assert.deepEqual([rate, reserve, onchainDigest, settledBefore, settledAfter], [RATE, RESERVE, digest, false, true]);
  assert.deepEqual(corrections, SHORTFALL);

  if (duplicate) {
    assert.equal(duplicate.tx.to, contract);
    assert.equal(duplicate.tx.value, 0n);
    assert.equal(duplicate.tx.data, appeal.tx.data, 'Duplicate must replay the identical signed appeal');
    assert.ok(duplicate.receipt.gasUsed < duplicate.tx.gasLimit, 'Duplicate exhausted its gas limit');
    checkEvents(duplicate.receipt, contract, iface, []);
    assert.deepEqual(snapshots.get(duplicateBlock - 1), appealPost);
    assert.deepEqual(snapshots.get(duplicateBlock), appealPost);
  }
  const replayHeight = duplicate ? duplicateBlock - 1 : appealBlock;
  const replay = { from: duplicate?.tx.from ?? appeal.tx.from, to: contract, data: appeal.tx.data };
  await expectSettledRevert(provider, replay, replayHeight, iface);
  for (const { block } of stages) {
    const fresh = await provider.send('eth_getBlockByNumber', [toQuantity(block.number), false]);
    assert.equal(fresh?.hash, block.hash, 'Chain reorganized during verification');
  }

  const publicLinks = expectedChainId === mainnet.chainId || (officialRpc && expectedChainId === TESTNET);
  const explorer = expectedChainId === mainnet.chainId ? mainnet.explorer : EXPLORER;
  const defaultRpc = expectedChainId === mainnet.chainId ? mainnet.rpc : PUBLIC_RPC;
  const summarize = ({ tx, receipt, block }) => ({
    hash: tx.hash, from: tx.from, blockNumber: block.number, blockHash: block.hash,
    ...(expectedChainId === mainnet.chainId ? { timestamp: new Date(block.timestamp * 1000).toISOString() } : {}),
    transactionIndex: receipt.index, status: receipt.status, gasUsed: receipt.gasUsed,
    feeWei: receipt.fee, ...(publicLinks ? { explorer: explorer + '/tx/' + tx.hash } : {}),
  });
  return {
    ...(expectedChainId === mainnet.chainId ? { evidenceClass: 'mainnet_receipts' } : {}),
    chainId: expectedChainId, source: officialRpc ? defaultRpc : 'caller-supplied RPC', contract,
    ...(publicLinks ? { contractExplorer: explorer + '/address/' + contract } : {}),
    compiler: artifact.compilerVersion, sourceSHA256: artifact.sourceSHA256, runtimeHash: keccak256(code),
    agreedRateWei: rate, fundedWei: FUNDED, reserveWei: reserve,
    appealAuthorization: { domain, types: TYPES, message, digest, signature, signer, relayer: appeal.tx.from },
    transactions: {
      deployment: { ...summarize(deployment), events: originalEvents },
      appeal: { ...summarize(appeal), events: appealEvents },
      duplicate: duplicate ? { ...summarize(duplicate), events: [] } : null,
    },
    duplicateCheck: { method: duplicate ? 'mined revert and historical eth_call' : 'historical eth_call only',
      ethCallBlock: replayHeight, revert: 'AlreadySettled' },
    recipients: wallets.map((wallet, i) => ({
      label: 'ABCD'[i], wallet, units: UNITS[i], earnedWei: UNITS[i] * rate, originallyPaidWei: ORIGINAL[i],
      beforeOriginalWei: originalPre[i], afterOriginalWei: originalPost[i], beforeAppealWei: appealPre[i],
      afterAppealWei: appealPost[i], appealBalanceDeltaWei: appealPost[i] - appealPre[i],
      ...(duplicate ? { beforeDuplicateWei: snapshots.get(duplicateBlock - 1)[i],
        afterDuplicateWei: snapshots.get(duplicateBlock)[i] } : {}),
    })),
    escrowBalancesWei: Object.fromEntries([...snapshots].map(([height, balances]) => [height, balances[4]])),
  };
}

module.exports = { verify, checkedTransaction };

async function main() {
  const [file, flag, override, ...extra] = process.argv.slice(2);
  if (!file || extra.length || (flag !== undefined && (flag !== '--rpc' || !override))) {
    throw new Error('Usage: node scripts/verify.cjs <manifest.json> [--rpc URL]');
  }
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok([TESTNET, mainnet.chainId].includes(manifest.chainId), 'Use a Robinhood mainnet or testnet receipt manifest');
  const defaultRpc = manifest.chainId === mainnet.chainId ? mainnet.rpc : PUBLIC_RPC;
  const rpc = override ?? process.env.RECALL_RPC_URL ?? defaultRpc;
  const provider = new JsonRpcProvider(rpc, undefined, { batchMaxCount: 1, cacheTimeout: -1 });
  try {
    const proof = await verify(provider, manifest, { expectedChainId: manifest.chainId, officialRpc: rpc.replace(/\/$/, '') === defaultRpc });
    console.log(JSON.stringify(proof, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2));
  } finally {
    provider.destroy();
  }
}
if (require.main === module) main().catch(error => {
  console.error(error.shortMessage || error.message);
  process.exitCode = 1;
});
