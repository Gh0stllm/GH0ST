// Read-only Robinhood authority evidence. An advertised role or getter does not prove
// the token actually uses it to authorize minting. Interpretation belongs to the caller.
const endpoints = [
  'https://rpc.mainnet.chain.robinhood.com',
  'https://robinhood.drpc.org',
  'https://robinhood.api.pocket.network'
];
const slots = {
  implementation: '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
  admin: '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103',
  beacon: '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50'
};
const selectors = {
  minter:'0x07546172', owner:'0x8da5cb5b', token:'0xfc0c546a',
  mintRole:'0xd5391393', roleAdmin:'0x248a9ca3', members:'0xca15c873',
  member:'0x9010d07c', hasRole:'0x91d14854', supports:'0x01ffc9a7',
  implementation:'0x5c60da1b', proxiableUUID:'0x52d1902d', defaultAdmin:'0x84ef8ffc',
  supplyControl:'0x4a254dfe', supplyControllerAddresses:'0x6190bfb0', supplyManagerRole:'0x9d204985'
};
const roleGranted = '0x2f8788117e7eff1d82e926ec794901d17c78024a50270940304540a733656f0d';
const usualMintRole = '0x9f2df0fed2c77648de5860a4cc508cd0818c85b8b8a1ab4ceeef8d981c8956a6';
const zeroAddress = '0x' + '0'.repeat(40);
const zeroRole = '0x' + '0'.repeat(64);
const maxMembers = 16;
const addressPattern = /^0x[0-9a-f]{40}$/i;
const isWord = x => typeof x === 'string' && /^0x[0-9a-f]{64}$/i.test(x);
const word = x => isWord(x) ? x.toLowerCase() : null;
const bytes = x => typeof x === 'string' && /^0x(?:[0-9a-f]{2})*$/i.test(x) ? x.toLowerCase() : null;
const asAddress = x => isWord(x) && /^0x0{24}/i.test(x) ? '0x' + x.slice(26).toLowerCase() : null;
const asBool = x => isWord(x) && BigInt(x) <= 1n ? BigInt(x) === 1n : null;
const asUint = x => isWord(x) ? BigInt(x) : null;
const nonzero = x => x && x !== zeroAddress ? x : null;
const arg = x => x.replace(/^0x/, '').padStart(64,'0');
const hash = x => typeof x === 'string' && /^0x[0-9a-f]{64}$/i.test(x);
const hexNumber = n => '0x' + n.toString(16);
function blockNumber(x) {
  if (typeof x !== 'string' || !/^0x[0-9a-f]+$/i.test(x)) return null;
  const n = Number(BigInt(x));
  return Number.isSafeInteger(n) ? n : null;
}
function boundedSignal(signal, ms) {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([timeout,signal]) : timeout;
}
async function json(response) {
  if (!response.ok || Number(response.headers.get('content-length')) > 2_000_000) throw Error('Unavailable provider response');
  const text = await response.text();
  if (text.length > 2_000_000) throw Error('Provider response too large');
  return JSON.parse(text);
}
function transport(url,signal) {
  let id = 0;
  return async (method,params) => {
    // Only fixed read methods are called by collectAuthority. No user-supplied RPC URL or calldata.
    const request = ++id;
    const response = await fetch(url,{method:'POST',headers:{'content-type':'application/json'},
      cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
      signal:boundedSignal(signal,7000),body:JSON.stringify({jsonrpc:'2.0',id:request,method,params})});
    const reply = await json(response);
    if (reply.id !== request || reply.jsonrpc !== '2.0') throw Error('Invalid RPC response');
    if (reply.error) {
      const error = Error('RPC read failed');
      error.reverted = reply.error.code === 3 || /execution reverted|vm execution error.*revert/i.test(String(reply.error.message));
      throw error;
    }
    if (!Object.hasOwn(reply,'result')) throw Error('Missing RPC result');
    return reply.result;
  };
}
async function indexedGrants(address,role,height,signal) {
  const query = new URLSearchParams({module:'logs',action:'getLogs',address,topic0:roleGranted,topic1:role,
    topic0_1_opr:'and',fromBlock:'0',toBlock:String(height)});
  const response = await fetch('https://robinhoodchain.blockscout.com/api?' + query,
    {cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:boundedSignal(signal,3500)});
  const data = await json(response);
  return Array.isArray(data.result) ? data.result : [];
}
async function inGroups(items,task) {
  const out = [];
  for (let i=0; i<items.length; i+=4) out.push(...await Promise.all(items.slice(i,i+4).map(task)));
  return out;
}
function cloneTarget(code) {
  // Exact canonical ERC-1167 runtime. Variants stay unknown.
  const match = /^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/.exec(code);
  return match ? nonzero('0x'+match[1]) : null;
}
function addressList(raw) {
  if (typeof raw!=='string' || raw.length<130 || raw.length>130+64*maxMembers ||
      !/^0x[0-9a-f]+$/i.test(raw) || BigInt('0x'+raw.slice(2,66))!==32n) return null;
  const size=BigInt('0x'+raw.slice(66,130));
  if (size>BigInt(maxMembers) || raw.length!==130+64*Number(size)) return null;
  const out=[];
  for(let start=130;start<raw.length;start+=64) {
    const item=asAddress('0x'+raw.slice(start,start+64));
    if(!item || item===zeroAddress || out.includes(item)) return null;
    out.push(item);
  }
  return out;
}

