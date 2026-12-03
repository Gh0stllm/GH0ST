// Read-only Robinhood mainnet replay. All fixture accounts/code/storage exist only
// for eth_call/eth_estimateGas. This program has no transaction broadcast method.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import { AbiCoder, Interface, Wallet, formatEther, getAddress, hexlify,
  keccak256, parseEther, toBeHex, toQuantity, zeroPadValue } from 'ethers';
import { compile, root } from './compile.mjs';
import { signPayment } from './signing.mjs';
import { artifact, deploy, localEvm } from '../test/local.mjs';

const publicRPC = 'https://rpc.mainnet.chain.robinhood.com';
const endpoint = process.env.ROBINHOOD_MAINNET_RPC_URL || publicRPC;
const deployer = getAddress(process.env.GUARD_DEPLOYER || '0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6');
const coder = AbiCoder.defaultAbiCoder();
const readMethods = new Set(['eth_chainId', 'eth_getBlockByNumber', 'eth_gasPrice', 'eth_getCode',
  'eth_getBalance', 'eth_getTransactionCount', 'eth_call', 'eth_estimateGas']);
let requestId = 0;
async function read(method, params) {
  assert(readMethods.has(method));
  const response = await fetch(endpoint, {method: 'POST', headers: {'content-type': 'application/json'},
    signal: AbortSignal.timeout(45000), body: JSON.stringify({jsonrpc: '2.0', id: ++requestId, method, params})});
  const body = await response.json();
  if (!response.ok || body.error || body.result === undefined) {
    const err = new Error(method + ': ' + (body.error?.message || response.status));
    err.rpcData = body.error?.data;
    throw err;
  }
  return body.result;
}

