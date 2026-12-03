import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import {
  Wallet, TypedDataEncoder, getBytes, hexlify, keccak256, toUtf8Bytes, toBeHex,
  concat, ZeroAddress, ZeroHash, Interface,
} from 'ethers';
import { compile, root } from '../scripts/compile.mjs';
import { signPayment, domain, paymentTypes, verifyPQ } from '../scripts/signing.mjs';
import { localEvm, deploy, artifact, balance, now, revertData } from './local.mjs';

const build = compile();
const report = {
  kind: 'isolated-local-EVM-research', publicTransactions: 0,
  generatedAt: new Date().toISOString(), compiler: build.compiler, sourceSha256: build.sourceSha256,
  node: process.version, signingLibrary: '@noble/post-quantum@0.7.1',
  gasModel: 'Shanghai Ganache, 32 million block gas; ordinary EVM execution, not Nitro fee or Stylus simulation',
  tests: [], benchmarks: {}, chainScenarios: [],
};
const start = performance.now();
function record(name, details = {}) { report.tests.push({ name, status: 'passed', ...details }); console.log(`PASS ${name}`); }
function mutate(hex, offset) { const b = getBytes(hex); b[offset] ^= 1; return hexlify(b); }
const seed = createHash('sha512').update('GH0ST Guard PUBLIC LOCAL TEST KEY - NEVER FUND').digest().subarray(0, 48);
const t0 = performance.now();
const keys = slh.keygen(seed);
report.benchmarks.localKeygenMs = Math.round(performance.now() - t0);
const pqPublicKey = hexlify(keys.publicKey);
const owner = new Wallet(keccak256(toUtf8Bytes('GH0ST Guard PUBLIC LOCAL ECDSA TEST KEY - NEVER FUND')));
const stranger = new Wallet(keccak256(toUtf8Bytes('GH0ST Guard WRONG PUBLIC LOCAL ECDSA TEST KEY')));
const env = await localEvm();
let second;
try {
  const verifierDeploy = await deploy(build, 'SlhDsaSha2128s', env.sponsor);
  const verifier = verifierDeploy.contract;
  const reject = (await deploy(build, 'RejectingReceiver', env.sponsor)).contract;
  const reentrant = (await deploy(build, 'ReentrantReceiver', env.sponsor)).contract;
  const recipient = await (await env.provider.getSigner(1)).getAddress();
  const alternate = await (await env.provider.getSigner(2)).getAddress();
  const disallowed = await (await env.provider.getSigner(3)).getAddress();
  const recipients = [recipient, alternate, await reject.getAddress(), await reentrant.getAddress()];
  const guardArgs = [owner.address, pqPublicKey, await verifier.getAddress(), recipients, 1000n, 1500n];
  const vaultDeploy = await deploy(build, 'GhostGuard', env.sponsor, guardArgs);
  const guard = vaultDeploy.contract;
  const vault = await guard.getAddress();
  const verifierRuntimeHash = keccak256(await env.provider.getCode(await verifier.getAddress()));
  const vaultRuntimeHash = keccak256(await env.provider.getCode(vault));
  assert.equal(await guard.verifierCodeHash(), verifierRuntimeHash);
  assert.equal(verifierRuntimeHash, keccak256('0x' + artifact(build, 'SlhDsaSha2128s').evm.deployedBytecode.object));
  record('vault pins exact compiled direct verifier runtime hash');
  const gasLimit = 8_000_000;
  const guardInterface = new Interface(artifact(build, 'GhostGuard').abi);
  const initialFund = 100_000n;
  await (await env.sponsor.sendTransaction({ to: vault, value: initialFund })).wait();
  record('local deployment and deposit', { chainId: env.chainId });

  async function payment(overrides = {}, target = guard) {
    return { recipient, amount: 500n, nonce: await target.nextNonce(), expiry: (await now(env.rpc)) + 3600n, ...overrides };
  }
  async function signed(p, options = {}) {
    const began = performance.now();
    const signatures = await signPayment({ wallet: owner, pqSecretKey: keys.secretKey, chainId: env.chainId, vault, payment: p, deterministic: true, ...options });
    assert.equal(verifyPQ({ ...signatures, pqPublicKey }), true);
    report.benchmarks.localSignMs ??= [];
    report.benchmarks.localSignMs.push(Math.round(performance.now() - began));
    return signatures;
  }
  async function expectError(name, p, s, expected, contract = guard) {
    await assert.rejects(
      contract.execute.staticCall(p, s.ecdsaSignature, s.pqSignature, { gasLimit }),
      error => { assert.equal(revertData(error)?.slice(0, 10), guardInterface.getError(expected).selector, error.shortMessage || error.message); return true; },
    );
    record(name, { error: expected });
  }
  async function revertedTransaction(name, p, s) {
    const n = await guard.nextNonce();
    const day = (await now(env.rpc)) / 86400n;
    const spent = await guard.dailySpent(day);
    const funds = await balance(env.rpc, vault);
    const receiverFunds = await balance(env.rpc, p.recipient);
    const tx = await guard.execute(p, s.ecdsaSignature, s.pqSignature, { gasLimit });
    let receipt;
    try { await tx.wait(); assert.fail('Expected mined revert'); } catch (error) { receipt = error.receipt; assert.equal(receipt?.status, 0); }
    assert.equal(await guard.nextNonce(), n);
    assert.equal(await guard.dailySpent(day), spent);
    assert.equal(await balance(env.rpc, vault), funds);
    assert.equal(await balance(env.rpc, p.recipient), receiverFunds);
    record(name, { minedLocally: true, gasUsed: receipt.gasUsed.toString(), stateRolledBack: true });
  }
  async function execute(name, p, s, contract = guard) {
    const address = await contract.getAddress();
    const before = await balance(env.rpc, p.recipient);
    const vaultBefore = await balance(env.rpc, address);
    const day = (await now(env.rpc)) / 86400n;
    const spentBefore = await contract.dailySpent(day);
    const n = await contract.nextNonce();
    const began = performance.now();
    const tx = await contract.execute(p, s.ecdsaSignature, s.pqSignature, { gasLimit });
    const receipt = await tx.wait();
    assert.equal(receipt.status, 1);
    assert.equal(await balance(env.rpc, p.recipient), before + p.amount);
    assert.equal(await balance(env.rpc, address), vaultBefore - p.amount);
    assert.equal(await contract.nextNonce(), n + 1n);
    assert.equal(await contract.dailySpent(day), spentBefore + p.amount);
    const event = receipt.logs.map(log => { try { return guardInterface.parseLog(log); } catch { return undefined; } }).find(log => log?.name === 'PaymentExecuted');
    assert.ok(event);
    assert.equal(event.args.sponsor, await env.sponsor.getAddress());
    record(name, { gasUsed: receipt.gasUsed.toString(), calldataBytes: getBytes(tx.data).length, localWallMs: Math.round(performance.now() - began) });
    return { receipt, tx };
  }

  const p0 = await payment();
  const s0 = await signed(p0);
  assert.equal(await guard.actionDigest(p0), s0.digest);
  assert.equal(await guard.domainSeparator(), TypedDataEncoder.hashDomain(domain(env.chainId, vault)));
  record('ECDSA and PQ signer agree with on-chain EIP-712 digest');
  const verificationGas = await verifier.verify.estimateGas(s0.digest, s0.pqSignature, pqPublicKey);
  assert.equal(await verifier.verify(s0.digest, s0.pqSignature, pqPublicKey, { gasLimit }), true);
  record('independent noble signature accepted by real Solidity SLH-DSA verifier');
  const verificationTx = await env.sponsor.sendTransaction({
    to: await verifier.getAddress(),
    data: verifier.interface.encodeFunctionData('verify', [s0.digest, s0.pqSignature, pqPublicKey]),
    gasLimit,
  });
  const verificationReceipt = await verificationTx.wait();
  assert.equal(verificationReceipt.status, 1);
  record('standalone verification mined locally for actual gas measurement', { gasUsed: verificationReceipt.gasUsed.toString() });
  report.benchmarks.verifier = {
    deploymentGas: verifierDeploy.receipt.gasUsed.toString(), runtimeBytes: verifierDeploy.runtimeBytes,
    deployedRuntimeKeccak256: verifierRuntimeHash,
    callTransactionGasEstimate: verificationGas.toString(), actualCallTransactionGas: verificationReceipt.gasUsed.toString(),
    signatureBytes: getBytes(s0.pqSignature).length,
    publicKeyBytes: getBytes(pqPublicKey).length,
  };
  report.benchmarks.vault = { deploymentGas: vaultDeploy.receipt.gasUsed.toString(), runtimeBytes: vaultDeploy.runtimeBytes, deployedRuntimeKeccak256: vaultRuntimeHash };
  for (const offset of [0, 16, 207, 2927, 2928, 3500, 7855]) {
    assert.equal(await verifier.verify(s0.digest, mutate(s0.pqSignature, offset), pqPublicKey, { gasLimit }), false);
    record(`SLH-DSA signature mutation rejected at byte ${offset}`);
  }
  assert.equal(await verifier.verify(mutate(s0.digest, 0), s0.pqSignature, pqPublicKey, { gasLimit }), false);
  record('SLH-DSA altered message rejected');
  for (const offset of [0, 31]) {
    assert.equal(await verifier.verify(s0.digest, s0.pqSignature, mutate(pqPublicKey, offset), { gasLimit }), false);
    record(`SLH-DSA altered public key rejected at byte ${offset}`);
  }
  for (const sig of ['0x', hexlify(getBytes(s0.pqSignature).slice(0, -1)), s0.pqSignature + '00']) {
    assert.equal(await verifier.verify(s0.digest, sig, pqPublicKey, { gasLimit }), false);
    record(`SLH-DSA malformed signature length ${getBytes(sig).length} rejected`);
  }
  for (let i = 0; i < 4; i++) {
    const independentSeed = createHash('sha512').update(`GH0ST Guard differential test ${i}`).digest().subarray(0, 48);
    const independentKeys = slh.keygen(independentSeed);
    const message = keccak256(toUtf8Bytes(`independent fixed-length message ${i}`));
    const signature = hexlify(slh.sign(getBytes(message), independentKeys.secretKey, { extraEntropy: false }));
    assert.equal(slh.verify(getBytes(signature), getBytes(message), independentKeys.publicKey), true);
    assert.equal(await verifier.verify(message, signature, independentKeys.publicKey, { gasLimit }), true);
    const broken = mutate(signature, 16 + i * 704);
    assert.equal(slh.verify(getBytes(broken), getBytes(message), independentKeys.publicKey), false);
    assert.equal(await verifier.verify(message, broken, independentKeys.publicKey, { gasLimit }), false);
    independentKeys.secretKey.fill(0);
    record(`independent key/message differential valid-and-invalid pair ${i}`);
  }
  await expectError('zero amount rejected', { ...p0, amount: 0n }, s0, 'InvalidAmount');
  await expectError('recipient outside allowlist rejected', { ...p0, recipient: disallowed }, s0, 'InvalidRecipient');
  await expectError('nonce out of sequence rejected', { ...p0, nonce: 1n }, s0, 'IncorrectNonce');
  await expectError('expired payment rejected', { ...p0, expiry: (await now(env.rpc)) - 1n }, s0, 'ExpiredPayment');
  await expectError('per-payment cap enforced', { ...p0, amount: 1001n }, s0, 'TransactionCapExceeded');
  await expectError('altered permitted recipient rejected', { ...p0, recipient: alternate }, s0, 'InvalidECDSASignature');
  await expectError('altered amount rejected', { ...p0, amount: 501n }, s0, 'InvalidECDSASignature');
  await expectError('altered expiry rejected', { ...p0, expiry: p0.expiry + 1n }, s0, 'InvalidECDSASignature');
  await expectError('ECDSA alone cannot execute', p0, { ...s0, pqSignature: '0x' }, 'InvalidPQSignature');
  await expectError('PQ alone cannot execute', p0, { ...s0, ecdsaSignature: '0x' }, 'InvalidECDSASignature');
  const wrongECDSA = await stranger.signTypedData(domain(env.chainId, vault), paymentTypes, p0);
  await expectError('wrong ECDSA signer rejected', p0, { ...s0, ecdsaSignature: wrongECDSA }, 'InvalidECDSASignature');
  for (const length of [64, 66]) {
    const sig = length === 64 ? hexlify(getBytes(s0.ecdsaSignature).slice(0, 64)) : s0.ecdsaSignature + '00';
    await expectError(`malformed ECDSA signature length ${length} rejected`, p0, { ...s0, ecdsaSignature: sig }, 'InvalidECDSASignature');
  }
  const parts = getBytes(s0.ecdsaSignature);
  const order = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  const highS = concat([parts.slice(0, 32), toBeHex(order - BigInt(hexlify(parts.slice(32, 64))), 32), new Uint8Array([parts[64] === 27 ? 28 : 27])]);
  await expectError('malleable high-s ECDSA rejected', p0, { ...s0, ecdsaSignature: highS }, 'InvalidECDSASignature');
  const invalidV = new Uint8Array(parts); invalidV[64] = 0;
  await expectError('noncanonical ECDSA v rejected', p0, { ...s0, ecdsaSignature: hexlify(invalidV) }, 'InvalidECDSASignature');
  const wrongChain = await signed(p0, { chainId: 4663 });
  await expectError('Robinhood authorisation rejected on local GL3 chain ID', p0, wrongChain, 'InvalidECDSASignature');
  const wrongVault = await signed(p0, { vault: disallowed });
  await expectError('authorisation for another vault rejected', p0, wrongVault, 'InvalidECDSASignature');
  const badPQ = { ...s0, pqSignature: mutate(s0.pqSignature, 7855) };
  await expectError('valid ECDSA cannot override invalid PQ signature', p0, badPQ, 'InvalidPQSignature');
  await revertedTransaction('invalid PQ mined locally without changing vault state', p0, badPQ);
  const paid = await execute('hybrid payment executes once with independent gas sponsor', p0, s0);
  report.benchmarks.vault.firstPaymentGas = paid.receipt.gasUsed.toString();
  report.benchmarks.vault.paymentCalldataBytes = getBytes(paid.tx.data).length;
  assert.ok(paid.receipt.gasUsed < 32_000_000n);
  record('measured payment execution below verified 32M GL3 execution ceiling');
  await expectError('identical authorisation replay rejected', p0, s0, 'IncorrectNonce');
  await revertedTransaction('duplicate replay mined locally without another payment', p0, s0);

  const failedPayment = await payment({ recipient: await reject.getAddress(), amount: 100n });
  const failedSignatures = await signed(failedPayment);
  await expectError('rejecting recipient transfer fails atomically', failedPayment, failedSignatures, 'TransferFailed');
  await revertedTransaction('recipient failure rolls back nonce, budget and balances', failedPayment, failedSignatures);

  const reentryPayment = await payment({ recipient: await reentrant.getAddress(), amount: 100n });
  const reentrySignatures = await signed(reentryPayment);
  await (await reentrant.configure(vault, guard.interface.encodeFunctionData('execute', [reentryPayment, reentrySignatures.ecdsaSignature, reentrySignatures.pqSignature]))).wait();
  await execute('permitted contract recipient receives a payment', reentryPayment, reentrySignatures);
  assert.equal(await reentrant.attempted(), true);
  assert.equal(await reentrant.reentrySucceeded(), false);
  assert.equal(await reentrant.reentryError(), guardInterface.getError('Reentrancy').selector);
  record('recipient callback cannot reenter vault execution');

  const capPayment = await payment({ amount: 900n });
  await execute('payment reaching exact daily cap succeeds', capPayment, await signed(capPayment));
  assert.equal(await guard.dailySpent((await now(env.rpc)) / 86400n), 1500n);
  const overDaily = await payment({ amount: 1n });
  await expectError('cumulative daily cap enforced', overDaily, s0, 'DailyCapExceeded');
  await revertedTransaction('exhausted daily budget cannot pay again', overDaily, s0);
  await env.rpc.request({ method: 'evm_increaseTime', params: [86400] });
  await env.rpc.request({ method: 'evm_mine', params: [] });
  const nextDayPayment = await payment({ amount: 1000n, expiry: await now(env.rpc) });
  await execute('new UTC-day budget and inclusive expiry boundary work', nextDayPayment, await signed(nextDayPayment));
  const oldDay = ((await now(env.rpc)) / 86400n) - 1n;
  assert.equal(await guard.dailySpent(oldDay), 1500n);
  record('previous day accounting preserved');

  const smallVault = (await deploy(build, 'GhostGuard', env.sponsor, guardArgs)).contract;
  await (await env.sponsor.sendTransaction({ to: await smallVault.getAddress(), value: 1n })).wait();
  await expectError('insufficient vault balance rejected', await payment({ amount: 2n }, smallVault), s0, 'InsufficientBalance', smallVault);
  const configCases = [
    ['zero ECDSA owner', [ZeroAddress, ...guardArgs.slice(1)]],
    ['zero PQ key', [owner.address, ZeroHash, ...guardArgs.slice(2)]],
    ['verifier without code', [owner.address, pqPublicKey, disallowed, ...guardArgs.slice(3)]],
    ['empty recipient list', [owner.address, pqPublicKey, guardArgs[2], [], 1000n, 1500n]],
    ['duplicate recipient', [owner.address, pqPublicKey, guardArgs[2], [recipient, recipient], 1000n, 1500n]],
    ['zero recipient', [owner.address, pqPublicKey, guardArgs[2], [ZeroAddress], 1000n, 1500n]],
    ['zero transaction cap', [...guardArgs.slice(0, 4), 0n, 1500n]],
    ['daily cap below payment cap', [...guardArgs.slice(0, 4), 1000n, 999n]],
  ];
  for (const [label, args] of configCases) {
    const a = artifact(build, 'GhostGuard');
    const { ContractFactory } = await import('ethers');
    const req = await new ContractFactory(a.abi, a.evm.bytecode.object, env.sponsor).getDeployTransaction(...args);
    await assert.rejects(env.provider.call({ ...req, gasLimit: 10_000_000 }));
    record(`invalid constructor configuration rejected: ${label}`);
  }
  assert.equal(guard.interface.fragments.some(x => x.type === 'function' && /upgrade|withdraw|recover|rotate|approve|delegate|setPolicy/i.test(x.name)), false);
  record('vault ABI exposes no administrator, recovery or arbitrary-call bypass');

  // A second independent in-process chain uses Robinhood's ID. This is not a live fork.
  second = await localEvm(4663);
  const verifier2 = (await deploy(build, 'SlhDsaSha2128s', second.sponsor)).contract;
  const recipient2 = await (await second.provider.getSigner(1)).getAddress();
  const guard2 = (await deploy(build, 'GhostGuard', second.sponsor, [owner.address, pqPublicKey, await verifier2.getAddress(), [recipient2], 1000n, 1500n])).contract;
  const vault2 = await guard2.getAddress();
  await (await second.sponsor.sendTransaction({ to: vault2, value: 100_000n })).wait();
  const rhPayment = { recipient: recipient2, amount: 500n, nonce: 0n, expiry: (await now(second.rpc)) + 3600n };
  const rhSig = await signPayment({ wallet: owner, pqSecretKey: keys.secretKey, chainId: 4663, vault: vault2, payment: rhPayment, deterministic: true });
  assert.equal(await guard2.actionDigest(rhPayment), rhSig.digest);
  const beforeRH = await balance(second.rpc, recipient2);
  const rhTx = await guard2.execute(rhPayment, rhSig.ecdsaSignature, rhSig.pqSignature, { gasLimit });
  const rhReceipt = await rhTx.wait();
  assert.equal(rhReceipt.status, 1);
  assert.equal(await balance(second.rpc, recipient2), beforeRH + 500n);
  record('same implementation executes with local Robinhood chain ID', { chainId: 4663, gasUsed: rhReceipt.gasUsed.toString() });
  const crossSig = await signPayment({ wallet: owner, pqSecretKey: keys.secretKey, chainId: 4663001, vault: vault2, payment: { ...rhPayment, nonce: 1n }, deterministic: true });
  await expectError('GL3 authorisation rejected on local Robinhood chain ID', { ...rhPayment, nonce: 1n }, crossSig, 'InvalidECDSASignature', guard2);
  const wrongChainPQ = await signPayment({ wallet: owner, pqSecretKey: keys.secretKey, chainId: 4663, vault, payment: await payment(), deterministic: true });
  const correctChainSignature = await signed(await payment());
  await expectError('PQ signature independently binds chain even with correct local ECDSA', await payment(), { ...correctChainSignature, pqSignature: wrongChainPQ.pqSignature }, 'InvalidPQSignature');
  report.chainScenarios = [{ chainId: 4663001, environment: 'isolated local EVM' }, { chainId: 4663, environment: 'isolated local EVM' }];
  report.status = 'passed';
  report.passed = report.tests.length;
  report.elapsedSeconds = Math.round((performance.now() - start) / 1000);
  fs.writeFileSync(path.join(root, 'reports/local-tests.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, passed: report.passed, seconds: report.elapsedSeconds, benchmarks: report.benchmarks, report: 'reports/local-tests.json' }, null, 2));
} finally {
  keys.secretKey.fill(0);
  if (second) await second.close();
  await env.close();
}
