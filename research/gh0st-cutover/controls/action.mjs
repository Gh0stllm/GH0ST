// Shared by the operator CLI and the browser. Only these six named actions can be assembled.
import { Interface, TypedDataEncoder, ZeroAddress, getAddress, getBytes, isHexString, keccak256, verifyTypedData } from 'ethers';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import { domain, types, MINTER_ROLE } from './typed.mjs';

export const CHAIN = 4663;
export const VERIFIER = '0x891B273174f1F29653841Ff209111227cc3b7d72';
export const VERIFIER_HASH = '0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
export const iface = new Interface([
  'function target() view returns(address)', 'function ownerECDSA() view returns(address)',
  'function pqPublicKey() view returns(bytes32)', 'function verifier() view returns(address)',
  'function domainSeparator() view returns(bytes32)', 'function nextNonce() view returns(uint256)',
  'function authority() view returns(address)', 'function responder() view returns(address)',
  'function pauseEpoch() view returns(uint256)', 'function paused() view returns(bool)', 'function pause()',
  'function executeUpgrade(address,bytes32,bytes,uint256,uint256,bytes,bytes)',
  'function executeMintRole(address,bool,uint256,uint256,bytes,bytes)',
  'function executeFee(uint16,address,uint256,uint256,bytes,bytes)',
  'function executeReopen(uint256,uint256,uint256,bytes,bytes)'
]);
const fields = {
  upgrade:['implementation','codeHash','initData'],grant:['account'],revoke:['account'],
  fee:['bps','recipient'],pause:[],reopen:['pauseEpoch']
};

export function expect(condition,message) { if (!condition) throw Error(message); }
const address = value => {
  expect(typeof value==='string','Enter a complete wallet or contract address.');
  const result=getAddress(value);
  expect(result!==ZeroAddress,'The zero address cannot authorize or receive this action.');
  return result;
};
const uint = (value,label,max=(1n<<256n)-1n) => {
  expect(typeof value==='string' && /^(0|[1-9][0-9]{0,77})$/.test(value) && BigInt(value)<=max,'Invalid '+label+'.');
  return value;
};
function exactFields(obj,names) {
  expect(obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).sort().join('|')===[...names].sort().join('|'),'Draft has missing or unexpected fields.');
}

export function prepareAction(draft) {
  expect(draft?.schemaVersion===1 && draft.kind==='cutover-controls-draft' && draft.chainId===CHAIN,'Expected a Robinhood Cutover Controls draft.');
  const action=draft.action;
  expect(typeof action==='string' && Object.hasOwn(fields,action),'Unsupported action.');
  const isPause=action==='pause';
  exactFields(draft,['schemaVersion','kind','chainId','controller','proxy','action','params',...(isPause?[]:['nonce','expiry'])]);
  exactFields(draft.params,fields[action]);
  const controller=address(draft.controller),target=address(draft.proxy),input=draft.params;
  expect(controller!==target,'The controller and target must be different.');
  if(isPause) return {action,controller,target,method:'pause',args:[],to:target,typedData:null,digest:null};
  const nonce=uint(draft.nonce,'nonce'), expiry=uint(draft.expiry,'expiry');
  let primaryType,method,args,payload;
  switch(action) {
    case 'upgrade': {
      const implementation=address(input.implementation);
      expect(isHexString(input.codeHash,32),'The implementation runtime hash must be 32 bytes.');
      expect(typeof input.initData==='string' && /^0x(?:[0-9a-f]{2})*$/i.test(input.initData),'Initialization calldata must contain complete hex bytes.');
      const codeHash=input.codeHash.toLowerCase(), initHash=keccak256(input.initData);
      primaryType='Upgrade';method='executeUpgrade';args=[implementation,codeHash,input.initData];
      payload={target,implementation,codeHash,initHash,nonce,expiry};break;
    }
    case 'grant':
    case 'revoke': {
      const account=address(input.account),enabled=action==='grant';
      primaryType='MintRole';method='executeMintRole';args=[account,enabled];
      payload={target,role:MINTER_ROLE,account,enabled,nonce,expiry};break;
    }
    case 'fee': {
      const feeBps=uint(input.bps,'fee (maximum 100 basis points)',100n),recipient=address(input.recipient);
      primaryType='Fee';method='executeFee';args=[feeBps,recipient];
      payload={target,feeBps,recipient,nonce,expiry};break;
    }
    case 'reopen': {
      const pauseEpoch=uint(input.pauseEpoch,'pause epoch');
      primaryType='Reopen';method='executeReopen';args=[pauseEpoch];
      payload={target,pauseEpoch,nonce,expiry};break;
    }
  }
  const signingDomain=domain(CHAIN,controller),schema={[primaryType]:types[primaryType]};
  const digest=TypedDataEncoder.hash(signingDomain,schema,payload);
  const typedData=TypedDataEncoder.getPayload(signingDomain,schema,payload);
  return {action,controller,target,primaryType,method,args:[...args,nonce,expiry],to:controller,domain:signingDomain,schema,payload,typedData,digest};
}

