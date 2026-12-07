'use strict';

const assert = require('node:assert/strict');
const ganache = require('ganache');
const {
  BrowserProvider, ContractFactory, TypedDataEncoder, formatUnits, getAddress, keccak256, toQuantity, verifyTypedData,
} = require('ethers');
const { compile } = require('../scripts/compile.cjs');
const { verify } = require('../scripts/verify.cjs');
const { checkAtomicity } = require('./atomicity.cjs');

const chainId = 31337;
const agreedRate = 10n ** 12n;
const units = [3n, 4n, 5n, 6n];
const originallyPaid = [2n, 2n, 2n, 6n].map(value => value * agreedRate);
const earned = units.map(count => count * agreedRate);
const shortfalls = earned.map((amount, index) => amount - originallyPaid[index]);
const sum = amounts => amounts.reduce((total, amount) => total + amount, 0n);
const appealTypes = { Appeal: [{ name: 'receiptIndex', type: 'uint8' }] };

function decodedEvents(contract, receipt) {
  return receipt.logs.map(log => {
    assert.equal(log.address, contract.target);
    const event = contract.interface.parseLog(log);
    assert.ok(event);
    const args = Object.fromEntries(event.fragment.inputs.map((input, i) => [input.name, event.args[i]]));
    return { logIndex: log.index, name: event.name, ...args };
  });
}

function receiptEvidence(receipt, events) {
  return {
    transactionHash: receipt.hash,
    blockHash: receipt.blockHash,
    blockNumber: receipt.blockNumber,
    status: receipt.status,
    sender: receipt.from,
    gasUsed: receipt.gasUsed,
    effectiveGasPriceWei: receipt.gasPrice,
    feeWei: receipt.fee,
    events,
  };
}

async function expectCustomError(action, iface, expected, args) {
  await assert.rejects(action, error => {
    assert.equal(error.code, 'CALL_EXCEPTION');
    const decoded = iface.parseError(error.data);
    assert.equal(decoded?.name, expected);
    if (args) assert.deepEqual(Array.from(decoded.args), args);
    return true;
  });
  return expected;
}

