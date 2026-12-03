// Independently reconstruct the handoff using public receipts, compiled code and historical state.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AbiCoder, Contract, Interface, JsonRpcProvider, ZeroAddress, concat, getAddress, getBytes, id, keccak256, parseEther,
  verifyTypedData } from 'ethers';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';

const root = new URL('../', import.meta.url);
const proof = JSON.parse(await readFile(process.argv[2] || new URL('reports/mainnet-proof.json', root)));
const build = JSON.parse(await readFile(new URL('artifacts/compiled.json', root)));
const artifact = name => build.contracts['contracts/' + name + '.sol'][name];
const demo = artifact('CutoverDemoToken'), gate = artifact('CutoverMintController');
const tokenABI = new Interface(demo.abi), gateABI = new Interface(gate.abi);
const verifier = getAddress('0x891B273174f1F29653841Ff209111227cc3b7d72');
const verifierHash = '0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
const units = 10n ** 18n;
// Some Robinhood gateways keep receipts after pruning the execution state used by eth_call.
async function archiveFor(record) {
  const candidates = [
    process.env.ROBINHOOD_MAINNET_RPC_URL,
    'https://rpc.mainnet.chain.robinhood.com',
    'https://robinhood.drpc.org',
    'https://robinhood.api.pocket.network'
  ];
  const first = record.transactions.find(tx => tx.id === 'token');
  assert(first, 'Missing token deployment receipt.');
  for (const url of new Set(candidates.filter(Boolean))) {
    const rpc = new JsonRpcProvider(url, 4663, { staticNetwork:true, batchMaxCount:1 });
    try {
      assert.equal(BigInt(await rpc.send('eth_chainId',[])),4663n);
      const block = await rpc.getBlock(first.blockNumber);
      assert.equal(block?.hash,first.blockHash);
      assert.equal(await rpc.getCode(record.token, first.blockNumber),'0x'+demo.evm.deployedBytecode.object);
      return rpc;
    } catch { rpc.destroy(); }
  }
  throw new Error('Unable to read the token deployment state. Supply a Robinhood archive endpoint via ROBINHOOD_MAINNET_RPC_URL.');
}
const provider = await archiveFor(proof);
const ids = ['funding','token','controller','baseline','handoff','rejected','dual','refund'];
const addr = (actual, expected) => assert.equal(getAddress(actual), getAddress(expected));

