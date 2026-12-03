// Public, read-only policy interpretation. Getter or ABI names alone never establish enforcement.
import { collectAuthority, mintEnrollmentCode } from './authority-chain.js';
import { assessControlsAuthority } from './controls-authority.js';
import { classifyRuntime, CUTOVER_CONTROLLER_TOKEN } from './authority-code.js';

const explorer = 'https://robin.etherscan.io';
const repository = 'https://repo.sourcify.dev/4663/';
const titles = ['Who can mint?', 'Who can give the role back?', 'Can an upgrade bypass both keys?'];
const proxyStandard = {label:'ERC-1967 proxy slots', url:'https://eips.ethereum.org/EIPS/eip-1967'};
const sameAddress = (a,b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
const exists = value => typeof value === 'string' && /^0x[0-9a-f]{40}$/i.test(value) && !/^0x0{40}$/i.test(value);
const item = (label,address) => exists(address) ? {label,address} : null;
const evidence = profile => profile?.sourceUrl ? [{label:'Reviewed contract source',url:profile.sourceUrl}] : [];
const card = (index,status,description,addresses=[],sources=[]) => ({
  title: titles[index], status, description, addresses:addresses.filter(Boolean), sources
});

// These hashes identify the paired Robinhood USDG proxy and the reviewed version of its implementation.
// The verified USDG code delegates its mint policy to supplyControl and restricts upgrades to DEFAULT_ADMIN_ROLE.
const usdgProxy = '0xc85d18dc1e49769e01f9f88981176e213b2bc24d2f14d33a81d54bc06579f6db';
const usdgLogic = '0x0d8203b94e33c2458a137c0c70d2491f3625837405a74fd332f4cba5a979c372';
const reviewedUSDG = '0x68184c449e1a8f34fa18d289737129fd27b66f8f';

async function interfaceAt(address,code,signal) {
  if (!exists(address) || !code || code === '0x') return null;
  try {
    const timeout = AbortSignal.timeout(3500);
    const response = await fetch('https://sourcify.dev/server/v2/contract/4663/'+address+'?fields=abi,runtimeBytecode.onchainBytecode',{
      signal:signal ? AbortSignal.any([signal,timeout]) : timeout, credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'
    });
    if (!response.ok || Number(response.headers.get('content-length'))>500000) return null;
    const reader=response.body.getReader();
    const decoder=new TextDecoder();
    let body='', size=0;
    for (;;) {
      const chunk=await reader.read();
      if (chunk.done) break;
      size+=chunk.value.length;
      if (size>500000) {await reader.cancel();return null;}
      body+=decoder.decode(chunk.value,{stream:true});
    }
    const doc=JSON.parse(body+decoder.decode());
    if (Number(doc.chainId)!==4663 || !sameAddress(doc.address,address) || !['exact_match','match'].includes(doc.runtimeMatch)
       || doc.runtimeBytecode?.onchainBytecode?.toLowerCase()!==code.toLowerCase() || !Array.isArray(doc.abi)) return null;
    const mintFunctions=new Set(['mint','bridgeMint','deposit','increaseSupply','increaseSupplyToAddress','issue']);
    const names=[...new Set(doc.abi.filter(f=>f.type==='function' && mintFunctions.has(f.name)).map(f=>f.name))];
    return {names, source:{label:'Matching contract interface',url:repository+address}};
  } catch { signal?.throwIfAborted(); return null; }
}

function fixedSupply(profile) {
  const source=evidence(profile);
  return {
    summary:'This token has no mint role to move to Cutover. Its supply was issued when it was created.',
    cards:[
      card(0,'No further minting','The reviewed launcher code issues the supply in the constructor. Holders may burn their tokens.',[],source),
      card(1,'No role to grant','The token has no function that can create or restore mint permission.'),
      card(2,'No token upgrade path','The matched token is deployed directly and its code provides no upgrade mechanism.')
    ]
  };
}

function cutoverToken(f,profile,minterProfile) {
  const controller = minterProfile?.kind==='cutover-controller' && sameAddress(f.address,CUTOVER_CONTROLLER_TOKEN) &&
    sameAddress(f.minterToken,f.address);
  const minter=[item('Current minter',f.minter)];
  if (controller) return {
    summary:'Cutover is already active. The sole minter requires a wallet signature and a post-quantum signature for the same mint.',
    cards:[
      card(0,'Two keys required','Only this controller can mint. It verifies both signatures before calling the token.',minter,evidence(minterProfile)),
      card(1,'No handback path','Only the current minter can transfer the role. The controller exposes no way to make that transfer.',[],evidence(profile)),
      card(2,'No contract upgrade path','The token and its mint controller are direct deployments. The controller also checks the verifier’s code hash on every mint.',[],evidence(minterProfile))
    ]
  };
  const known=exists(f.minter);
  return {
    summary:known?'This token supports a mint-role handoff. Its current minter must be able to authorize the transfer.':'This code supports a mint-role handoff. The current minter could not be established.',
    cards:[
      card(0,known?'Single minter':'Minter unresolved','The matched token code restricts minting to the address held in minter().',minter,evidence(profile)),
      card(1,'Current minter only','The same address controls transferMinter(). The token has no separate role administrator.',minter),
      card(2,'Token code is fixed','The token has no upgrade path. Any permissions or upgrade mechanism of its current minter need a separate review.')
    ]
  };
}

function supplyControlled(f) {
  const p=f.supplyPolicy||{};
  const source=[{label:'Verified USDG implementation',url:repository+reviewedUSDG}];
  const addresses=[item('Supply-control contract',p.controller),...(p.reportedMinters||[]).map(a=>item('Reported supply controller',a))];
  const managers=(p.reportedManagers||[]).map(a=>item('Confirmed manager-role member',a));
  const grant=p.policyAdmin
    ? card(1,'Manager-role administrator found','The external policy reports a supply-controller manager role. The administrator below holds the role that can grant that manager role under standard access control. Review the policy contract for other paths to restore minting.',
        [item('Supply-control contract',p.controller),item('Confirmed manager-role administrator',p.policyAdmin),...managers],source)
    : card(1,'External permissions need review','Mint access is managed by the supply-control system. Review its manager permissions before a handoff.',
        [item('Supply-control contract',p.controller),...managers],source);
  return {
    summary:'This implementation uses an external supply-control contract and has a separate upgrade authority. A mint-role handoff alone would leave that upgrade path in place.',
    cards:[
      card(0,'External mint policy','The mint function asks the supply-control contract whether this caller can mint this amount to this recipient. Listed callers may have individual restrictions.',addresses,source),
      grant,
      card(2,'Upgrade can change mint rules','The current implementation grants upgrades and changes to its delegated functions to DEFAULT_ADMIN_ROLE. Its holder can replace the mint rules. The signing policy of that holder needs separate verification.',[
        p.adminConfirmed===true ? item('Confirmed default administrator',p.admin) : item('Reported default administrator',p.admin),
        item('Current implementation',f.proxy.effectiveImplementation)
      ],source)
    ]
  };
}

function genericMint(f,abi) {
  const r=f.mintRole;
  const addresses=[item('Reported minter',f.minter),...(r?.holders||[]).map(a=>item('Confirmed role member',a))];
  const names=abi?.names?.length?' Its verified interface includes '+abi.names.map(n=>n+'()').join(', ')+'.':'';
  let status='Mint authority unresolved', detail='The available evidence does not establish who can issue new tokens.';
  if (exists(f.minter)) {
    status='Minter reported';
    detail='The minter() getter returned the address shown. The mint function’s access checks still need source review.';
  } else if (r) {
    status=r.basis==='advertised'?'Mint role reported':'Standard role checked';
    detail=r.basis==='advertised'?'The contract reports a MINTER_ROLE identifier.':'The contract reports access control. The checker queried the conventional MINTER_ROLE identifier.';
    detail+=' Confirm that the mint function enforces this role.';
  }
  if (r?.complete && r.count!==null) detail+=' The contract enumerates '+r.count+' member'+(r.count==='1'?'':'s')+' for this role.';
  return card(0,status,detail+names,addresses,abi?[abi.source]:[]);
}

function genericGrant(f) {
  const r=f.adminRole;
  if (r) {
    const detail='getRoleAdmin() returned the administrator role for the queried mint role. Under standard access control, its members can restore that role. Custom permission checks need source review.';
    return card(1,'Role administrator reported',detail+(r.complete && r.count==='0'?' This contract enumerates zero members for that administrator role.':''),
      r.holders.map(a=>item('Confirmed admin-role member',a)));
  }
  if (exists(f.owner)) return card(1,'Owner reported','owner() identifies this address. Ownership alone does not establish who can grant mint access.',[item('Reported owner',f.owner)]);
  return card(1,'Grant authority unresolved','No supported role-admin relationship could be established. The contract may use a separate manager or custom permission logic.');
}

function genericUpgrade(f,implementation) {
  const p=f.proxy;
  const addresses=[item('Implementation',p.effectiveImplementation||p.implementation),item('Proxy admin slot',p.admin),
    item('Reported proxy admin owner',p.adminOwner),item('Beacon',p.beacon),item('Reported beacon owner',p.beaconOwner)];
  if (p.cloneImplementation && p.effectiveImplementation && !p.beacon && !p.implementation) {
    return card(2,'Fixed clone target','This standard minimal proxy fixes its delegate address in code. The behavior of that delegate and any external policy it calls still need review.',addresses);
  }
  if (p.implementation || p.beacon) {
    let detail='A standard proxy slot points to an implementation or beacon. If the upgrade authority can replace the active logic independently, it can change the mint rules.';
    if (p.uups===true) detail+=' The implementation reports the UUPS identifier.';
    if (!p.implementationCode || p.implementationCode==='0x') detail+=' The active implementation code was not confirmed.';
    return card(2,'Potential upgrade bypass',detail,addresses,[proxyStandard,...evidence(implementation)]);
  }
  if(p.admin) return card(2,'Proxy admin signal','A standard admin slot contains an address. The implementation and its effective upgrade authority remain unresolved.',addresses,[proxyStandard]);
  const incomplete=Object.values(p.slotReads).some(s=>s!=='ok');
  return card(2,'Upgrade path unresolved',incomplete?'Standard proxy storage could not be fully read at this block.':'The standard proxy slots are empty. Custom upgrade mechanisms and external policy contracts still need source review.',[],[proxyStandard]);
}

export function interpretAuthority(f,{profile,minterProfile,implementation,abi}={}) {
  const base={address:f.address,blockNumber:f.blockNumber,blockHash:f.blockHash};
  let notes=(f.warnings||[]).filter(note=>!note.startsWith('Role membership may be incomplete.'));
  let report;
  if(profile.kind==='fixed-supply-token') report=fixedSupply(profile);
  else if(profile.kind==='cutover-token') report=cutoverToken(f,profile,minterProfile);
  else if(profile.runtimeSha256===usdgProxy && implementation?.runtimeSha256===usdgLogic &&
    sameAddress(f.proxy.effectiveImplementation,reviewedUSDG) && !f.proxy.beacon && !f.proxy.cloneImplementation) report=supplyControlled(f);
  else {
    notes=f.warnings||[];
    const upgrade=genericUpgrade(f,implementation);
    report={summary:f.proxy.implementation || f.proxy.beacon
      ?'Review the mint rules and the upgrade authority before a handoff. Both can affect issuance.'
      :'Eligibility needs source review. The findings below show what this contract exposed at the selected block.',
      cards:[genericMint(f,abi),genericGrant(f),upgrade]};
  }
  return {...base,...report,notes};
}

async function projectMintAuthority(f,profile,options) {
  const sole=profile.kind==='cutover-token';
  if(!sole && (profile.kind!=='unknown'||!f.owner||f.proxy.effectiveImplementation||
      f.proxy.beacon||f.proxy.cloneImplementation))return null;
  const {reviewedOwnerMint,verifiedMintEnrollment,mintVerifier}=await import('./mint-enrollment.js');
  if(!sole&&!reviewedOwnerMint(f.code))return null;
  const authority=sole?f.minter:f.owner;
  const base={address:f.address,blockNumber:f.blockNumber,blockHash:f.blockHash,notes:[]};
  const source=[{label:'Reviewed project setup templates',url:'https://github.com/Gh0stllm/GH0ST/tree/research/gh0st-cutover/research/gh0st-cutover/setup'}];
  let keys=null;
  if(exists(authority)){
    const pair=await mintEnrollmentCode(f,authority,mintVerifier(),options);
    keys=verifiedMintEnrollment(f.address,...pair);
  }
  if(keys)return {...base,summary:'Cutover is active. Every mint on this token requires both project signatures.',cards:[
    card(0,'Two keys required','The sole mint authority is a controller bound to this token. Its code verifies the wallet signature and the post-quantum signature for each mint.',
      [item('Mint controller',authority),item('Wallet signer',keys.ownerECDSA)],source),
    card(1,'No handback path','Only the controller holds the permission. Its code has no method to transfer that permission to a new administrator.'),
    card(2,'No contract upgrade path','This token and its mint controller are fixed deployments. The controller checks the on-chain verifier’s code hash.')]};
  if(sole)return {...base,...cutoverToken(f,profile,null)};
  const renounced=f.owner==='0x'+'0'.repeat(40);
  if(renounced)return {...base,summary:'The owner renounced minting on this directly deployed token.',cards:[
    card(0,'Minting renounced','The only mint function requires the owner. Its owner is the zero address.',[],source),
    card(1,'No role to grant','The code provides no way to restore ownership after renunciation.'),
    card(2,'No contract upgrade path','The reviewed token is deployed directly and has no upgrade mechanism.')]};
  return {...base,summary:'This reviewed owner-only mint token can use a project-specific mint controller.',cards:[
    card(0,'Single owner minter','The reviewed code restricts minting to its owner.',[item('Current owner',authority)],source),
    card(1,'Current owner only','Only the owner can move this mint permission by transferring ownership.'),
    card(2,'No contract upgrade path','The token code is fixed. A contract owner can have a separate governance policy.')]};
}

export async function assessToken(address,{signal,rpc}={}) {
  const f=await collectAuthority(address,{signal,rpc});
  if(!f.contract) throw Error('This address has no deployed contract on Robinhood Chain.');
  const controls=await assessControlsAuthority(f,{signal,rpc});
  if(controls)return controls;
  const [profile,minterProfile,implementation]=await Promise.all([classifyRuntime(f.code),
    f.minterCode ? classifyRuntime(f.minterCode) : null,
    f.proxy.implementationCode ? classifyRuntime(f.proxy.implementationCode) : null]);
  const project=await projectMintAuthority(f,profile,{signal,rpc});
  if(project)return project;
  const delegate=Boolean(f.proxy.implementation || f.proxy.beacon || f.proxy.cloneImplementation);
  const abi=profile.kind==='unknown' && !(profile.runtimeSha256===usdgProxy && implementation?.runtimeSha256===usdgLogic)
    ? await interfaceAt(delegate?f.proxy.effectiveImplementation:address,delegate?f.proxy.implementationCode:f.code,signal) : null;
  signal?.throwIfAborted();
  return interpretAuthority(f,{profile,minterProfile,implementation,abi});
}