async function run() {
  const local = ganache.provider({
    chain: { chainId, networkId: chainId, hardfork: 'shanghai', time: new Date('2026-01-01T00:00:00Z') },
    miner: { timestampIncrement: 1 },
    wallet: { deterministic: true, totalAccounts: 6 },
    logging: { quiet: true },
  });
  const provider = new BrowserProvider(local, undefined, { cacheTimeout: -1 });
  const rpc = (method, params) => local.request({ method, params });
  try {
    assert.equal((await provider.getNetwork()).chainId, BigInt(chainId));
    const [sponsor, relay] = await Promise.all([0, 1].map(i => provider.getSigner(i)));
    const wallets = (await rpc('eth_accounts', [])).slice(2).map(getAddress);
    assert.equal(new Set([sponsor.address, relay.address, ...wallets]).size, 6);
    const balance = async (address, block) => BigInt(await rpc('eth_getBalance', [address, toQuantity(block)]));
    const balances = block => Promise.all(wallets.map(address => balance(address, block)));
    const nonce = async (address, block) => BigInt(await rpc('eth_getTransactionCount', [address, toQuantity(block)]));
    const genesisBalances = await balances(0);

    const artifact = compile();
    const factory = new ContractFactory(artifact.abi, artifact.bytecode, sponsor);
    const funded = sum(earned);
    const reserve = sum(shortfalls);
    const fixture = [wallets, units, originallyPaid, agreedRate];
    const invalidFunding = await factory.getDeployTransaction(...fixture, { value: funded - 1n });
    const fundingCheck = await expectCustomError(
      () => provider.call({ ...invalidFunding, from: sponsor.address }), factory.interface,
      'IncorrectFunding', [funded, funded - 1n],
    );

    const contract = await factory.deploy(...fixture, { value: funded });
    const deployment = await contract.deploymentTransaction().wait();
    assert.equal(deployment.status, 1);
    const originalLogs = decodedEvents(contract, deployment);
    assert.deepEqual(originalLogs, wallets.map((wallet, i) => ({
      logIndex: i, name: 'OriginalPaid', receiptIndex: BigInt(i), wallet, amount: originallyPaid[i],
    })));
    const afterOriginal = await balances(deployment.blockNumber);
    assert.deepEqual(afterOriginal.map((amount, i) => amount - genesisBalances[i]), originallyPaid);
    assert.equal(await balance(contract.target, deployment.blockNumber), reserve);
    assert.equal(await contract.agreedRate(), agreedRate);
    assert.equal(await contract.totalRestitution(), reserve);
    assert.equal(await contract.settled(), false);
    for (const [i, wallet] of wallets.entries()) {
      assert.equal(await contract.wallets(i), wallet);
      assert.equal(await contract.units(i), units[i]);
      assert.equal(await contract.originallyPaid(i), originallyPaid[i]);
      assert.equal(await contract.shortfall(i), shortfalls[i]);
      assert.equal(await contract.corrected(i), 0n);
    }

    const domain = { name: 'GH0ST Recall', version: '1', chainId, verifyingContract: contract.target };
    const sign = (wallet, index, signingDomain = domain) => rpc('eth_signTypedData_v4', [
      wallet, TypedDataEncoder.getPayload(signingDomain, appealTypes, { receiptIndex: index }),
    ]);
    const signedAppeal = await sign(wallets[0], 0);
    const digest = TypedDataEncoder.hash(domain, appealTypes, { receiptIndex: 0 });
    assert.equal(await contract.appealDigest(0), digest);
    const recovered = verifyTypedData(domain, appealTypes, { receiptIndex: 0 }, signedAppeal);
    assert.equal(recovered, wallets[0]);
    const relayed = contract.connect(relay);
    const checkAppeal = (index, signature, reason) => expectCustomError(
      () => relayed.appeal.staticCall(index, signature), contract.interface, reason,
    );
    const rejectionChecks = {
      insufficientFunding: fundingCheck,
      wrongSigner: await checkAppeal(0, await sign(wallets[1], 0), 'InvalidSignature'),
      wrongReceipt: await checkAppeal(1, signedAppeal, 'InvalidSignature'),
      wrongChain: await checkAppeal(0, await sign(wallets[0], 0, { ...domain, chainId: chainId + 1 }), 'InvalidSignature'),
      wrongContract: await checkAppeal(0, await sign(wallets[0], 0, { ...domain, verifyingContract: sponsor.address }), 'InvalidSignature'),
      malformedSignature: await checkAppeal(0, '0x', 'InvalidSignature'),
      indexOutOfBounds: await checkAppeal(4, signedAppeal, 'InvalidReceipt'),
      fullyPaidReceipt: await checkAppeal(3, await sign(wallets[3], 3), 'NoShortfall'),
    };

    const appeal = await (await relayed.appeal(0, signedAppeal)).wait();
    assert.equal(appeal.status, 1);
    assert.equal(appeal.from, relay.address);
    const appealLogs = decodedEvents(contract, appeal);
    assert.deepEqual(appealLogs, [
      { logIndex: 0, name: 'AppealAccepted', receiptIndex: 0n, appellant: wallets[0] },
      ...wallets.slice(0, 3).map((wallet, i) => ({
        logIndex: i + 1, name: 'RestitutionPaid', receiptIndex: BigInt(i), wallet, amount: shortfalls[i],
      })),
      { logIndex: 4, name: 'RecallSettled', total: reserve },
    ]);
    const afterAppeal = await balances(appeal.blockNumber);
    assert.deepEqual(afterAppeal.map((amount, i) => amount - afterOriginal[i]), shortfalls);
    assert.deepEqual(afterAppeal.map((amount, i) => amount - genesisBalances[i]), earned);
    assert.equal(await balance(contract.target, appeal.blockNumber), 0n);
    assert.equal(
      await balance(relay.address, deployment.blockNumber) - await balance(relay.address, appeal.blockNumber),
      appeal.fee,
    );
    assert.equal(await contract.settled(), true);
    for (const [i, amount] of shortfalls.entries()) {
      assert.equal(await contract.corrected(i), amount);
      assert.equal(await contract.shortfall(i), amount);
    }

    rejectionChecks.duplicate = await checkAppeal(0, signedAppeal, 'AlreadySettled');
    // Set a gas limit so this known revert is mined and can be checked in a receipt.
    const duplicateTx = await relayed.appeal(0, signedAppeal, { gasLimit: 150000 });
    const duplicate = await provider.waitForTransaction(duplicateTx.hash);
    assert.equal(duplicate.status, 0);
    assert.equal(duplicate.logs.length, 0);
    const afterDuplicate = await balances(duplicate.blockNumber);
    assert.deepEqual(afterDuplicate, afterAppeal);
    assert.equal(await balance(contract.target, duplicate.blockNumber), 0n);
    assert.equal(await contract.settled(), true);
    assert.equal(
      await balance(relay.address, appeal.blockNumber) - await balance(relay.address, duplicate.blockNumber),
      duplicate.fee,
    );
    const walletNonces = await Promise.all(wallets.map(wallet => nonce(wallet, duplicate.blockNumber)));
    assert.deepEqual(walletNonces, [0n, 0n, 0n, 0n]);

    // Start with the three hashes alone, as a reviewer would through a read-only RPC.
    const manifest = {
      chainId, contract: contract.target,
      transactions: { deployment: deployment.hash, appeal: appeal.hash, duplicate: duplicate.hash },
    };
    const verified = await verify(provider, manifest, { expectedChainId: chainId });
    assert.equal(verified.appealAuthorization.signer, recovered);
    assert.deepEqual(verified.recipients.map(row => row.appealBalanceDeltaWei), shortfalls);
    assert.equal(verified.transactions.duplicate.status, 0);

    const paymentFailure = await checkAtomicity({
      provider, factory, sponsor, relay, wallets, units, originallyPaid, agreedRate,
      funded, reserve, balance, sign, domain, expectCustomError,
    });
    return {
      evidenceClass: 'local_evm_rehearsal', environment: 'Ganache in-memory EVM', chainId,
      verifiedBy: 'scripts/verify.cjs', transactionManifest: manifest,
      compiler: artifact.compilerVersion, sourceSHA256: artifact.sourceSHA256,
      contract: contract.target, deployedCodeHash: keccak256(await provider.getCode(contract.target)),
      sponsor: sponsor.address, relayer: relay.address,
      appealAuthorization: { domain, types: appealTypes, receiptIndex: 0, digest, signature: signedAppeal, recoveredSigner: recovered },
      agreedRateWei: agreedRate, fundedWei: funded, totalOriginallyPaidWei: sum(originallyPaid),
      totalRestitutionWei: reserve, contractBalanceAfterOriginalWei: reserve, contractBalanceAfterAppealWei: 0n,
      transactions: {
        originalPayments: receiptEvidence(deployment, originalLogs),
        appeal: receiptEvidence(appeal, appealLogs),
        duplicateAppeal: receiptEvidence(duplicate, []),
      },
      recipients: wallets.map((wallet, i) => ({
        label: 'ABCD'[i], wallet, units: units[i], originallyPaidWei: originallyPaid[i], earnedWei: earned[i],
        beforeOriginalWei: genesisBalances[i], afterOriginalWei: afterOriginal[i],
        afterAppealWei: afterAppeal[i], afterDuplicateWei: afterDuplicate[i],
        appealBalanceDeltaWei: afterAppeal[i] - afterOriginal[i], walletTransactions: walletNonces[i],
      })),
      simulatedRejectionReasons: rejectionChecks,
      separatePaymentFailureRegression: paymentFailure,
    };
  } finally {
    provider.destroy();
    await local.disconnect();
  }
}

