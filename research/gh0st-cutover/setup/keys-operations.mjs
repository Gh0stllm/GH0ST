import {getAddress, Interface, TypedDataEncoder, keccak256} from 'ethers';
import {prepareAction, inspectAction, matchesRuntime, VERIFIER, VERIFIER_HASH} from '../controls/action.mjs';
import pins from '../controls/runtime-pins.json' with {type:'json'};
import {chainId,nonzeroAddress,requireValue} from './keys.mjs';

const wordGroup = starts=>starts.map(start=>({start,length:32}));
export const mintRuntime={bytes:2047,maskedRuntimeKeccak:'0xc6aa5549e3ce84ff8cbeba8baf44e20299fa180cee83c99351597753615405a1',
  immutableReferences:{token:wordGroup([139,833,1861]),ownerECDSA:wordGroup([270,1220]),pqPublicKey:wordGroup([370,748]),verifier:wordGroup([549,1469])}};
const fields = [{name:'token',type:'address'},{name:'recipient',type:'address'},{name:'amount',type:'uint256'},{name:'nonce',type:'uint256'},{name:'expiry',type:'uint256'}];
const mintAbi=new Interface(['function token() view returns(address)','function verifier() view returns(address)','function pqPublicKey() view returns(bytes32)',
  'function ownerECDSA() view returns(address)','function nextNonce() view returns(uint256)','function mintDigest((address recipient,uint256 amount,uint256 nonce,uint256 expiry)) view returns(bytes32)']);
function uint(value,name) {
  requireValue(typeof value==='string' && /^(0|[1-9][0-9]{0,77})$/.test(value) && BigInt(value)<(1n<<256n),'Invalid '+name+'. Use whole token base units and integer strings.');
  return value;
}
export function prepareOperation(draft) {
  if(draft?.kind!=='cutover-mint-draft') {
    const a=prepareAction(draft); requireValue(a.digest,'An emergency pause uses only the responder wallet.'); return a;
  }
  const keys=['schemaVersion','kind','chainId','controller','token','recipient','amount','nonce','expiry'];
  requireValue(draft.schemaVersion===1 && draft.chainId===chainId && Object.keys(draft).sort().join('|')===keys.sort().join('|'),'Invalid Robinhood mint draft.');
  const controller=nonzeroAddress(draft.controller),target=nonzeroAddress(draft.token);
  const payload={token:target,recipient:nonzeroAddress(draft.recipient),amount:uint(draft.amount,'mint amount'),nonce:uint(draft.nonce,'nonce'),expiry:uint(draft.expiry,'expiry')};
  requireValue(BigInt(payload.amount)>0n,'Mint amount must be positive.');
  const domain={name:'GH0ST Cutover',version:'1',chainId,verifyingContract:controller};
  return {action:'mint',controller,target,payload,digest:TypedDataEncoder.hash(domain,{Mint:fields},payload)};
}
export async function inspectOperation(action,rpc) {
  if(action.action!=='mint')return inspectAction(action,rpc,pins.ControlsController);
  requireValue(BigInt(await rpc('eth_chainId',[]))===BigInt(chainId),'Expected Robinhood mainnet.');
  const block=await rpc('eth_getBlockByNumber',['latest',false]);const tag=block?.number;
  requireValue(tag && block.hash && block.timestamp,'Robinhood did not return a review block.');
  const read=async(name,args=[])=>mintAbi.decodeFunctionResult(name,await rpc('eth_call',[{to:action.controller,data:mintAbi.encodeFunctionData(name,args)},tag]))[0];
  requireValue(matchesRuntime(await rpc('eth_getCode',[action.controller,tag]),mintRuntime),'Mint controller code does not match Cutover.');
  const p=action.payload;
  const [token,verifier,pk,owner,nonce,chainDigest]=await Promise.all([read('token'),read('verifier'),read('pqPublicKey'),read('ownerECDSA'),read('nextNonce'),read('mintDigest',[[p.recipient,p.amount,p.nonce,p.expiry]])]);
  requireValue(token===action.target && nonce===BigInt(p.nonce) && chainDigest===action.digest && BigInt(p.expiry)>=BigInt(block.timestamp),'Mint controller, nonce, digest or expiry differs from the review.');
  requireValue(getAddress(verifier)===VERIFIER && keccak256(await rpc('eth_getCode',[verifier,tag]))===VERIFIER_HASH,'Unexpected post-quantum verifier.');
  requireValue((await rpc('eth_getBlockByNumber',[tag,false]))?.hash===block.hash,'Review block changed. Read the chain again.');
  return {pk,owner,blockNumber:Number(BigInt(tag))};
}
