'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const {
  AbiCoder, ContractFactory, Interface, TypedDataEncoder, Wallet, getAddress, getCreateAddress,
  id, keccak256, toQuantity, verifyTypedData,
} = require('ethers');
const { compile } = require('./compile.cjs');

const rpcUrl = 'https://rpc.testnet.chain.robinhood.com';
const chainId = 46630;
const evidenceFile = path.resolve(__dirname, '../evidence/robinhood-testnet-simulation.json');
const coder = AbiCoder.defaultAbiCoder();
const appealTypes = { Appeal: [{ name: 'receiptIndex', type: 'uint8' }] };
const rate = 10n ** 12n;
const units = [3n, 4n, 5n, 6n];
const original = [2n, 2n, 2n, 6n].map(amount => amount * rate);
const correction = [1n, 2n, 3n, 0n].map(amount => amount * rate);
const earned = units.map(amount => amount * rate);
const funded = 18n * rate;
const reserve = 6n * rate;
const syntheticAddress = name => getAddress('0x' + id('GH0ST Recall simulation ' + name).slice(-40));
const sponsor = syntheticAddress('sponsor');
const observer = syntheticAddress('observer');
const balanceReader = syntheticAddress('balance reader');
// For each ABI word: CALLDATALOAD, BALANCE, MSTORE. Return the five 32-byte balances.
const balanceReaderCode = '0x' + ['00', '20', '40', '60', '80'].map(offset =>
  '60' + offset + '353160' + offset + '52').join('') + '60a06000f3';
const rpcMethods = new Set(['eth_chainId', 'eth_getBlockByNumber', 'eth_getTransactionCount',
  'eth_getBalance', 'eth_getCode', 'eth_simulateV1']);