const chainId = Number(await read('eth_chainId', []));
assert.equal(chainId, 4663, 'Unexpected chain');
const block = await read('eth_getBlockByNumber', ['latest', false]);
const gasPrice = BigInt(await read('eth_gasPrice', []));
const tag = block.number;
const build = compile();
const local = await localEvm(chainId);
try {
  const { contract: factory } = await deploy(build, 'GhostGuardFactory', local.sponsor);
  const factoryAddress = await factory.getAddress();
  const verifier = await factory.verifier();
  const ownerSigner = await local.provider.getSigner(1);
  const ownerAddress = await ownerSigner.getAddress();
  const owner = new Wallet(local.rpc.getInitialAccounts()[ownerAddress.toLowerCase()].secretKey);
  const recipient = await (await local.provider.getSigner(2)).getAddress();
  // No private production keys. Fixed bytes create an explicitly public simulation fixture.
  const keys = slh.keygen(Uint8Array.from({length: 48}, (_, i) => i));
  const perPayment = parseEther('0.01');
  const daily = parseEther('0.03');
  const args = [hexlify(keys.publicKey), [recipient], perPayment, daily];
  const vault = await factory.connect(ownerSigner).createVault.staticCall(...args);
  await (await factory.connect(ownerSigner).createVault(...args)).wait();
  const vaultArtifact = artifact(build, 'GhostGuard');
  const vaultInterface = new Interface(vaultArtifact.abi);
  const payment = {recipient, amount: parseEther('0.008'), nonce: 0, expiry: Number(BigInt(block.timestamp)) + 3600};
  const signed = await signPayment({wallet: owner, pqSecretKey: keys.secretKey, chainId, vault, payment,
    deterministic: true});
  const creationData = factory.interface.encodeFunctionData('createVault', args);
  const executionData = vaultInterface.encodeFunctionData('execute', [payment,signed.ecdsaSignature,signed.pqSignature]);
  const deploymentData = '0x' + artifact(build, 'GhostGuardFactory').evm.bytecode.object;
  const [factoryCode, verifierCode, vaultCode] = await Promise.all(
    [factoryAddress, verifier, vault].map(address => local.provider.getCode(address)));
  for (const address of [factoryAddress, verifier, vault]) {
    assert.equal(await read('eth_getCode', [address, tag]), '0x', 'Fixture collides with live code at ' + address);
    assert.equal(BigInt(await read('eth_getTransactionCount', [address, tag])), 0n, 'Fixture address in use');
  }
  const factoryState = {
    [factoryAddress]: {code:factoryCode, nonce:'0x2'},
    [verifier]: {code:verifierCode, nonce:'0x1'},
    [owner.address]: {balance: toQuantity(parseEther('1'))}
  };
  const layout = vaultArtifact.storageLayout.storage;
  const slot = name => BigInt(layout.find(x => x.label === name).slot);
  const addrSlot = keccak256(coder.encode(['address','uint256'],[recipient,slot('allowedRecipient')]));
  const enteredSlot = zeroPadValue(toBeHex(slot('entered')),32);
  const oneWord = zeroPadValue('0x01',32);
  const vaultState = {
    [verifier]: {code:verifierCode, nonce:'0x1'},
    [vault]: {code:vaultCode, nonce:'0x1', balance:toQuantity(parseEther('0.05')), state:{
      [addrSlot]: oneWord, [enteredSlot]: oneWord
    }}
  };
  const deployTx = {from:deployer, data:deploymentData};
  const createTx = {from:owner.address, to:factoryAddress, data:creationData};
  const payTx = {from:deployer, to:vault, data:executionData};
  const call = (tx, overrides) => read('eth_call',[tx,tag,...(overrides ? [overrides]:[])]);
  assert((await call(deployTx)).length > 2, 'Deployment simulation returned empty runtime');
  const returned = await call(createTx, factoryState);
  assert.equal(coder.decode(['address'],returned)[0], vault);
  assert.equal(await call(payTx, vaultState), '0x');
  const corruptSig = signed.pqSignature.slice(0,2) +
    ((parseInt(signed.pqSignature.slice(2,4),16) ^ 1).toString(16).padStart(2,'0')) + signed.pqSignature.slice(4);
  const badTx = {...payTx, data:vaultInterface.encodeFunctionData('execute',[payment,signed.ecdsaSignature,corruptSig])};
  function rejectedBadSignature(error) {
    const selector = vaultInterface.getError('InvalidPQSignature').selector;
    return JSON.stringify(error.rpcData || '').toLowerCase().includes(selector) || error.message.includes(selector);
  }
  await assert.rejects(call(badTx, vaultState), rejectedBadSignature);
  await assert.rejects(read('eth_estimateGas',[badTx,tag,vaultState]),rejectedBadSignature);

  async function quote(tx, state) {
    const params = [tx,tag,...(state ? [state] : [])];
    const gas = BigInt(await read('eth_estimateGas', params));
    return {gasUnits:Number(gas),method:'eth_estimateGas',
      calldataBytes:(tx.data.length-2)/2, dataHash:keccak256(tx.data),
      feeAtQuotedGasPriceETH:formatEther(gas*gasPrice)};
  }
  const deployment = await quote(deployTx);
  const createVault = await quote(createTx, factoryState);
  const execute = await quote(payTx, vaultState);
  assert.equal((await read('eth_getBlockByNumber',[tag,false])).hash,block.hash,'Quote block reorganized');
  const result = {kind:'Robinhood Chain mainnet read-only RPC simulations, zero broadcasts', chainId,
    endpoint: endpoint === publicRPC ? publicRPC : 'configured private RPC',
    block:Number(BigInt(tag)),blockHash:block.hash,blockTime:new Date(Number(BigInt(block.timestamp))*1000).toISOString(),
    queriedAt:new Date().toISOString(), gasPriceWei:String(gasPrice),blockBaseFeeWei:String(BigInt(block.baseFeePerGas)),
    deployer, deployment,createVault,execute,
    scenario:'1 allowed recipient, 0.01 ETH per payment, 0.03 ETH per UTC day, first dual-signed 0.008 ETH payment',
    fixture:'Factory deployment simulated against unchanged mainnet state. User operations run with ephemeral code, balances and vault storage overrides matching the locally deployed artifacts. Exact factory, verifier and vault bytecode execute on Robinhood in eth_call. No payment or deployment was broadcast.',
    controls:{factoryReturnedPredictedVault:true,validPaymentAccepted:true,alteredPQSignatureRejected:true,
      ethEstimateGasAlsoRejectedAlteredPQSignature:true},
    caveat:'Estimates include the current transaction-data charge. Fees and gas vary by price, posted data, recipient count, signer output and recipient code.'};
  fs.mkdirSync(path.join(root,'reports'),{recursive:true});
  fs.writeFileSync(path.join(root,'reports/mainnet-gas.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
} finally {
  await local.close();
}