function printSummary(result) {
  console.log(`GH0ST Recall | ${result.environment} | local chain ${result.chainId}`);
  console.log('Pay received above genesis, in microETH (1 microETH = 0.000001 ETH)');
  const headings = ['Before appeal', 'Correction', 'After appeal', 'Replay delta'];
  console.log(['Wallet', ...headings].join('  '));
  for (const row of result.recipients) {
    const amounts = [
      row.afterOriginalWei - row.beforeOriginalWei,
      row.afterAppealWei - row.afterOriginalWei,
      row.afterAppealWei - row.beforeOriginalWei,
      row.afterDuplicateWei - row.afterAppealWei,
    ];
    const cells = amounts.map((wei, i) => formatUnits(wei, 12).replace(/\.0$/, '').padStart(headings[i].length));
    console.log([row.label.padEnd(6), ...cells].join('  '));
  }
  for (const [label, receipt] of [
    ['Original payments', result.transactions.originalPayments],
    ['Appeal', result.transactions.appeal],
    ['Replay', result.transactions.duplicateAppeal],
  ]) {
    const outcome = receipt.status === 1 ? 'succeeded' : 'reverted';
    console.log(`${label}: ${outcome}, block ${receipt.blockNumber}, ${receipt.events.length} logs, tx ${receipt.transactionHash}`);
  }
}

run().then(result => {
  if (process.argv.includes('--summary')) {
    printSummary(result);
  } else {
    console.log(JSON.stringify(result, (_key, value) => typeof value === 'bigint' ? value.toString() : value, 2));
  }
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