async function inspect(address,rpc,discover,signal) {
  const [network,block] = await Promise.all([rpc('eth_chainId',[]),rpc('eth_getBlockByNumber',['latest',false])]);
  if (blockNumber(network)!==4663) throw Error('Provider is on a different chain.');
  const height = blockNumber(block?.number), timestamp = blockNumber(block?.timestamp);
  if (height===null || timestamp===null || !hash(block?.hash)) throw Error('Unable to pin a Robinhood block.');
  const tag=hexNumber(height), code=bytes(await rpc('eth_getCode',[address,tag]));
  if (code===null) throw Error('No valid contract-code response.');
  const pinned=async()=> {
    signal?.throwIfAborted();
    const current=await rpc('eth_getBlockByNumber',[tag,false]);
    if (blockNumber(current?.number)!==height || current.hash?.toLowerCase()!==block.hash.toLowerCase())
      throw Error('The selected block changed. Retry the check.');
  };
  const result={address,chainId:4663,blockNumber:height,blockHash:block.hash,observedAt:new Date(timestamp*1000).toISOString(),
    code,contract:code!=='0x',minter:null,minterCode:null,minterToken:null,owner:null,mintRole:null,adminRole:null,supplyPolicy:null,
    proxy:{implementation:null,admin:null,beacon:null,beaconImplementation:null,beaconOwner:null,adminOwner:null,
      cloneImplementation:null,effectiveImplementation:null,implementationCode:null,uups:null,slotReads:{}},reads:{},warnings:[]};
  if (!result.contract) { await pinned(); return result; }
  const {proxy,reads,warnings}=result;
  const cache=new Map();
  // Cache keys include the pinned block and all parameters. Multiple role lookups can share the same read.
  async function read(method,params,decode,label) {
    signal?.throwIfAborted();
    const key=JSON.stringify([method,params]);
    if (!cache.has(key)) cache.set(key,rpc(method,params));
    try {
      const raw=await cache.get(key);
      const value=decode(raw);
      if (label) reads[label]=value!==null?'ok':raw==='0x'?'empty':'malformed';
      return value;
    } catch(error) {
      signal?.throwIfAborted();
      if (label) reads[label]=error.reverted?'reverted':'unavailable';
      return null;
    }
  }
  const view=(to,data,decode,label)=>read('eth_call',[{to,data},tag],decode,label);
  const getCode=(to,label)=>read('eth_getCode',[to,tag],bytes,label);
  const supports=id=>view(address,selectors.supports+id.padEnd(64,'0'),asBool);
  const storage=async name=>{
    const label='slot.'+name;
    const value=await read('eth_getStorageAt',[address,slots[name],tag],asAddress,label);
    proxy.slotReads[name]=reads[label];
    proxy[name]=nonzero(value);
  };
  const [minter,owner,advertised]=await Promise.all([
    view(address,selectors.minter,asAddress,'minter'),view(address,selectors.owner,asAddress,'owner'),
    view(address,selectors.mintRole,word,'mintRole'),...Object.keys(slots).map(storage)
  ]);
  result.minter=minter; result.owner=owner;
  // ERC-165 declarations are supplementary evidence. Reject contracts that answer yes to every interface.
  const [erc165,invalid,access]=await Promise.all([supports('01ffc9a7'),supports('ffffffff'),supports('7965db0b')]);
  const accessControl=erc165===true && invalid===false && access===true;
  result.accessControl=accessControl;
  async function inspectProxy() {
    proxy.cloneImplementation=cloneTarget(code);
    const [onBeacon,beaconOwner,adminOwner]=await Promise.all([
      proxy.beacon&&view(proxy.beacon,selectors.implementation,asAddress,'beaconImplementation'),
      proxy.beacon&&view(proxy.beacon,selectors.owner,asAddress,'beaconOwner'),
      proxy.admin&&view(proxy.admin,selectors.owner,asAddress,'adminOwner')
    ]);
    proxy.beaconImplementation=nonzero(onBeacon); proxy.beaconOwner=beaconOwner; proxy.adminOwner=adminOwner;
    const mechanisms=[proxy.cloneImplementation,proxy.implementation,proxy.beacon].filter(Boolean);
    if (mechanisms.length>1) {warnings.push('Several proxy mechanisms were reported. The active implementation is unresolved.');return;}
    proxy.effectiveImplementation=proxy.implementation || proxy.cloneImplementation || proxy.beaconImplementation;
    if(proxy.effectiveImplementation) {
      proxy.implementationCode=await getCode(proxy.effectiveImplementation,'implementationCode');
      const uuid=await view(proxy.effectiveImplementation,selectors.proxiableUUID,word,'proxiableUUID');
      proxy.uups=uuid===null?null:uuid===slots.implementation;
    }
  }
  async function inspectMinter() {
    if (!nonzero(minter)) return;
    result.minterCode=await getCode(minter,'minterCode');
    if (result.minterCode && result.minterCode!=='0x') result.minterToken=await view(minter,selectors.token,asAddress,'minterToken');
  }
  async function inspectSupplyPolicy() {
    // This deployment's additional view interfaces. The display layer verifies BOTH runtimes
    // before treating the results as source-backed mint or upgrade permissions.
    if(proxy.effectiveImplementation!=='0x68184c449e1a8f34fa18d289737129fd27b66f8f') return;
    const [admin,controller]=await Promise.all([
      view(address,selectors.defaultAdmin,asAddress,'supplyPolicyAdmin'),
      view(address,selectors.supplyControl,asAddress,'supplyController')
    ]);
    const [adminConfirmed,reportedMinters]=await Promise.all([
      nonzero(admin) ? view(address,selectors.hasRole+arg(zeroRole)+arg(admin),asBool,'supplyPolicyAdminConfirmed') : null,
      nonzero(controller) ? view(controller,selectors.supplyControllerAddresses,addressList,'reportedSupplyMinters') : null
    ]);
    const policy={admin,controller,adminConfirmed,reportedMinters,managerRole:null,managerAdminRole:null,policyAdmin:null,reportedManagers:[]};
    result.supplyPolicy=policy;
    if(!nonzero(controller))return;
    const [managerRole,defaultAdmin]=await Promise.all([
      view(controller,selectors.supplyManagerRole,word,'supplyManagerRole'),
      view(controller,selectors.defaultAdmin,asAddress,'supplyDefaultAdmin')
    ]);
    if(!managerRole || managerRole===zeroRole)return;
    policy.managerRole=managerRole;
    const managerAdmin=await view(controller,selectors.roleAdmin+arg(managerRole),word,'supplyManagerAdminRole');
    policy.managerAdminRole=managerAdmin;
    const hasRole=(role,account)=>view(controller,selectors.hasRole+arg(role)+arg(account),asBool);
    const candidates=new Set([defaultAdmin,admin,...(reportedMinters||[])].filter(nonzero));
    const [confirmed,managers]=await Promise.all([
      managerAdmin && nonzero(defaultAdmin) ? hasRole(managerAdmin,defaultAdmin) : false,
      inGroups([...candidates],async candidate=>await hasRole(managerRole,candidate)===true?candidate:null)
    ]);
    if(confirmed===true)policy.policyAdmin=defaultAdmin;
    policy.reportedManagers=managers.filter(Boolean);
  }
  async function inspectRoles() {
    const roleId=advertised && (advertised!==zeroRole || accessControl) ? advertised : accessControl ? usualMintRole : null;
    if (!roleId) return;
    const basis=roleId===advertised?'advertised':'conventional';
    const adminId=await view(address,selectors.roleAdmin+arg(roleId),word,'roleAdmin');
    // A role constant alone is useful evidence, but it need not be a mint authorization check.
    const enumInterface=accessControl && await supports('5a05180f')===true;
    const roles=new Map();
    async function inspectRole(id) {
      const role={id,basis:id===roleId?basis:'getRoleAdmin',count:null,holders:[],complete:false,source:'unavailable'};
      const count=await view(address,selectors.members+arg(id),asUint);
      if (count!==null) role.count=count.toString();
      const valid=async account=>await view(address,selectors.hasRole+arg(id)+arg(account),asBool)===true;
      if (count!==null && count>0n) {
        const size=Number(count>BigInt(maxMembers)?BigInt(maxMembers):count);
        const list=await inGroups(Array.from({length:size},(_,i)=>i),i=>
          view(address,selectors.member+arg(id)+arg(i.toString(16)),asAddress));
        const unique=[...new Set(list.filter(Boolean))];
        const members=await inGroups(unique,async account=>await valid(account)?account:null);
        role.holders=members.filter(Boolean);
        role.complete=enumInterface && count===BigInt(role.holders.length);
        role.source='enumeration';
        if(role.holders.length) return role;
      }
      if (count===0n && enumInterface) {role.complete=true;role.source='enumeration';return role;}
      const first=Math.max(0,height-499);
      const filter={address,fromBlock:hexNumber(first),toBlock:tag,topics:[roleGranted,id]};
      // Older indexed logs are candidate hints only. Every displayed address must pass hasRole at this block.
      const [recent,older,defaultAdmin]=await Promise.all([
        read('eth_getLogs',[filter],x=>Array.isArray(x)?x:null),
        discover ? discover(address,id,height,signal).catch(()=>[]) : [],
        id===zeroRole ? view(address,selectors.defaultAdmin,asAddress) : null
      ]);
      signal?.throwIfAborted();
      const candidates=new Set([nonzero(defaultAdmin),nonzero(owner),nonzero(minter)].filter(Boolean));
      for(const log of [...(recent||[]),...(Array.isArray(older)?older:[])]) {
        if (candidates.size>=maxMembers) break;
        if (log?.removed || log?.address?.toLowerCase()!==address || log.topics?.[0]?.toLowerCase()!==roleGranted ||
            log.topics?.[1]?.toLowerCase()!==id || !isWord(log.topics?.[2])) continue;
        const member=asAddress(log.topics[2]);
        if(member) candidates.add(member);
      }
      const confirmed=await inGroups([...candidates],async account=>await valid(account)?account:null);
      role.holders=[...new Set([...role.holders,...confirmed.filter(Boolean)])];
      role.source=recent!==null || role.holders.length?'grants-and-membership':'unavailable';
      return role;
    }
    function details(id) {if(!roles.has(id))roles.set(id,inspectRole(id));return roles.get(id);}
    [result.mintRole,result.adminRole]=await Promise.all([details(roleId),adminId?details(adminId):null]);
    if(result.mintRole && !result.mintRole.complete || result.adminRole && !result.adminRole.complete)
      warnings.push('Role membership may be incomplete. Only accounts confirmed by hasRole at this block are listed.');
  }
  await Promise.all([inspectProxy().then(inspectSupplyPolicy),inspectMinter(),inspectRoles()]);
  if (Object.values(proxy.slotReads).some(x=>x!=='ok')) warnings.push('Some standard proxy slots could not be read.');
  await pinned();
  return result;
}

