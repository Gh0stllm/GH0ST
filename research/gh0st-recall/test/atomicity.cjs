'use strict';

const assert = require('node:assert/strict');
const { ContractFactory } = require('ethers');
const solc = require('solc');

// A test payee can pause incoming transfers, for example during wallet maintenance.
const source = `pragma solidity ^0.8.24;
contract TestPayee {
    bool public accepting = true;
    function setAccepting(bool value) external { accepting = value; }
    receive() external payable { require(accepting); }
}`;

async function checkAtomicity({
  provider, factory, sponsor, relay, wallets, units, originallyPaid, agreedRate,
  funded, reserve, balance, sign, domain, expectCustomError,
}) {
  const build = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity',
    sources: { 'TestPayee.sol': { content: source } },
    settings: { evmVersion: 'paris', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
  })));
  const payeeArtifact = build.contracts['TestPayee.sol'].TestPayee;
  const payeeFactory = new ContractFactory(payeeArtifact.abi, '0x' + payeeArtifact.evm.bytecode.object, sponsor);
  const payee = await payeeFactory.deploy();
  await payee.waitForDeployment();
  const recipients = [wallets[0], wallets[1], payee.target, wallets[3]];
  const contract = await factory.deploy(recipients, units, originallyPaid, agreedRate, { value: funded });
  await contract.waitForDeployment();
  const pause = await (await payee.setAccepting(false)).wait();
  const authorization = await sign(wallets[0], 0, { ...domain, verifyingContract: contract.target });
  const relayed = contract.connect(relay);
  await expectCustomError(() => relayed.appeal.staticCall(0, authorization), contract.interface, 'PaymentFailed', [2n]);
  const attempt = await relayed.appeal(0, authorization, { gasLimit: 500000 });
  const failed = await provider.waitForTransaction(attempt.hash);
  assert.equal(failed.status, 0);
  assert.equal(failed.logs.length, 0);
  assert.equal(await contract.settled(), false);
  assert.equal(await balance(contract.target, failed.blockNumber), reserve);
  for (const [index, recipient] of recipients.entries()) {
    assert.equal(await balance(recipient, failed.blockNumber), await balance(recipient, pause.blockNumber));
    assert.equal(await contract.corrected(index), 0n);
  }
  const resumed = await (await payee.setAccepting(true)).wait();
  const retry = await (await relayed.appeal(0, authorization, { gasLimit: 500000 })).wait();
  assert.equal(retry.status, 1);
  assert.equal(await contract.settled(), true);
  assert.equal(await balance(contract.target, retry.blockNumber), 0n);
  for (const [index, recipient] of recipients.entries()) {
    const expected = units[index] * agreedRate - originallyPaid[index];
    assert.equal(await balance(recipient, retry.blockNumber) - await balance(recipient, resumed.blockNumber), expected);
    assert.equal(await contract.corrected(index), expected);
  }
  return { reason: 'PaymentFailed(2)', failedReceiptStatus: failed.status, retryReceiptStatus: retry.status };
}

module.exports = { checkAtomicity };
