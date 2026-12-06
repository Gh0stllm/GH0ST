import { ContractFactory, getAddress, getCreateAddress, Interface, isHexString, keccak256, toQuantity, toUtf8Bytes, Transaction, ZeroAddress, ZeroHash } from 'ethers';
import { attestWallet, materializeRuntime } from '../attestation.mjs';
import { compileWallet } from '../compile.mjs';
import { parsePayment, paymentAbi, paymentCalldata, paymentDigest } from '../payment.mjs';
import pin from '../runtime.json' with {type:'json'};

export const verifier = '0x891B273174f1F29653841Ff209111227cc3b7d72';
const schema = 'gh0st-wallet/relayer-review-v1';
let artifact;
function walletBuild() { return artifact ??= compileWallet(); }
function check(ok, message) { if (!ok) throw Error(message); }
function requireFields(value, fields) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).sort().join('|') === [...fields].sort().join('|'), 'Unexpected or missing fields.');
}
function uint(value, name) {
  check(typeof value === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(value) && BigInt(value) < 2n ** 256n, 'Invalid ' + name);
  return BigInt(value);
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
  return value;
}
function hash(value) { return keccak256(toUtf8Bytes(JSON.stringify(stable(value)))); }
function requireAddress(value) {
  const address = getAddress(value);
  check(address !== ZeroAddress, 'A nonzero address is required.');
  return address;
}
function deployment(config) {
  requireFields(config, ['publicKey', 'secondPublicKey', 'nativeCosignThreshold', 'policies']);
  const { publicKey, secondPublicKey, nativeCosignThreshold, policies } = config;
  check(isHexString(publicKey,32) && isHexString(secondPublicKey,32), 'Public keys must be 32 bytes.');
  const primary = publicKey.toLowerCase(), second = secondPublicKey.toLowerCase();
  const threshold = uint(nativeCosignThreshold, 'native threshold');
  check(primary !== ZeroHash && primary !== second && (second === ZeroHash) === (threshold === 0n), 'Invalid key policy.');
  check(Array.isArray(policies), 'Expected an asset policy list.');
  const seen = new Set();
  const caps = policies.map(p => {
    requireFields(p, ['token', 'perPayment', 'perDay']);
    const token = getAddress(p.token), each = uint(p.perPayment, 'per-payment limit'), day = uint(p.perDay, 'daily limit');
    check(each > 0n && day >= each && !seen.has(token), 'Invalid or duplicate asset policy.');
    seen.add(token);
    return { token, perPayment: each.toString(), perDay: day.toString() };
  });
  return {publicKey:primary, secondPublicKey:second, nativeCosignThreshold, policies:caps};
}
async function at(rpc) {
  check(BigInt(await rpc('eth_chainId', [])) === 4663n, 'Expected Robinhood Chain 4663.');
  const block = await rpc('eth_getBlockByNumber', ['latest', false]);
  check(isHexString(block?.hash,32), 'No canonical block.');
  return block;
}
async function accountNonce(rpc, from) {
  const [current, pending] = await Promise.all(['latest','pending'].map(tag => rpc('eth_getTransactionCount',[from,tag])));
  check(BigInt(current) === BigInt(pending), 'The gas payer has an outstanding nonce. Wait for its receipt.');
  check(BigInt(current) <= BigInt(Number.MAX_SAFE_INTEGER), 'Nonce exceeds the signer range.');
  return Number(BigInt(current));
}
async function operation(rpc, op, from, nonce, block) {
  const tag = block.number;
  if (op.kind === 'deploy') {
    requireFields(op, ['kind','config']);
    const config = deployment(op.config);
    const a = walletBuild();
    check(keccak256(await rpc('eth_getCode',[verifier,tag])) === pin.verifierCodeHash, 'Unexpected verifier code.');
    const predicted = getCreateAddress({from,nonce});
    const [code, predictedNonce] = await Promise.all([rpc('eth_getCode',[predicted,tag]),rpc('eth_getTransactionCount',[predicted,tag])]);
    check(code === '0x' && BigInt(predictedNonce) === 0n, 'The predicted account is already used.');
    const factory = new ContractFactory(a.abi,'0x'+a.evm.bytecode.object);
    const {data} = await factory.getDeployTransaction(verifier,config.publicKey,config.secondPublicKey,config.nativeCosignThreshold,config.policies);
    const output = await rpc('eth_call',[{from,data},tag]);
    check(output === materializeRuntime('0x'+a.evm.deployedBytecode.object,{...config,verifier}), 'Unexpected simulated deployment result.');
    return {to:null,data,account:predicted};
  }
  requireFields(op, ['kind','request','primary','second']);
  check(op.kind === 'payment', 'Unsupported operation.');
  const p = parsePayment(op.request);
  const state = await attestWallet(rpc,p.account,tag);
  check(state.nextNonce === p.nonce && BigInt(block.timestamp) <= BigInt(p.expiry), 'Stale or expired payment.');
  const read = async (name,args) => paymentAbi.decodeFunctionResult(name,await rpc('eth_call',[
    {to:p.account,data:paymentAbi.encodeFunctionData(name,args)},tag]))[0];
  const [digest,needsSecond] = await Promise.all([read('paymentDigest',[p]),read('requiresSecondKey',[p.token,p.amount])]);
  check(digest === paymentDigest(p) && needsSecond === Boolean(op.second), 'The digest or number of approvals differs from the account.');
  const data = paymentCalldata(p,op.primary,state.publicKey,op.second,state.secondPublicKey);
  check(await rpc('eth_call',[{from,to:p.account,data},tag]) === '0x','Unexpected payment simulation result.');
  return {to:p.account,data,account:p.account};
}
export async function prepare(rpc, op, payer, budgetWei) {
  const from = requireAddress(payer), budget = uint(budgetWei, 'maximum total fee in wei');
  const block = await at(rpc), nonce = await accountNonce(rpc,from);
  const {account,to,data} = await operation(rpc,op,from,nonce,block);
  const call = {from,data,...(to?{to}:{})};
  const [estimated,price,balance] = await Promise.all([
    rpc('eth_estimateGas',[call]),rpc('eth_gasPrice',[]),rpc('eth_getBalance',[from,'pending'])]);
  const gasLimit = (BigInt(estimated)*120n + 99n)/100n, gasPrice = (BigInt(price)*110n + 99n)/100n;
  const maximumFee = gasLimit*gasPrice;
  check(gasLimit > 0n && gasPrice > 0n && maximumFee <= budget && maximumFee <= BigInt(balance), 'The quoted fee exceeds the budget or available payer balance.');
  check((await rpc('eth_getBlockByNumber',[block.number,false]))?.hash === block.hash,'The review block changed.');
  const tx = {type:0,chainId:4663,nonce,to,value:'0',data,gasLimit:gasLimit.toString(),gasPrice:gasPrice.toString()};
  const body = {schema,from,account,operation:op,transaction:tx,feeBudgetWei:budgetWei,maximumFeeWei:maximumFee.toString(),
    blockNumber:block.number,blockHash:block.hash,validUntil:(BigInt(block.timestamp)+900n).toString()};
  return {...body,reviewHash:hash(body)};
}
export function inspect(review) {
  requireFields(review, ['schema','from','account','operation','transaction','feeBudgetWei','maximumFeeWei','blockNumber','blockHash','validUntil','reviewHash']);
  const {reviewHash,...body} = review;
  check(review.schema === schema && reviewHash === hash(body),'Review contents changed.');
  const p = review.transaction;
  requireFields(p,['type','chainId','nonce','to','value','data','gasLimit','gasPrice']);
  check(p.type === 0 && p.chainId === 4663 && p.value === '0' && isHexString(p.data) &&
    Number.isSafeInteger(p.nonce) && p.nonce >= 0 && isHexString(review.blockHash,32), 'Invalid reviewed transaction.');
  const cap = uint(p.gasPrice,'gas price')*uint(p.gasLimit,'gas limit');
  check(cap > 0n && cap === uint(review.maximumFeeWei,'quoted fee') && cap <= uint(review.feeBudgetWei,'fee budget'),'Fee exceeds the reviewed limit.');
  const from = requireAddress(review.from);
  const op = review.operation;
  const account = requireAddress(review.account);
  let summary;
  if (op.kind === 'deploy') {
    requireFields(op,['kind','config']);
    const config = deployment(op.config);
    const a = walletBuild();
    const constructorArgs = new Interface(a.abi).encodeDeploy([verifier,config.publicKey,config.secondPublicKey,config.nativeCosignThreshold,config.policies]);
    check(p.to === null && account === getCreateAddress({from,nonce:p.nonce}) && p.data === '0x'+a.evm.bytecode.object+constructorArgs.slice(2),'Deployment data differs from the reviewed policy.');
    summary = {verifier,...config};
  } else {
    requireFields(op,['kind','request','primary','second']);
    const request = parsePayment(op.request);
    check(op.kind === 'payment' && account === request.account && p.to === account &&
      p.data === paymentCalldata(request,op.primary,op.primary.publicKey,op.second,op.second?.publicKey), 'Payment data differs from the signed request.');
    summary = {request,ownerApproval:op.primary.publicKey,secondApproval:op.second?.publicKey ?? null, paymentDigest:paymentDigest(request)};
  }
  return {kind:op.kind,chainId:4663,payer:from,account,nonce:p.nonce,detail:summary,gasLimit:p.gasLimit,gasPriceWei:p.gasPrice,
    maximumFeeWei:review.maximumFeeWei,budgetWei:review.feeBudgetWei,reviewHash,
    validUntilUnix:review.validUntil,calldataBytes:(p.data.length-2)/2,unsignedTransactionHash:Transaction.from(p).unsignedHash};
}
export function verifySigned(review,raw) {
  inspect(review);
  check(typeof raw === 'string' && isHexString(raw),'Expected a raw signed transaction.');
  const signed = Transaction.from(raw);
  check(signed.isSigned() && signed.from === review.from && signed.unsignedSerialized === Transaction.from(review.transaction).unsignedSerialized,
    'Signed transaction differs from the reviewed payer, network, nonce, value, deployment/payment data or fee.');
  return signed.hash;
}
export async function status(rpc,review,raw) {
  const id = verifySigned(review,raw);
  await at(rpc);
  const receipt = await rpc('eth_getTransactionReceipt',[id]);
  if (!receipt) return {hash:id,state:(await rpc('eth_getTransactionByHash',[id]))?'pending':'unseen'};
  check(receipt.transactionHash === id && (await rpc('eth_getBlockByNumber',[receipt.blockNumber,false]))?.hash === receipt.blockHash,
    'Receipt is not in the canonical block. Recheck before proceeding.');
  if (BigInt(receipt.status) !== 1n) return {hash:id,state:'reverted',block:receipt.blockNumber};
  if (review.operation.kind === 'deploy') {
    const c = deployment(review.operation.config);
    check(getAddress(receipt.contractAddress) === review.account,'Unexpected mined account address.');
    const state = await attestWallet(rpc,review.account,receipt.blockNumber);
    check(state.publicKey === c.publicKey && state.secondPublicKey === c.secondPublicKey && state.verifier === verifier &&
      state.nativeCosignThreshold === c.nativeCosignThreshold,'Mined account keys differ from review.');
    for (const policy of c.policies) {
      const caps = paymentAbi.decodeFunctionResult('limits',await rpc('eth_call',[{to:review.account,
        data:paymentAbi.encodeFunctionData('limits',[policy.token])},receipt.blockNumber]));
      check(caps[0].toString() === policy.perPayment && caps[1].toString() === policy.perDay,'Mined spending caps differ from review.');
    }
  } else {
    const p = parsePayment(review.operation.request);
    const events = receipt.logs.filter(l => getAddress(l.address) === p.account && l.topics[0] === paymentAbi.getEvent('Paid').topicHash);
    const paid = events.length === 1 && paymentAbi.parseLog(events[0]).args;
    check(paid && paid.digest === paymentDigest(p) && paid.token === p.token && paid.recipient === p.recipient &&
      paid.amount.toString() === p.amount && paid.nonce.toString() === p.nonce,'Mined payment differs from reviewed intent.');
  }
  return {hash:id,state:'mined-and-verified',account:review.account,block:receipt.blockNumber,blockHash:receipt.blockHash,gasUsed:BigInt(receipt.gasUsed).toString()};
}
export async function submit(rpc,review,raw,confirmation,reserve) {
  check(confirmation === review.reviewHash,'Supply the exact reviewed hash before broadcasting.');
  const current = await status(rpc,review,raw);
  if (current.state !== 'unseen') return current;
  const block = await at(rpc);
  const anchor = await rpc('eth_getBlockByNumber',[review.blockNumber,false]);
  check(anchor?.hash === review.blockHash && BigInt(review.validUntil) === BigInt(anchor.timestamp)+900n &&
    BigInt(block.timestamp) <= BigInt(review.validUntil), 'The review expired or its block changed. Prepare a fresh review.');
  check(await accountNonce(rpc,review.from) === review.transaction.nonce,'Payer nonce changed. Reconcile before preparing another transaction.');
  const checked = await operation(rpc,review.operation,review.from,review.transaction.nonce,block);
  check(checked.account === review.account && checked.to === review.transaction.to && checked.data === review.transaction.data,'Rebuilt operation differs.');
  const signed = review.transaction;
  const tx = {from:review.from,data:signed.data,gasPrice:toQuantity(signed.gasPrice),gas:toQuantity(signed.gasLimit),...(checked.to?{to:checked.to}:{})};
  const [estimated,balance,market] = await Promise.all([rpc('eth_estimateGas',[tx]),
    rpc('eth_getBalance',[review.from,'pending']),rpc('eth_gasPrice',[])]);
  check(BigInt(estimated) <= BigInt(signed.gasLimit) && BigInt(market) <= BigInt(signed.gasPrice) &&
    BigInt(balance) >= BigInt(review.maximumFeeWei),'The reviewed fee, gas limit or balance no longer covers the call.');
  await reserve(current.hash,review.reviewHash);
  const published = await rpc('eth_sendRawTransaction',[raw]);
  check(published === current.hash,'RPC returned a different transaction hash. Reconcile the journal before proceeding.');
  return {hash:published,state:'submitted'};
}
