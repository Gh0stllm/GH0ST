'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { ContractFactory, Contract, Interface, JsonRpcProvider, getCreateAddress, keccak256,
  parseUnits, formatEther, toQuantity, Transaction } = require('ethers');
const { accounts, privateDir } = require('./accounts.cjs');
const { compile } = require('./compile.cjs');

const chainId = 46630;
const rpc = 'https://rpc.testnet.chain.robinhood.com';
const unit = parseUnits('1', 12);
const units = [3n, 4n, 5n, 6n];
const originallyPaid = [2n, 2n, 2n, 6n].map(n => n * unit);
const funding = 18n * unit;
const evidenceDir = path.resolve(__dirname, '../evidence');

async function run() {
  const mode = process.argv[2] || 'status';
  if (!['status', 'run'].includes(mode)) throw Error('Use status or run.');
  const provider = new JsonRpcProvider(rpc, undefined, { batchMaxCount: 1, cacheTimeout: -1 });
  try {
    if (BigInt(await provider.send('eth_chainId', [])) !== BigInt(chainId)) throw Error('Unexpected network.');
    const { sponsor, workers } = accounts();
    const balance = await provider.getBalance(sponsor.address);
    const gasPrice = BigInt(await provider.send('eth_gasPrice', []));
    console.log(JSON.stringify({ chainId, sponsor: sponsor.address, availableTestEth: formatEther(balance), gasPriceWei: String(gasPrice) }));
    if (mode === 'status') return;
    const { abi, bytecode } = compile();
    const addresses = workers.map(w => w.address);
    const factory = new ContractFactory(abi, bytecode);
    const deployRequest = await factory.getDeployTransaction(addresses, units, originallyPaid, unit, { value: funding });
    const iface = new Interface(abi);

    // Persist the signed transaction before submitting. After interruption only its identical bytes can be resent.
    async function transact(stage, request, expectedStatus, fixedGas = null) {
      const intentPath = path.join(privateDir, stage + '.signed');
      if (!fs.existsSync(intentPath)) {
        if (gasPrice <= 0n || gasPrice > parseUnits('0.1', 'gwei')) throw Error('Testnet fee quote outside the demo range.');
        const estimate = fixedGas || await provider.estimateGas({ ...request, from: sponsor.address });
        const gasLimit = estimate * 3n / 2n + 10000n;
        if (gasLimit > 7000000n) throw Error('Estimated gas outside the demo range.');
        const gasBid = gasPrice * 2n;
        if (await provider.getBalance(sponsor.address) < (request.value || 0n) + gasLimit * gasBid) {
          throw Error('The dedicated testnet sponsor needs free test ETH: ' + sponsor.address);
        }
        const nonce = await provider.getTransactionCount(sponsor.address, 'pending');
        const raw = await sponsor.signTransaction({ ...request, nonce, type: 0, chainId, gasLimit, gasPrice: gasBid });
        const temp = intentPath + '.' + process.pid;
        fs.writeFileSync(temp, raw, { mode: 0o600, flag: 'wx' });
        try { fs.linkSync(temp, intentPath); } catch (error) { if (error.code !== 'EEXIST') throw error; }
        finally { fs.unlinkSync(temp); }
      }
      const raw = fs.readFileSync(intentPath, 'utf8');
      const tx = Transaction.from(raw);
      if (tx.chainId !== BigInt(chainId) || tx.from !== sponsor.address || tx.to !== (request.to || null) ||
        tx.data !== request.data || tx.value !== (request.value || 0n)) throw Error('Saved intent differs from the fixture.');
      const hash = keccak256(raw);
      let receipt = await provider.getTransactionReceipt(hash);
      if (!receipt) {
        if (!(await provider.getTransaction(hash))) {
          if (await provider.getTransactionCount(sponsor.address, 'latest') > tx.nonce) throw Error('Nonce occupied; reconcile the saved hash.');
          const returnedHash = await provider.send('eth_sendRawTransaction', [raw]);
          if (returnedHash !== hash) throw Error('Broadcast hash mismatch.');
        }
        receipt = await provider.waitForTransaction(hash, 1, 90000);
      }
      if (!receipt || receipt.status !== expectedStatus || (await provider.getBlock(receipt.blockNumber)).hash !== receipt.blockHash) {
        throw Error(stage + ' has an unexpected or unconfirmed receipt: ' + hash);
      }
      console.log(stage, hash, 'block', receipt.blockNumber, 'status', receipt.status);
      return receipt;
    }

    if (balance === 0n && !fs.existsSync(path.join(privateDir, 'deployment.signed'))) {
      throw Error('Fund only this dedicated testnet sponsor with faucet ETH: ' + sponsor.address);
    }
    const deployment = await transact('deployment', { data: deployRequest.data, value: funding }, 1);
    const contractAddress = deployment.contractAddress;
    const creation = await provider.getTransaction(deployment.hash);
    if (contractAddress !== getCreateAddress({ from: sponsor.address, nonce: creation.nonce })) throw Error('Unexpected deployment address.');
    const signature = await workers[0].signTypedData(
      { name: 'GH0ST Recall', version: '1', chainId, verifyingContract: contractAddress },
      { Appeal: [{ name: 'receiptIndex', type: 'uint8' }] }, { receiptIndex: 0 });
    const call = { to: contractAddress, data: iface.encodeFunctionData('appeal', [0, signature]) };
    const appeal = await transact('appeal', call, 1);
    const recall = new Contract(contractAddress, abi, provider);
    if (!(await recall.settled({ blockTag: appeal.blockNumber }))) throw Error('Appeal did not settle the cohort.');
    let rejected = false;
    try { await provider.send('eth_call', [{ from: sponsor.address, ...call }, toQuantity(appeal.blockNumber)]); }
    catch (error) {
      const supplied = error.info?.error?.data ?? error.data ?? error.error?.data;
      const data = typeof supplied === 'string' ? supplied : supplied?.result ?? supplied?.data;
      rejected = data === iface.getError('AlreadySettled').selector;
    }
    if (!rejected) throw Error('Duplicate simulation did not return AlreadySettled.');
    const manifest = { chainId, contract: contractAddress,
      transactions: { deployment: deployment.hash, appeal: appeal.hash, duplicate: null } };
    fs.mkdirSync(evidenceDir, { recursive: true });
    const manifestPath = path.join(evidenceDir, 'robinhood-testnet-transactions.json');
    function saveManifest() {
      const temp = manifestPath + '.' + process.pid;
      fs.writeFileSync(temp, JSON.stringify(manifest, null, 2) + '\n');
      fs.renameSync(temp, manifestPath);
    }
    if (!fs.existsSync(manifestPath)) saveManifest();
    const duplicate = await transact('duplicate', call, 0, appeal.gasUsed + 100000n);
    manifest.transactions.duplicate = duplicate.hash;
    saveManifest();
  } finally { provider.destroy(); }
}

run().catch(error => { console.error(error.shortMessage || error.message); process.exitCode = 1; });
