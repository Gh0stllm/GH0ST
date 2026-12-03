import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Transaction, getCreateAddress, getAddress, keccak256, zeroPadValue, toQuantity, formatEther } from 'ethers';

export const owner = getAddress('0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6');
export const chainId = 4663;
export const buildHash = '0xc43a27951d498abb65e3ef4cd623c9796863b1b6a1cb7853e1deef8573b625d1';
const verifierCodeHash = '0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
export const privateDir = fileURLToPath(new URL('../private/guard-release/', import.meta.url));
export const publicRpc = 'https://rpc.mainnet.chain.robinhood.com';

function checkedFile(name) {
  const info = fs.lstatSync(name);
  assert(info.isFile() && info.uid === process.getuid() && !(info.mode & 0o077), 'Private file has unexpected permissions.');
  return fs.readFileSync(name, 'utf8');
}
export function keystore() {
  const name = process.env.GUARD_ENCRYPTED_KEYSTORE || fileURLToPath(new URL('../../../recovered-model/research/v4-hook-1m/experiments/multichain-gpt2/deployments/canary-signer.json', import.meta.url));
  const k = JSON.parse(checkedFile(name)), c = k.crypto || k.Crypto;
  assert(k.version === 3 && getAddress('0x' + k.address.replace(/^0x/, '')) === owner && c?.cipher === 'aes-128-ctr' && /^[a-f\d]{64}$/i.test(c.ciphertext), 'Encrypted wallet identity or format mismatch.');
  return {version:3, address:k.address, id:k.id, crypto:{cipher:c.cipher, cipherparams:c.cipherparams, ciphertext:c.ciphertext, kdf:c.kdf, kdfparams:c.kdfparams, mac:c.mac}};
}
export async function getRpc() {
  const name = fileURLToPath(new URL('../../../recovered-model/research/v4-hook-1m/.env.local', import.meta.url));
  const preferred = process.env.ROBINHOOD_MAINNET_RPC_URL || (fs.existsSync(name) && checkedFile(name).match(/^ROBINHOOD_MAINNET_RPC_URL\s*=\s*(.+)$/m)?.[1].trim().replace(/^['"]|['"]$/g, ''));
  for (const endpoint of new Set([preferred, publicRpc].filter(Boolean))) {
    if (new URL(endpoint).protocol !== 'https:') throw Error('The mainnet endpoint must use HTTPS.');
    let id = 0;
    async function rpc(method, params = []) {
      let res;
      try {
        res = await fetch(endpoint, {method:'POST', redirect:'error', signal:AbortSignal.timeout(20000),
          headers:{'content-type':'application/json'}, body:JSON.stringify({jsonrpc:'2.0', id:++id, method, params})});
      } catch { throw Error('Network request failed for ' + method + '.'); }
      if (!res.ok) throw Error(method + ' returned HTTP ' + res.status);
      const data = await res.json();
      if (data.error || !Object.hasOwn(data, 'result')) throw Error(method + ' failed' + (data.error ? ' (' + data.error.code + ')' : '') + '.');
      return data.result;
    }
    try { if (Number(await rpc('eth_chainId')) === chainId) return rpc; } catch { /* Try the public RPC. */ }
  }
  throw Error('Unable to reach Robinhood mainnet chain 4663.');
}
export function artifacts() {
  const {contracts} = JSON.parse(fs.readFileSync(new URL('../artifacts/compiled.json', import.meta.url)));
  const factory = contracts['contracts/GhostGuardFactory.sol'].GhostGuardFactory.evm;
  const verifier = contracts['contracts/SlhDsaSha2128s.sol'].SlhDsaSha2128s.evm;
  const init = '0x' + factory.bytecode.object;
  assert.equal(keccak256(init), buildHash, 'Factory build differs from release.');
  assert.equal(keccak256('0x' + verifier.deployedBytecode.object), verifierCodeHash, 'Verifier build differs from release.');
  return {init, runtime:factory.deployedBytecode};
}
export function expectedCode(art, nonce) {
  const factory = getCreateAddress({from:owner, nonce});
  const verifier = getCreateAddress({from:factory, nonce:1});
  const bytes = Buffer.from(art.runtime.object, 'hex');
  const keys = Object.values(art.runtime.immutableReferences);
  assert.equal(keys.length, 1, 'Unexpected factory immutable set.');
  for (const {length, start} of keys[0]) {
    assert.equal(length, 32);
    Buffer.from(zeroPadValue(verifier, 32).slice(2), 'hex').copy(bytes, start);
  }
  return {factory, verifier, factoryHash:keccak256(bytes), verifierHash:verifierCodeHash};
}

export async function quote(rpc) {
  const art = artifacts();
  const [latest, pending, block, gas] = await Promise.all([
    rpc('eth_getTransactionCount', [owner,'latest']), rpc('eth_getTransactionCount', [owner,'pending']),
    rpc('eth_getBlockByNumber', ['latest',false]), rpc('eth_gasPrice')]);
  assert.equal(latest, pending, 'Main wallet has pending transactions. Wait for confirmation before quoting.');
  const nonce = Number(latest), expected = expectedCode(art, nonce);
  const request = {from:owner, data:art.init, value:'0x0', nonce:latest};
  const [estimateHex, simulatedCode] = await Promise.all([rpc('eth_estimateGas',[request]), rpc('eth_call',[request,'latest'])]);
  assert.equal(keccak256(simulatedCode), expected.factoryHash, 'Robinhood deployment simulation returned unexpected runtime.');
  const gasEstimate = BigInt(estimateHex), gasPrice = BigInt(gas);
  assert(gasEstimate > 0n && gasPrice > 0n, 'Empty mainnet gas quote.');
  const gasLimit = (gasEstimate * 120n + 99n) / 100n, maxFeePerGas = gasPrice * 2n;
  const tx = Transaction.from({type:2, chainId, nonce, data:art.init, value:0, accessList:[],
    gasLimit, maxFeePerGas, maxPriorityFeePerGas:0n});
  const plan = {chainId, owner, ...expected, nonce, initCodeHash:buildHash, gasEstimate:String(gasEstimate),
    gasPriceWei:String(gasPrice), gasLimit:String(gasLimit), maxFeePerGasWei:String(maxFeePerGas),
    estimatedEth:formatEther(gasEstimate*gasPrice), maxEth:formatEther(gasLimit*maxFeePerGas), valueEth:'0',
    quotedBlock:Number(block.number), quotedAt:new Date().toISOString(), unsigned:tx.unsignedSerialized};
  await preflight(rpc, plan);
  return plan;
}
export async function preflight(rpc, plan) {
  const [network, latest, pending, code, child, balance, price, head] = await Promise.all([
    rpc('eth_chainId'), rpc('eth_getTransactionCount',[owner,'latest']), rpc('eth_getTransactionCount',[owner,'pending']),
    rpc('eth_getCode',[plan.factory,'latest']), rpc('eth_getCode',[plan.verifier,'latest']),
    rpc('eth_getBalance',[owner,'pending']), rpc('eth_gasPrice'), rpc('eth_getBlockByNumber',['latest',false])]);
  assert.equal(Number(network), chainId, 'Wrong network.');
  assert(Number(latest) === plan.nonce && Number(pending) === plan.nonce, 'Main wallet nonce changed. A fresh review is required.');
  assert(code === '0x' && child === '0x', 'Release address already has code. Reconcile the deployment.');
  assert(BigInt(price) <= BigInt(plan.maxFeePerGasWei) && BigInt(head.baseFeePerGas) <= BigInt(plan.maxFeePerGasWei), 'Network price exceeds the reviewed fee cap.');
  assert(BigInt(balance) >= BigInt(plan.gasLimit)*BigInt(plan.maxFeePerGasWei), 'Insufficient ETH for the reviewed maximum fee.');
  const tx = Transaction.from(plan.unsigned);
  const estimate = BigInt(await rpc('eth_estimateGas',[{from:owner, data:tx.data, value:'0x0', nonce:toQuantity(plan.nonce)}]));
  assert(estimate <= tx.gasLimit, 'Current deployment gas exceeds the review.');
}
export function signed(raw, plan) {
  const tx = Transaction.from(raw);
  assert(tx.isSigned() && tx.from === owner && tx.unsignedSerialized === plan.unsigned, 'Signed transaction differs from the frozen review.');
  assert(tx.chainId === BigInt(chainId) && tx.to === null && tx.value === 0n && keccak256(tx.data) === buildHash, 'Invalid deployment.');
  return tx;
}
export async function reconcile(rpc, journal) {
  const {plan, raw} = journal, tx = signed(raw, plan);
  const expected = expectedCode(artifacts(), tx.nonce);
  const receipt = await rpc('eth_getTransactionReceipt', [tx.hash]);
  if (!receipt) {
    const [seen, nonce] = await Promise.all([rpc('eth_getTransactionByHash',[tx.hash]), rpc('eth_getTransactionCount',[owner,'latest'])]);
    const state = seen ? 'pending' : Number(nonce) > tx.nonce ? 'nonce-consumed' : 'signed-unconfirmed';
    return {state, transactionHash:tx.hash, factory:expected.factory, verifier:expected.verifier};
  }
  const block = await rpc('eth_getBlockByNumber', [receipt.blockNumber, false]);
  assert.equal(block?.hash, receipt.blockHash, 'Receipt is not canonical.');
  assert.equal(receipt.transactionHash, tx.hash);
  assert.equal(getAddress(receipt.from), owner);
  if (Number(receipt.status) !== 1) return {state:'reverted', transactionHash:tx.hash, block:Number(receipt.blockNumber)};
  assert.equal(getAddress(receipt.contractAddress), expected.factory, 'Factory address mismatch.');
  const [factory, verifier, getter] = await Promise.all([rpc('eth_getCode',[expected.factory,receipt.blockNumber]),
    rpc('eth_getCode',[expected.verifier,receipt.blockNumber]),rpc('eth_call',[{to:expected.factory,data:'0x2b7ac3f3'},receipt.blockNumber])]);
  assert.equal(keccak256(factory), expected.factoryHash, 'Deployed factory bytecode mismatch.');
  assert.equal(keccak256(verifier), expected.verifierHash, 'Deployed verifier bytecode mismatch.');
  assert.equal(getter.toLowerCase(), zeroPadValue(expected.verifier,32).toLowerCase(), 'Verifier getter mismatch.');
  return {state:'verified', chainId, transactionHash:tx.hash, block:Number(receipt.blockNumber), blockHash:receipt.blockHash,
    ...expected, deployer:owner, gasUsed:Number(receipt.gasUsed), effectiveGasPriceWei:String(BigInt(receipt.effectiveGasPrice)),
    feeEth:formatEther(BigInt(receipt.gasUsed)*BigInt(receipt.effectiveGasPrice))};
}
