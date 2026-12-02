'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { ContractFactory, Interface, Wallet, Transaction, getAddress, getCreateAddress, keccak256,
  formatEther, parseEther, toQuantity, verifyTypedData } = require('ethers');
const config = require('../mainnet.json');
const { accounts, privateDir } = require('./accounts.cjs');
const { compile } = require('./compile.cjs');

const owner = getAddress(config.fundingWallet);
const chainId = 4663;
const budgetCeiling = parseEther('0.0002');
const chainDir = path.join(privateDir, 'mainnet-4663');
const reviewPath = path.join(chainDir, 'review.json');
const manifestPath = path.resolve(__dirname, '../evidence/robinhood-mainnet-transactions.json');
const sourceHash = 'a5356eaf541a8d41d7e055fa35dbd9b6b9e6303f2103489418391bc5d52f1c9e';
const types = { Appeal: [{ name: 'receiptIndex', type: 'uint8' }] };
const rate = 10n ** 12n;
const units = [3n, 4n, 5n, 6n];
const original = [2n, 2n, 2n, 6n].map(x => x * rate);
const payouts = 18n * rate;
const json = value => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? String(v) : v, 2);
const read = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
const Q = toQuantity;
const must = (condition, message) => { if (!condition) throw new Error(message); };

function initialize() {
  fs.mkdirSync(chainDir, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(chainDir);
  must(stat.isDirectory() && !(stat.mode & 0o077) && stat.uid === process.getuid(), 'The dedicated signer directory must be private.');
}

// Durable create-if-absent. Concurrent attempts adopt the single stored object.
function saveOnce(filename, value) {
  const tmp = filename + '.' + randomUUID();
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try { fs.writeFileSync(fd, json(value) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  try { fs.linkSync(tmp, filename); }
  catch (e) { if (e.code !== 'EEXIST') throw e; }
  finally { fs.unlinkSync(tmp); }
  const d = fs.openSync(path.dirname(filename), 'r');
  try { fs.fsyncSync(d); } finally { fs.closeSync(d); }
  return read(filename);
}

function wallets() {
  initialize();
  const filename = path.join(chainDir, 'sponsor.json');
  must(owner === '0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6', 'The main wallet differs from the reviewed account.');
  must(fs.existsSync(filename), 'The pinned sponsor key is missing. Restore its existing private journal before continuing.');
  const s = fs.lstatSync(filename);
  must(s.isFile() && !(s.mode & 0o077) && s.uid === process.getuid(), 'Check dedicated wallet file permissions.');
  const sponsor = new Wallet(read(filename).key);
  must(sponsor.address === config.sponsor && getCreateAddress({ from: sponsor.address, nonce: 0 }) === config.contract,
    'The sponsor or predicted contract differs from the published review.');
  must(fs.existsSync(path.join(privateDir, 'testnet-wallets.json')), 'Restore the original worker wallet set before continuing.');
  const workers = accounts().workers;
  assert.deepEqual(workers.map(w => w.address), config.wallets);
  must(![owner, ...config.wallets].includes(sponsor.address), 'Dedicated wallet collision.');
  return { sponsor, workers };
}

async function rpcProvider() {
  const envPath = path.resolve(__dirname, '../../../recovered-model/research/v4-hook-1m/.env.local');
  let preferred = process.env.ROBINHOOD_MAINNET_RPC_URL;
  if (!preferred && fs.existsSync(envPath)) {
    const info = fs.lstatSync(envPath);
    must(info.isFile() && !(info.mode & 0o077) && info.uid === process.getuid(), 'Check private RPC configuration permissions.');
    const line = fs.readFileSync(envPath, 'utf8').match(/^ROBINHOOD_MAINNET_RPC_URL\s*=\s*(.+)$/m);
    if (line) preferred = line[1].trim().replace(/^['"]|['"]$/g, '');
  }
  for (const endpoint of new Set([preferred, config.rpc].filter(Boolean))) {
    if (new URL(endpoint).protocol !== 'https:') throw Error('Expected HTTPS for mainnet RPC.');
    let id = 0;
    async function rpc(method, params = []) {
      const options = { method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error',
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }), signal: AbortSignal.timeout(30000) };
      for (let i = 0; ; i++) {
        let response;
        try { response = await fetch(endpoint, { ...options, signal: AbortSignal.timeout(30000) }); }
        catch { throw Error('Network error during ' + method + '. Reconcile any recorded transaction hash.'); }
        if (response.status === 429 && i < 4 && method !== 'eth_sendRawTransaction') {
          await response.text(); await delay((i + 1) * 1400); continue;
        }
        must(response.ok, method + ' returned HTTP ' + response.status);
        const result = await response.json();
        if (result.error) {
          const error = Error(method + ' returned RPC error ' + result.error.code);
          error.rpcData = result.error.data;
          throw error;
        }
        must(Object.hasOwn(result, 'result'), 'Invalid response to ' + method);
        return result.result;
      }
    }
    try { if (Number(await rpc('eth_chainId')) === chainId) return rpc; } catch { /* Try the public fallback. */ }
  }
  throw Error('Neither endpoint returned Robinhood mainnet chain 4663.');
}

async function fixture(keys) {
  const artifact = compile();
  must(artifact.sourceSHA256 === sourceHash, 'Contract source differs from the reviewed demo.');
  const iface = new Interface(artifact.abi);
  const contract = getCreateAddress({ from: keys.sponsor.address, nonce: 0 });
  const domain = { name: 'GH0ST Recall', version: '1', chainId, verifyingContract: contract };
  const signature = await keys.workers[0].signTypedData(domain, types, { receiptIndex: 0 });
  assert.equal(verifyTypedData(domain, types, { receiptIndex: 0 }, signature), config.wallets[0]);
  const deploy = await new ContractFactory(artifact.abi, artifact.bytecode)
    .getDeployTransaction(config.wallets, units, original, rate, { value: payouts });
  const appealData = iface.encodeFunctionData('appeal', [0, signature]);
  return { contract, iface, stages: [
    { name: 'deployment', nonce: 0, to: null, data: deploy.data, value: payouts, status: 1 },
    { name: 'appeal', nonce: 1, to: contract, data: appealData, value: 0n, status: 1 },
    { name: 'duplicate', nonce: 2, to: contract, data: appealData, value: 0n, status: 0 },
  ] };
}

function unsigned(nonce, to, value, data, gasLimit, fee) {
  return Transaction.from({ chainId, type: 2, nonce, to, value, data, gasLimit, maxFeePerGas: fee,
    maxPriorityFeePerGas: 0, accessList: [] }).unsignedSerialized;
}

function checkSimulations(f, results) {
  assert.equal(results.length, 3);
  const events = (call) => call.logs.map(log => {
    assert.equal(getAddress(log.address), f.contract);
    const ev = f.iface.parseLog(log);
    return [ev.name, ...ev.args];
  });
  assert.deepEqual(results.map(c => Number(c.status)), [1, 1, 0]);
  assert.deepEqual(events(results[0]), config.wallets.map((w,i) => ['OriginalPaid', BigInt(i), w, original[i]]));
  assert.deepEqual(events(results[1]), [['AppealAccepted', 0n, config.wallets[0]],
    ...config.wallets.slice(0,3).map((w,i) => ['RestitutionPaid', BigInt(i), w, BigInt(i+1)*rate]),
    ['RecallSettled', 6n*rate]]);
  assert.deepEqual(events(results[2]), []);
  assert.equal(results[2].error?.data ?? results[2].returnData, f.iface.getError('AlreadySettled').selector);
}

async function makePlan(rpc, keys, f) {
  const sponsor = keys.sponsor.address;
  const base = await rpc('eth_getBlockByNumber', ['latest', false]);
  const height = base.number;
  const [price, balance, nonce, pending, sponsorNonce, sponsorPending, sponsorBalance, sponsorCode, contractCode, contractBalance] = await Promise.all([
    rpc('eth_gasPrice'), rpc('eth_getBalance', [owner, height]), rpc('eth_getTransactionCount', [owner, height]),
    rpc('eth_getTransactionCount', [owner, 'pending']), rpc('eth_getTransactionCount', [sponsor, height]),
    rpc('eth_getTransactionCount', [sponsor, 'pending']), rpc('eth_getBalance', [sponsor, height]), rpc('eth_getCode', [sponsor, height]),
    rpc('eth_getCode', [f.contract, height]), rpc('eth_getBalance', [f.contract, height]),
  ]);
  must(BigInt(nonce) === BigInt(pending), 'The main wallet has a pending transaction. Wait for its receipt.');
  must(BigInt(sponsorNonce) === 0n && BigInt(sponsorPending) === 0n && BigInt(sponsorBalance) === 0n && sponsorCode === '0x'
    && contractCode === '0x' && BigInt(contractBalance) === 0n, 'This run already has on-chain activity. Reconcile before funding.');
  const rawCalls = f.stages.map(s => ({ from: sponsor, ...(s.to ? { to: s.to } : {}), data: s.data, value: Q(s.value) }));
  const overrides = { [sponsor]: { balance: Q(budgetCeiling) } };
  const [sim, estimateDeploy, dataTransfer] = await Promise.all([
    rpc('eth_simulateV1', [{ blockStateCalls: [{ stateOverrides: overrides, calls: rawCalls.map(c => ({ ...c, gas: Q(3500000) })) }],
      validation: false, traceTransfers: false }, height]),
    rpc('eth_estimateGas', [rawCalls[0], height, overrides]),
    // An EOA recipient isolates calldata and rollup posting charges for the exact signed appeal.
    rpc('eth_estimateGas', [{ from: owner, to: sponsor, data: rawCalls[1].data }, height]),
  ]);
  assert.equal(sim[0].parentHash, base.hash);
  checkSimulations(f, sim[0].calls);
  const measured = sim[0].calls.map(r => BigInt(r.maxUsedGas ?? r.gasUsed));
  const estimated = [BigInt(estimateDeploy) > measured[0] ? BigInt(estimateDeploy) : measured[0],
    measured[1] + BigInt(dataTransfer) - 21000n, measured[2] + BigInt(dataTransfer) - 21000n];
  const limit = n => (n * 5n + 3n) / 4n + 4000n;
  const fee = (BigInt(price) * 5n + 3n) / 4n;
  must(fee > 0n && estimated.every(n => n > 0n), 'Invalid RPC fee or gas estimate.');
  const gasLimits = estimated.map(limit);
  const sponsorFee = gasLimits.reduce((s, l) => s + l * fee, 0n);
  const funding = payouts + sponsorFee;
  const fundEstimate = BigInt(await rpc('eth_estimateGas', [{ from: owner, to: sponsor, value: Q(funding) }, height]));
  const fundLimit = limit(fundEstimate), fundFee = fundLimit * fee, total = funding + fundFee;
  const snapshot = await rpc('eth_getBlockByNumber', [height, false]);
  assert.equal(snapshot.hash, base.hash);
  must(total <= budgetCeiling, 'Current quote exceeds the 0.0002 ETH preparation ceiling.');
  must(BigInt(balance) >= total, 'The main wallet has insufficient balance for the reviewed cap.');
  return JSON.parse(json({ version: 1, chainId, owner, sponsor, contract: f.contract, workers: config.wallets, sourceHash,
    block: Number(height), blockHash: base.hash, quotedAt: new Date().toISOString(), quoteGasPriceWei: BigInt(price),
    mainBalanceWei: BigInt(balance), payoutWei: payouts, maxFeePerGasWei: fee, sponsorFeeCapWei: sponsorFee,
    fundingWei: funding, mainFeeCapWei: fundFee, totalMaxWei: total, totalMaxEth: formatEther(total),
    estimatedTotalFeesWei: (estimated.reduce((a,b) => a+b, 0n) + fundEstimate) * BigInt(price),
    fundingUnsigned: unsigned(Number(nonce), sponsor, funding, '0x', fundLimit, fee),
    stages: f.stages.map((s,i) => ({ name:s.name, nonce:s.nonce, dataHash:keccak256(s.data), status:s.status,
      estimatedGas:estimated[i], simulatedGas:BigInt(sim[0].calls[i].gasUsed), gasLimit:gasLimits[i] })) }));
}

function checkPlan(plan, keys, f) {
  assert.equal(plan.version,1);
  assert.equal(plan.chainId,chainId);
  assert.equal(plan.owner,owner);
  assert.equal(plan.sourceHash,sourceHash);
  assert.equal(plan.sponsor,keys.sponsor.address);
  assert.equal(plan.sponsor,config.sponsor);
  assert.equal(plan.contract,config.contract);
  assert.equal(plan.contract,f.contract);
  assert.deepEqual(plan.workers,config.wallets);
  assert.equal(plan.stages.length,3);
  const fee = BigInt(plan.maxFeePerGasWei);
  must(fee > 0n, 'Invalid gas fee cap.');
  let sponsorGas = 0n;
  f.stages.forEach((s,i) => {
    const p = plan.stages[i];
    assert.deepEqual([p.name,p.nonce,p.dataHash,p.status], [s.name,s.nonce,keccak256(s.data),s.status]);
    const gas = BigInt(p.gasLimit);
    must(gas > 21000n && gas < 4000000n, 'Unreasonable stage gas cap.');
    sponsorGas += gas*fee;
  });
  const tx = Transaction.from(plan.fundingUnsigned);
  assert.equal(tx.unsignedSerialized, unsigned(tx.nonce, plan.sponsor, payouts+sponsorGas, '0x', tx.gasLimit, fee));
  must(!tx.isSigned() && tx.gasLimit >= 21000n && tx.gasLimit <= 500000n, 'Unexpected funding limits.');
  const total = payouts+sponsorGas+tx.gasLimit*fee;
  assert.deepEqual([plan.payoutWei,plan.fundingWei,plan.sponsorFeeCapWei,plan.mainFeeCapWei,plan.totalMaxWei,plan.totalMaxEth],
    [String(payouts),String(payouts+sponsorGas),String(sponsorGas),String(tx.gasLimit*fee),String(total),formatEther(total)]);
  must(total <= budgetCeiling,'Total cost cap exceeded.');
  return tx;
}

function signed(raw,expected,from) {
  const tx=Transaction.from(raw);
  must(tx.isSigned() && tx.from === from && tx.unsignedSerialized === expected,'Signature does not match the reviewed transaction.');
  return tx;
}

async function ready(rpc, plan) {
  const tx = Transaction.from(plan.fundingUnsigned);
  const [balance, latest, pending, sponsorNonce, sponsorPending, code, available, price] = await Promise.all([
    rpc('eth_getBalance',[owner,'latest']),rpc('eth_getTransactionCount',[owner,'latest']),rpc('eth_getTransactionCount',[owner,'pending']),
    rpc('eth_getTransactionCount',[plan.sponsor,'latest']),rpc('eth_getTransactionCount',[plan.sponsor,'pending']),
    rpc('eth_getCode',[plan.sponsor,'latest']),rpc('eth_getBalance',[plan.sponsor,'latest']),rpc('eth_gasPrice'),
  ]);
  must(Number(latest) === tx.nonce && Number(pending) === tx.nonce,'Main-wallet nonce changed. Refresh the unsigned review.');
  must(BigInt(sponsorNonce) === 0n && BigInt(sponsorPending) === 0n && BigInt(available) === 0n && code === '0x','This sponsor already has activity. Reconcile the recorded funding.');
  must(BigInt(price) <= tx.maxFeePerGas,'Price exceeds the reviewed cap. Refresh the unsigned review.');
  must(BigInt(balance) >= BigInt(plan.totalMaxWei),'Current balance is below the reviewed maximum.');
}
module.exports = { owner, chainId, chainDir, reviewPath, manifestPath, sourceHash, config, json, read, saveOnce, wallets, rpcProvider, fixture,
  makePlan, checkPlan, signed, ready, unsigned, must, Q };
