'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JsonRpcProvider } = require('ethers');
const mainnet = require('../mainnet.json');
const { verify, checkedTransaction } = require('./verify.cjs');

const project = path.resolve(__dirname, '..');
const manifestPath = path.join(project, 'evidence/robinhood-mainnet-transactions.json');

async function publicProof(provider, manifest, officialRpc) {
  assert.equal(manifest.chainId, mainnet.chainId);
  assert.equal(manifest.contract, mainnet.contract, 'Unexpected Recall contract');
  assert.ok(manifest.transactions?.duplicate, 'Wait for the mined replay before publishing the complete demo');
  const proof = await verify(provider, manifest, { expectedChainId: mainnet.chainId, officialRpc });
  const { tx, receipt, block } = await checkedTransaction(provider, manifest.fundingTransaction, 1);
  const sponsor = proof.transactions.deployment.from;
  assert.equal(sponsor, mainnet.sponsor, 'Unexpected deployment sponsor');
  assert.equal(tx.chainId, BigInt(mainnet.chainId));
  assert.equal(tx.from, mainnet.fundingWallet, 'Unexpected funding wallet');
  assert.equal(tx.to, sponsor, 'Funding did not reach the deploying wallet');
  assert.equal(tx.data, '0x', 'Funding must be a plain ETH transfer');
  assert.equal(proof.transactions.appeal.from, sponsor);
  assert.equal(proof.transactions.duplicate.from, sponsor);
  assert.ok(block.number < proof.transactions.deployment.blockNumber ||
    (block.number === proof.transactions.deployment.blockNumber && receipt.index < proof.transactions.deployment.transactionIndex));
  const stages = Object.values(proof.transactions);
  const sponsorFees = stages.reduce((sum, stage) => sum + stage.feeWei, 0n);
  assert.ok(tx.value >= proof.fundedWei + sponsorFees, 'Funding amount does not cover the verified run');
  const funding = { hash: tx.hash, from: tx.from, to: tx.to, valueWei: tx.value, feeWei: receipt.fee,
    gasUsed: receipt.gasUsed, blockNumber: block.number, blockHash: block.hash,
    explorer: mainnet.explorer + '/tx/' + tx.hash };
  const costs = { totalGasUsed: stages.reduce((sum, item) => sum + item.gasUsed, receipt.gasUsed),
    totalGasFeeWei: receipt.fee + sponsorFees, totalPayWei: proof.fundedWei };
  return { ...proof, funding, costs };
}

function save(file, serialized) {
  const temp = file + '.' + process.pid;
  fs.writeFileSync(temp, serialized + '\n', { flag: 'wx' });
  fs.renameSync(temp, file);
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const endpoint = process.env.RECALL_RPC_URL || mainnet.rpc;
  const provider = new JsonRpcProvider(endpoint, undefined, { batchMaxCount: 1, cacheTimeout: -1 });
  try {
    const proof = await publicProof(provider, manifest, endpoint.replace(/\/$/, '') === mainnet.rpc);
    const serialized = JSON.stringify(proof, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2);
    save(path.join(project, 'evidence/robinhood-mainnet.json'), serialized);
    save(path.join(project, 'site/proof.json'), serialized);
    console.log('Verified four wallet balances and both appeal receipts for', proof.contract);
  } finally { provider.destroy(); }
}

if (require.main === module) main().catch(error => { console.error(error.shortMessage || error.message); process.exitCode = 1; });