export function assemble(action,state,ecdsa,pq) {
  if(action.action==='pause') return {to:action.target,value:'0x0',data:iface.encodeFunctionData('pause')};
  expect(isHexString(ecdsa,65) && verifyTypedData(action.domain,action.schema,action.payload,ecdsa)===getAddress(state.owner),'Wallet signature does not match this action and configured owner.');
  expect(isHexString(pq,7856) && slh.verify(getBytes(pq),getBytes(action.digest),getBytes(state.pk)),'Post-quantum signature does not match this action and configured key.');
  return {to:action.controller,value:'0x0',data:iface.encodeFunctionData(action.method,[...action.args,ecdsa,pq])};
}

export function matchesRuntime(code,pin) {
  if (!isHexString(code,true) || code.length!==2+2*pin.bytes) return false;
  const bytes=getBytes(code);
  for(const group of Object.values(pin.immutableReferences)) {
    const first=group[0], expected=code.slice(2+2*first.start,2+2*(first.start+first.length)).toLowerCase();
    for(const {start,length} of group) {
      if(code.slice(2+2*start,2+2*(start+length)).toLowerCase()!==expected) return false;
      bytes.fill(0,start,start+length);
    }
  }
  return keccak256(bytes)===pin.maskedRuntimeKeccak;
}

export async function inspectAction(action,rpc,controllerPin) {
  expect(BigInt(await rpc('eth_chainId',[]))===BigInt(CHAIN),'Select Robinhood Chain mainnet (4663).');
  const block=await rpc('eth_getBlockByNumber',['latest',false]);
  expect(block?.number && block.hash && block.timestamp,'Robinhood did not return a block.');
  const tag=block.number;
  const code=addr=>rpc('eth_getCode',[addr,tag]);
  const read=async(to,name)=>iface.decodeFunctionResult(name,await rpc('eth_call',[{to,data:iface.encodeFunctionData(name)},tag]))[0];
  expect(matchesRuntime(await code(action.controller),controllerPin),'Controller code does not match this release of GH0ST Cutover Controls.');
  const [target,authority,v,owner,pk,responder,paused,epoch,nonce,separator]=await Promise.all([
    read(action.controller,'target'),read(action.target,'authority'),read(action.controller,'verifier'),read(action.controller,'ownerECDSA'),read(action.controller,'pqPublicKey'),
    read(action.target,'responder'),read(action.target,'paused'),read(action.target,'pauseEpoch'),read(action.controller,'nextNonce'),read(action.controller,'domainSeparator')
  ]);
  expect(target===action.target && authority===action.controller,'The target and controller have not completed this authority handoff.');
  expect(v===getAddress(VERIFIER) && keccak256(await code(v))===VERIFIER_HASH,'Unexpected post-quantum verifier.');
  expect(separator===TypedDataEncoder.hashDomain(domain(CHAIN,action.controller)),'Unexpected signature domain.');
  if (action.action==='pause') expect(!paused,'The target is already paused.');
  else {
    expect(nonce===BigInt(action.payload.nonce),'The current nonce is '+nonce+'. Create a new draft.');
    expect(BigInt(block.timestamp)<=BigInt(action.payload.expiry),'This approval has expired.');
    if(action.action==='reopen') expect(paused && epoch===BigInt(action.payload.pauseEpoch),'The current pause cycle does not match the draft.');
    if(action.action==='upgrade') {
      const implementationCode=await code(action.payload.implementation);
      expect(implementationCode!=='0x' && keccak256(implementationCode)===action.payload.codeHash,'Deployed implementation code differs from the draft.');
    }
  }
  const checked=await rpc('eth_getBlockByNumber',[tag,false]);
  expect(checked?.hash===block.hash,'The block changed during review. Check again.');
  return {owner,pk,responder,paused,pauseEpoch:String(epoch),nextNonce:String(nonce),blockNumber:Number(BigInt(tag)),blockHash:block.hash};
}