export async function collectAuthority(input,options={}) {
  const address=typeof input==='string'?input.trim().toLowerCase():'';
  if (!addressPattern.test(address)) throw Error('Enter a 0x address with 40 hexadecimal characters.');
  const {signal,rpc}=options;
  signal?.throwIfAborted();
  if(rpc) return inspect(address,rpc,options.discoverGrants,signal);
  for (const endpoint of endpoints) {
    try {return await inspect(address,transport(endpoint,signal),indexedGrants,signal);}
    catch {signal?.throwIfAborted();}
  }
  throw Error('Robinhood RPC could not confirm a consistent block. Try again.');
}

// A project-specific mint controller can differ in its four immutable values. Bind the extra
// bytecode reads to the original report's canonical block; no wallet or mutable RPC method is used.
export async function mintEnrollmentCode(f,authority,verifier,{rpc,signal}={}){
  const tag=hexNumber(f.blockNumber);
  async function run(readRpc){
    const pin=async()=>{
      const b=await readRpc('eth_getBlockByNumber',[tag,false]);
      if(b?.hash?.toLowerCase()!==f.blockHash||blockNumber(b.number)!==f.blockNumber)throw Error('The authority evidence block changed.');
    };
    if(blockNumber(await readRpc('eth_chainId',[]))!==4663)throw Error('Select Robinhood mainnet.');
    await pin();
    const pair=await Promise.all([authority,verifier].map(a=>readRpc('eth_getCode',[a,tag])));
    if(pair.some(v=>bytes(v)===null))throw Error('Incomplete code response.');
    await pin();return pair;
  }
  if(rpc)return run(rpc);
  for(const endpoint of endpoints){
    try{return await run(transport(endpoint,signal));}
    catch{signal?.throwIfAborted();}
  }
  throw Error('Robinhood could not pin the mint controller and verifier. Retry this check.');
}