try {
  assert.equal(proof.status, 'verified');
  assert.equal(proof.chainId, 4663);
  assert.equal((await provider.getNetwork()).chainId, 4663n);
  assert.equal(BigInt(proof.amountWei), units);
  addr(proof.verifier, verifier);
  addr(proof.recipient, proof.oldWallet);
  const records = proof.transactions;
  assert.deepEqual(records.map(r => r.id), ids.slice(0, records.length));
  assert(records.length >= 7 && records.length <= 8);
  assert.equal(new Set(records.map(r => r.hash)).size, records.length);
  const chain = {};
  let totalFee = 0n, previous;
  for (const r of records) {
    const [tx, receipt, block] = await Promise.all([provider.getTransaction(r.hash),
      provider.getTransactionReceipt(r.hash), provider.getBlock(r.blockNumber)]);
    assert(tx && receipt && block, 'Missing transaction, receipt or block for ' + r.id);
    assert.equal(receipt.blockHash, block.hash);
    assert.equal(r.blockHash, block.hash);
    assert.equal(receipt.blockNumber, r.blockNumber);
    assert.equal(tx.blockHash, block.hash);
    if (previous) assert(previous.blockNumber < receipt.blockNumber ||
      (previous.blockNumber === receipt.blockNumber && previous.index < receipt.index), 'Unexpected transaction order');
    previous = receipt;
    const expected = r.id === 'rejected' ? 0 : 1;
    assert.equal(receipt.status, expected); assert.equal(r.status, expected);
    assert.equal(receipt.gasUsed, BigInt(r.gasUsed));
    assert.equal(receipt.gasPrice, BigInt(r.effectiveGasPriceWei));
    assert.equal(receipt.fee, BigInt(r.feeWei));
    addr(tx.from, r.id === 'funding' ? proof.owner : proof.oldWallet);
    addr(tx.from,r.from);
    if (tx.to === null) assert.equal(r.to,null); else addr(tx.to,r.to);
    if (!['funding','refund'].includes(r.id)) assert.equal(tx.value, 0n);
    chain[r.id] = {tx, receipt, block};
    totalFee += receipt.fee;
  }
  assert.equal(totalFee, BigInt(proof.feeWei));
  assert.equal(parseEther(proof.feeEth),totalFee);
  addr(chain.funding.tx.to, proof.oldWallet);
  assert.equal(chain.funding.tx.value,BigInt(proof.fundingWei));
  assert.equal(chain.funding.tx.data,proof.commitment);
  if (chain.refund) {
    addr(chain.refund.tx.to, proof.owner);
    assert.equal(chain.refund.tx.data,'0x');
  }
  const returned=chain.refund?.tx.value??0n;
  assert.equal(returned, BigInt(proof.returnedWei));
  const residual=await provider.getBalance(proof.oldWallet,previous.blockNumber);
  assert.equal(residual, BigInt(proof.residualWei));
  assert.equal(chain.funding.tx.value,returned+residual+totalFee-chain.funding.receipt.fee);
  assert.equal(chain.funding.tx.value+chain.funding.receipt.fee-returned,BigInt(proof.netMainWalletDebitWei));
  const { token, controller, oldWallet, recipient } = proof;
  addr(chain.token.receipt.contractAddress, token);
  addr(chain.controller.receipt.contractAddress, controller);
  assert.equal(chain.token.tx.data, '0x' + demo.evm.bytecode.object);
  const constructor = AbiCoder.defaultAbiCoder().encode(['address','address','bytes32','address'],
    [token, oldWallet, proof.pqPublicKey, verifier]);
  assert.equal(chain.controller.tx.data, concat(['0x' + gate.evm.bytecode.object, constructor]));
  assert.equal(keccak256(await provider.getCode(verifier, chain.dual.block.number)), verifierHash);
  const tokenCode=await provider.getCode(token,chain.dual.block.number);
  assert.equal(tokenCode,'0x'+demo.evm.deployedBytecode.object);
  assert.equal(keccak256(tokenCode),proof.tokenCodeHash);
  assert.equal(keccak256(await provider.getCode(controller,chain.dual.block.number)),proof.controllerCodeHash);
  const vault = new Contract(token, tokenABI, provider), policy = new Contract(controller, gateABI, provider);
  const mint = tokenABI.encodeFunctionData('mint', [recipient, units]);
  for (const step of ['baseline','rejected']) {
    addr(chain[step].tx.to, token);
    assert.equal(chain[step].tx.data, mint);
  }
  assert.equal(chain.rejected.receipt.logs.length, 0);
  assert.equal(proof.rejectedReason, 'NotMinter()');
  await assert.rejects(provider.call({from:oldWallet, to:token, data:mint, blockTag:chain.handoff.block.number}),
    error => error.code === 'CALL_EXCEPTION' && error.data === id('NotMinter()').slice(0, 10));
  addr(chain.handoff.tx.to, token);
  assert.equal(chain.handoff.tx.data, tokenABI.encodeFunctionData('transferMinter',[controller]));
  const event = (record, contract, iface, name) => {
    const topic=iface.getEvent(name).topicHash;
    const matches=record.receipt.logs.filter(log=>getAddress(log.address)===getAddress(contract) && log.topics[0]===topic);
    assert.equal(matches.length,1,'Missing or duplicate ' + name); return iface.parseLog(matches[0]).args;
  };
  const moved = event(chain.handoff,token,tokenABI,'MinterTransferred');
  addr(moved[0],oldWallet); addr(moved[1],controller);
  for (const action of ['baseline','dual']) {
    const transfer = event(chain[action],token,tokenABI,'Transfer');
    addr(transfer[0],ZeroAddress); addr(transfer[1],recipient); assert.equal(transfer[2],units);
  }
  addr(chain.dual.tx.to, controller);
  const [instruction, ecdsa, pq] = gateABI.decodeFunctionData('executeMint',chain.dual.tx.data);
  addr(instruction.recipient,recipient); assert.equal(instruction.amount,units); assert.equal(instruction.nonce,0n);
  assert(BigInt(chain.dual.block.timestamp)<=instruction.expiry);
  const blockTag=chain.dual.block.number;
  assert.equal(await vault.symbol({blockTag}),proof.tokenSymbol);
  assert.equal(await vault.decimals({blockTag}),18n);
  const digest=await policy.mintDigest(instruction.toArray(),{blockTag});
  assert.equal(digest,proof.mintDigest);
  assert.equal(await policy.pqPublicKey({blockTag}),proof.pqPublicKey);
  addr(await policy.ownerECDSA({blockTag}),oldWallet); addr(await policy.verifier({blockTag}),verifier);
  addr(await policy.token({blockTag}),token);
  const types={Mint:['address token','address recipient','uint256 amount','uint256 nonce','uint256 expiry'].map(s=>{
    const [type,name]=s.split(' '); return {type,name};
  })};
  const signer=verifyTypedData({name:'GH0ST Cutover',version:'1',chainId:4663,verifyingContract:controller},types,
    {token,recipient,amount:units,nonce:0,expiry:instruction.expiry},ecdsa);
  addr(signer,oldWallet);
  assert(slh.verify(getBytes(pq),getBytes(digest),getBytes(proof.pqPublicKey)),'Invalid post-quantum signature');
  const auth=event(chain.dual,controller,gateABI,'MintAuthorized');
  assert.equal(auth.digest,digest); addr(auth.recipient,recipient); assert.equal(auth.amount,units);
  assert.equal(auth.nonce,0n); addr(auth.submitter,chain.dual.tx.from);
  const expectedSupply={token:0n,controller:0n,baseline:units,handoff:units,rejected:units,dual:2n*units};
  for (const [step,supply] of Object.entries(expectedSupply)) {
    const at={blockTag:chain[step].block.number}, snap=proof.snapshots[step];
    const [m,s,b]=await Promise.all([vault.minter(at),vault.totalSupply(at),vault.balanceOf(recipient,at)]);
    addr(m,['token','controller','baseline'].includes(step)?oldWallet:controller);
    addr(m,snap.minter); assert.equal(s,supply); assert.equal(b,supply);
    assert.equal(s,BigInt(snap.totalSupplyWei)); assert.equal(b,BigInt(snap.recipientBalanceWei));
    if(step!=='token'){
      const nonce=await policy.nextNonce(at);
      assert.equal(nonce,step==='dual'?1n:0n); assert.equal(nonce,BigInt(snap.nextNonce));
    }
  }
  console.log(JSON.stringify({chainId:4663, token, controller, oldWallet, recipient, receipts:records.length,
    rejected:chain.rejected.tx.hash, mint:chain.dual.tx.hash, gasFeesWei:String(totalFee), verified:true},null,2));
} finally { provider.destroy(); }