async function rpc(method, params) {
  assert.ok(rpcMethods.has(method));
  const options = {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(45000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  };
  let response = await fetch(rpcUrl, options);
  for (let attempt = 0; attempt < 4 && response.status === 429; attempt++) {
    const retryAfter = Number(response.headers.get('retry-after')) || 0;
    await response.text();
    await delay(Math.min(20, Math.max(retryAfter, 2 ** (attempt + 1))) * 1000);
    response = await fetch(rpcUrl, { ...options, signal: AbortSignal.timeout(45000) });
  }
  if (!response.ok) throw Error(method + ' returned HTTP ' + response.status + ' ' + (await response.text()).slice(0, 700));
  const body = await response.json();
  if (body.error) throw Error(method + ' ' + JSON.stringify(body.error));
  return body.result;
}

async function run(replay) {
  const saved = replay ? JSON.parse(fs.readFileSync(evidenceFile, 'utf8')) : null;
  const artifact = compile();
  assert.equal(Number(await rpc('eth_chainId', [])), chainId);
  const block = await rpc('eth_getBlockByNumber', [saved ? toQuantity(saved.baseBlock.number) : 'latest', false]);
  assert.ok(block?.hash, 'Base block unavailable');
  if (saved) {
    assert.equal(saved.baseBlock.hash, block.hash);
    assert.equal(saved.contractSourceSHA256, artifact.sourceSHA256);
  }
  const [nonce, readerCode] = await Promise.all([
    rpc('eth_getTransactionCount', [sponsor, block.number]), rpc('eth_getCode', [balanceReader, block.number]),
  ]);
  assert.equal(readerCode, '0x');
  const contract = getCreateAddress({ from: sponsor, nonce });
  assert.equal(await rpc('eth_getCode', [contract, block.number]), '0x');
  const domain = { name: 'GH0ST Recall', version: '1', chainId, verifyingContract: contract };
  // A fresh disposable worker signs this fixture only. Replay uses just the stored public signature.
  const worker = saved ? null : Wallet.createRandom();
  const wallets = saved ? saved.recipients.map(item => item.wallet) :
    [worker.address, ...['B', 'C', 'D'].map(syntheticAddress)];
  const receipt = { receiptIndex: 0 };
  const signature = saved?.appealAuthorization.signature || await worker.signTypedData(domain, appealTypes, receipt);
  const digest = TypedDataEncoder.hash(domain, appealTypes, receipt);
  assert.equal(verifyTypedData(domain, appealTypes, receipt, signature), wallets[0]);

  const iface = new Interface(artifact.abi);
  const deployment = await new ContractFactory(artifact.abi, artifact.bytecode)
    .getDeployTransaction(wallets, units, original, rate);
  const appealData = iface.encodeFunctionData('appeal', [0, signature]);
  const calls = [];
  function add(call) { return calls.push(call) - 1; }
  function balances() {
    return add({ from: observer, to: balanceReader,
      data: coder.encode(['address[5]'], [[...wallets, contract]]), gas: '0x186a0' });
  }
  function view(name, args = []) {
    return add({ from: observer, to: contract, data: iface.encodeFunctionData(name, args), gas: '0x186a0' });
  }
  const before = balances();
  const creation = add({ from: sponsor, data: deployment.data, value: toQuantity(funded), gas: '0x2dc6c0' });
  const afterOriginal = balances();
  const observedDigest = view('appealDigest', [0]);
  const initialSettled = view('settled');
  const appeal = { from: sponsor, to: contract, data: appealData, gas: '0x7a120' };
  const accepted = add(appeal);
  const afterAppeal = balances();
  const duplicate = add(appeal);
  const afterDuplicate = balances();
  const finalSettled = view('settled');
  const corrected = wallets.map((_, i) => view('corrected', [i]));
  const overrides = { [sponsor]: { balance: toQuantity(funded) }, [balanceReader]: { code: balanceReaderCode } };
  const [sim] = await rpc('eth_simulateV1', [{
    blockStateCalls: [{ stateOverrides: overrides, calls }], validation: false, traceTransfers: false,
  }, block.number]);
  assert.equal(sim.parentHash, block.hash);
  assert.equal(Number(sim.number), Number(block.number) + 1);
  assert.equal(sim.calls.length, calls.length);
  sim.calls.forEach((result, i) => assert.equal(result.status, i === duplicate ? '0x0' : '0x1',
    'Unexpected simulated call status at ' + i + ': ' + JSON.stringify(result.error)));
  assert.equal(sim.calls[observedDigest].returnData, digest);
  assert.equal(BigInt(sim.calls[initialSettled].returnData), 0n);
  assert.equal(BigInt(sim.calls[finalSettled].returnData), 1n);
  const amounts = indices => indices.map(i => BigInt(sim.calls[i].returnData));
  assert.deepEqual(amounts(corrected), correction);
  const [b0, b1, b2, b3] = [before, afterOriginal, afterAppeal, afterDuplicate].map(index =>
    Array.from(coder.decode(['uint256[5]'], sim.calls[index].returnData)[0]));
  const publicBaseline = await Promise.all([...wallets, contract].map(address => rpc('eth_getBalance', [address, block.number])));
  assert.deepEqual(b0, publicBaseline.map(BigInt));
  assert.equal(b0[4], 0n);
  const delta = (later, earlier) => later.map((value, i) => value - earlier[i]);
  assert.deepEqual(delta(b1, b0), [...original, reserve]);
  assert.deepEqual(delta(b2, b1), [...correction, -reserve]);
  assert.deepEqual(delta(b2, b0), [...earned, 0n]);
  assert.deepEqual(b3, b2);
  const failure = sim.calls[duplicate];
  const revertData = failure.error?.data ?? failure.returnData;
  assert.equal(revertData, iface.getError('AlreadySettled').selector, JSON.stringify(failure));

  function events(index) {
    return sim.calls[index].logs.map(log => {
      assert.equal(getAddress(log.address), contract);
      const decoded = iface.parseLog(log);
      return { name: decoded.name, ...Object.fromEntries(decoded.fragment.inputs.map((input, i) => [input.name, decoded.args[i]])) };
    });
  }
  const creationEvents = events(creation);
  const appealEvents = events(accepted);
  assert.deepEqual(creationEvents, wallets.map((wallet, i) => ({
    name: 'OriginalPaid', receiptIndex: BigInt(i), wallet, amount: original[i],
  })));
  assert.deepEqual(appealEvents, [
    { name: 'AppealAccepted', receiptIndex: 0n, appellant: wallets[0] },
    ...wallets.slice(0, 3).map((wallet, i) => ({
      name: 'RestitutionPaid', receiptIndex: BigInt(i), wallet, amount: correction[i],
    })),
    { name: 'RecallSettled', total: reserve },
  ]);
  assert.deepEqual(events(duplicate), []);
  const canonical = await rpc('eth_getBlockByNumber', [block.number, false]);
  assert.equal(canonical.hash, block.hash);
  return {
    evidenceClass: 'public_testnet_rpc_simulation', rpcUrl, rpcMethod: 'eth_simulateV1', chainId,
    baseBlock: { number: Number(block.number), hash: block.hash, timestampUTC: new Date(Number(block.timestamp) * 1000).toISOString() },
    simulatedBlockNumber: Number(sim.number), minedReceipts: 0,
    stateOverrides: overrides, transactionValidation: false, traceTransfers: false,
    compiler: artifact.compilerVersion, contractSourceSHA256: artifact.sourceSHA256,
    simulatedContract: contract, simulatedSponsor: sponsor, sponsorNonceAtBaseBlock: Number(nonce),
    appealAuthorization: { domain, types: appealTypes, receiptIndex: 0, digest, signature, recoveredWorker: wallets[0] },
    agreedRateWei: rate, fundingWei: funded, totalRestitutionWei: reserve,
    reserveBalancesWei: { before: b0[4], afterOriginal: b1[4], afterAppeal: b2[4], afterDuplicate: b3[4] },
    recipients: wallets.map((wallet, i) => ({
      label: 'ABCD'[i], wallet, units: units[i], beforeOriginalWei: b0[i], afterOriginalWei: b1[i],
      afterAppealWei: b2[i], afterDuplicateWei: b3[i], originalPaidWei: b1[i] - b0[i], appealDeltaWei: b2[i] - b1[i],
    })),
    creation: { status: 'success', initcodeHash: keccak256(deployment.data), events: creationEvents },
    appeal: { status: 'success', calldataHash: keccak256(appealData), events: appealEvents },
    duplicate: { status: 'reverted', calldataHash: keccak256(appealData), error: 'AlreadySettled', revertData, events: [] },
  };
}

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--replay')) throw Error('Use no arguments or --replay.');
const replay = args[0] === '--replay';
run(replay).then(evidence => {
  const json = JSON.stringify(evidence, (_, value) => typeof value === 'bigint' ? value.toString() : value, 2) + '\n';
  if (replay) assert.deepEqual(JSON.parse(json), JSON.parse(fs.readFileSync(evidenceFile, 'utf8')));
  else {
    const temporary = evidenceFile + '.' + process.pid;
    fs.writeFileSync(temporary, json, { flag: 'wx' });
    fs.renameSync(temporary, evidenceFile);
  }
  console.log(replay ? 'Replayed and matched saved evidence.' : 'Saved verified simulation.', evidence.baseBlock);
}).catch(error => { console.error(error.cause?.message || error.message); process.exitCode = 1; });
