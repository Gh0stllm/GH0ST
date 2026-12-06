/** Exercise a public Android payment export inside an in-process EVM; this tool has no RPC URL or private-key input. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import ganache from 'ganache';
import {keccak256, toQuantity, ZeroAddress} from 'ethers';
import {materializeRuntime} from '../core/attestation.mjs';
import {compileWallet} from '../core/compile.mjs';
import {parsePayment, paymentAbi, paymentCalldata, verifyPaymentSignature} from '../core/payment.mjs';
import pin from '../core/runtime.json' with {type:'json'};
import {readWireFile} from '../extension/src/wire-file.mjs';
import {simulate} from '../extension/src/review.mjs';

const [requestPath, approvalPath, displayedKeyPath] = process.argv.slice(2);
assert(requestPath && approvalPath && displayedKeyPath,
  'Supply an unsigned payment, an approval, and the independently displayed public key');
const text = name => readFile(resolve(name),'utf8');
const p = parsePayment(readWireFile(await text(requestPath),'payment'));
const approval = readWireFile(await text(approvalPath),'signature');
const key = JSON.parse(await text(displayedKeyPath));
assert.equal(key.schema,'gh0st-wallet/public-key-v1');
assert.equal(p.chainId,4663);
assert.equal(p.token,ZeroAddress,'This test fixture uses native ETH');
assert.equal(p.nonce,'0','This test starts with a new simulated account');
assert.ok(verifyPaymentSignature(p,approval,key.publicKey));
const verifier='0x891B273174f1F29653841Ff209111227cc3b7d72';
const verifierCode=(await readFile(new URL('../test/guard-verifier-runtime.hex',import.meta.url),'utf8')).trim();
assert.equal(keccak256(verifierCode),pin.verifierCodeHash);
const artifact=compileWallet();
const runtime=materializeRuntime('0x'+artifact.evm.deployedBytecode.object,{verifier,publicKey:key.publicKey});
const now=BigInt(Math.floor(Date.now()/1000));
const expiry=BigInt(p.expiry);
assert(expiry>60n);
const time=now<expiry-60n?now:expiry-60n;
const vm=ganache.provider({
  chain:{chainId:4663,hardfork:'shanghai',time:new Date(Number(time)*1000)},
  miner:{timestampIncrement:0},wallet:{totalAccounts:1},logging:{quiet:true}
});
try {
  const rpc=(method,params=[])=>vm.request({method,params});
  const [localGasPayer]=await rpc('eth_accounts');
  await rpc('evm_setAccountCode',[verifier,verifierCode]);
  await rpc('evm_setAccountCode',[p.account,runtime]);
  await rpc('evm_setAccountBalance',[p.account,toQuantity(2n*BigInt(p.amount))]);
  const getBalance=async address=>BigInt(await rpc('eth_getBalance',[address,'latest']));
  const getNonce=async()=>BigInt(await rpc('eth_call',[{to:p.account,data:paymentAbi.encodeFunctionData('nextNonce')},'latest']));
  const senderBefore=await getBalance(p.account),recipientBefore=await getBalance(p.recipient);
  const preview=await simulate(rpc,p,approval);
  assert.ok(preview.gas>0n);
  assert.equal(await getBalance(p.recipient),recipientBefore);
  assert.equal(await getNonce(),0n);
  const tx={from:localGasPayer,to:p.account,gas:'0x4c4b40',data:paymentCalldata(p,approval,key.publicKey)};
  const hash=await rpc('eth_sendTransaction',[tx]);
  const receipt=await rpc('eth_getTransactionReceipt',[hash]);
  assert.equal(receipt.status,'0x1');
  const amount=BigInt(p.amount);
  assert.equal(senderBefore-await getBalance(p.account),amount);
  assert.equal(await getBalance(p.recipient)-recipientBefore,amount);
  assert.equal(await getNonce(),1n);
  const paid=receipt.logs.filter(l=>l.address.toLowerCase()===p.account.toLowerCase()).map(l=>paymentAbi.parseLog(l)).filter(e=>e?.name==='Paid');
  assert.equal(paid.length,1);
  assert.equal(paid[0].args.digest,approval.digest);
  assert.equal(paid[0].args.nonce,0n);
  assert.equal(paid[0].args.token,ZeroAddress);
  assert.equal(paid[0].args.amount,amount);
  assert.equal(paid[0].args.recipient,p.recipient);
  await assert.rejects(rpc('eth_call',[tx,'latest']),/revert/i);
  const duplicateHash=await rpc('eth_sendTransaction',[tx]);
  const duplicateReceipt=await rpc('eth_getTransactionReceipt',[duplicateHash]);
  assert.equal(duplicateReceipt.status,'0x0');
  assert.equal(duplicateReceipt.logs.length,0);
  assert.equal(await getNonce(),1n);
  assert.equal(await getBalance(p.account),senderBefore-amount);
  assert.equal(await getBalance(p.recipient),recipientBefore+amount);
  console.log(JSON.stringify({scope:'Isolated Ganache EVM; virtual account and test funds',
    chainId:4663,publicTransactions:0,signatureVerified:true,displayedKeyMatched:true,
    digest:approval.digest,simulatedWithoutStateChange:true,localReceiptStatus:1,matchingPaidEvents:paid.length,
    localPaymentHash:hash,localDuplicateHash:duplicateHash,
    recipientCreditWei:String(amount),walletDebitWei:String(amount),nonceAfter:'1',secondExecutionRejected:true,
    duplicateReceiptStatus:0,duplicatePaidEvents:0,
    usedHistoricalTestTime:time!==now},null,2));
} finally {
  await vm.disconnect();
}
