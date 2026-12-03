import assert from 'node:assert/strict';
import test from 'node:test';
import { id, toBeHex, zeroPadValue } from 'ethers';
import { collectAuthority } from '../site/authority-chain.js';

const wallet=n=>'0x'+n.toString(16).padStart(40,'0');
const word=n=>toBeHex(n,32), pad=a=>zeroPadValue(a,32), arg=x=>x.slice(2);
const token=wallet(1), operator=wallet(2), admin=wallet(3), mid=wallet(4), delegate=wallet(5);
const height='0xa1', header={number:height,hash:word(120),timestamp:'0x12345678'};
const slot=n=>toBeHex(BigInt(id('eip1967.proxy.'+n))-1n,32);
const role=id('MINTER_ROLE'),otherRole=id('OTHER_ADMIN'),grant=id('RoleGranted(bytes32,address,address)');
const sel=s=>id(s).slice(0,10);
const call=(s,args='')=>sel(s)+args;
const supports=(iface)=>call('supportsInterface(bytes4)',iface.padEnd(64,'0'));
const boolean=n=>word(n?1:0);
function fixture({code='0x60006000', where={},codes={},calls={},logs=[],changed=false,network='0x1237'}={}) {
  let heads=0;
  return async (method,params)=>{
    assert(['eth_chainId','eth_getBlockByNumber','eth_getCode','eth_getStorageAt','eth_call','eth_getLogs'].includes(method));
    if(method==='eth_chainId')return network;
    if(method==='eth_getBlockByNumber'){
      heads++;assert.equal(params[0],heads===1?'latest':height);return changed&&heads>1?{...header,hash:word(121)}:header;
    }
    if(method==='eth_getLogs'){assert.equal(params[0].toBlock,height);return logs;}
    assert.equal(params.at(-1),height);
    if(method==='eth_getCode')return params[0]===token?code:codes[params[0]]||'0x';
    if(method==='eth_getStorageAt'){
      const value=where[params[1]]??word(0);
      if(value instanceof Error)throw value;
      return value;
    }
    assert.deepEqual(Object.keys(params[0]).sort(),['data','to']);
    const {to,data}=params[0];
    return calls[to]?.[data]??'0x';
  };
}
function declarations(enumerable=false) {return {[supports('01ffc9a7')]:word(1),[supports('ffffffff')]:word(0),
  [supports('7965db0b')]:word(1),[supports('5a05180f')]:boolean(enumerable)};}
const enumerate=(r,members)=>({
  [call('getRoleMemberCount(bytes32)',arg(r))]:word(members.length),
  ...Object.fromEntries(members.flatMap((a,i)=>[
    [call('getRoleMember(bytes32,uint256)',arg(r)+arg(word(i))),pad(a)],
    [call('hasRole(bytes32,address)',arg(r)+arg(pad(a))),word(1)]
  ]))
});
test('validates input and chain, refuses a reorg, and distinguishes an EOA from an unrecognized contract',async()=>{
  await assert.rejects(collectAuthority('0x123',{rpc:fixture()}),/40 hexadecimal/);
  await assert.rejects(collectAuthority(token,{rpc:fixture({network:'0x1'})}),/different chain/);
  await assert.rejects(collectAuthority(token,{rpc:fixture({changed:true})}),/block changed/);
  assert.equal((await collectAuthority(token,{rpc:fixture({code:'0x'})})).contract,false);
  const other=await collectAuthority(token,{rpc:fixture()});
  assert(other.contract);assert.equal(other.minter,null);assert.equal(other.adminRole,null);assert.equal(other.mintRole,null);
  assert.deepEqual(other.proxy.slotReads,{implementation:'ok',admin:'ok',beacon:'ok'});
});
test('recovers the actual minter and asks a contract minter which token it controls',async()=>{
  const result=await collectAuthority(token,{rpc:fixture({codes:{[mid]:'0x6020'},calls:{
    [token]:{[call('minter()')]:pad(mid)},[mid]:{[call('token()')]:pad(token)}}})});
  assert.equal(result.minter,mid);assert.equal(result.minterCode,'0x6020');assert.equal(result.minterToken,token);
});
test('reads actual role admin and independent memberships at one pinned block',async()=>{
  const calls={...declarations(true),[call('MINTER_ROLE()')]:role,[call('getRoleAdmin(bytes32)',arg(role))]:otherRole,
    ...enumerate(role,[operator]),...enumerate(otherRole,[admin])};
  const result=await collectAuthority(token,{rpc:fixture({calls:{[token]:calls}})});
  assert.equal(result.mintRole.basis,'advertised');assert.equal(result.mintRole.complete,true);
  assert.deepEqual(result.mintRole.holders,[operator]);assert.deepEqual(result.adminRole.holders,[admin]);assert.equal(result.adminRole.id,otherRole);
});
test('non-enumerable candidates require active pinned hasRole and cannot give complete coverage',async()=>{
  const revoked=wallet(22),impostor=wallet(18);
  const logs=[operator,revoked,impostor].map(a=>({address:a===impostor?impostor:token,topics:[grant,role,pad(a),pad(admin)]}));
  const calls={...declarations(),[call('getRoleAdmin(bytes32)',arg(role))]:word(0),
    [call('hasRole(bytes32,address)',arg(role)+arg(pad(operator)))]:word(1),
    [call('hasRole(bytes32,address)',arg(role)+arg(pad(revoked)))]:word(0),
    [call('hasRole(bytes32,address)',arg(role)+arg(pad(impostor)))]:word(1)};
  const result=await collectAuthority(token,{rpc:fixture({calls:{[token]:calls},logs})});
  assert.equal(result.mintRole.basis,'conventional');assert.deepEqual(result.mintRole.holders,[operator]);
  assert(!result.mintRole.complete);assert(!result.adminRole.complete);assert.deepEqual(result.adminRole.holders,[]);
});
test('empty slots differ from missing or malformed state; conflicting proxy mechanisms do not select an implementation',async()=>{
  const partial=await collectAuthority(token,{rpc:fixture({where:{[slot('beacon')]:new Error('not available'),[slot('admin')]:'0x123'}})});
  assert.equal(partial.proxy.slotReads.beacon,'unavailable');assert.equal(partial.proxy.slotReads.admin,'malformed');assert(partial.warnings.length);
  const multi=await collectAuthority(token,{rpc:fixture({where:{[slot('beacon')]:pad(mid),[slot('implementation')]:pad(delegate)}})});
  assert.equal(multi.proxy.effectiveImplementation,null);
});
test('identifies beacon/ProxyAdmin owner getters and exact canonical EIP-1167 delegation',async()=>{
  const rpc=fixture({where:{[slot('beacon')]:pad(mid),[slot('admin')]:pad(admin)},codes:{[delegate]:'0x6020'},calls:{
    [mid]:{[call('implementation()')]:pad(delegate),[call('owner()')]:pad(operator)},[admin]:{[call('owner()')]:pad(operator)}}});
  const {proxy}=await collectAuthority(token,{rpc});assert.equal(proxy.effectiveImplementation,delegate);assert.equal(proxy.beaconOwner,operator);
  assert.equal(proxy.adminOwner,operator);assert.equal(proxy.implementationCode,'0x6020');assert.equal(proxy.uups,null);
  const code='0x363d3d373d3d3d363d73'+delegate.slice(2)+'5af43d82803e903d91602b57fd5bf3';
  assert.equal((await collectAuthority(token,{rpc:fixture({code})})).proxy.cloneImplementation,delegate);
});
test('supply policy is independently observed and malformed/dynamic address lists are bounded',async()=>{
  const impl='0x68184c449e1a8f34fa18d289737129fd27b66f8f';
  const managerRole=id('SUPPLY_CONTROLLER_MANAGER_ROLE'),policyAdmin=wallet(12);
  const run=raw=>collectAuthority(token,{rpc:fixture({where:{[slot('implementation')]:pad(impl)},codes:{[impl]:'0x6020'},calls:{
    [token]:{[call('defaultAdmin()')]:pad(admin),[call('hasRole(bytes32,address)',arg(word(0))+arg(pad(admin)))]:word(1),
      [call('supplyControl()')]:pad(mid)},[mid]:{[call('getAllSupplyControllerAddresses()')]:raw,
      [call('SUPPLY_CONTROLLER_MANAGER_ROLE()')]:managerRole,[call('defaultAdmin()')]:pad(policyAdmin),
      [call('getRoleAdmin(bytes32)',arg(managerRole))]:word(0),
      [call('hasRole(bytes32,address)',arg(word(0))+arg(pad(policyAdmin)))]:word(1),
      [call('hasRole(bytes32,address)',arg(managerRole)+arg(pad(operator)))]:word(1)}}})});
  const raw=word(32)+arg(word(1))+arg(pad(operator));
  assert.deepEqual((await run(raw)).supplyPolicy,{admin,adminConfirmed:true,controller:mid,reportedMinters:[operator],
    managerRole,managerAdminRole:word(0),policyAdmin,reportedManagers:[operator]});
  for(const invalid of [word(32),raw+'ff',word(32)+arg(word(25)),'0x'])assert.equal((await run(invalid)).supplyPolicy.reportedMinters,null);
});
test('unverified enumerable claims, duplicate outputs, and ERC165 wildcard fallbacks do not establish completeness',async()=>{
  const calls={...declarations(true),[call('MINTER_ROLE()')]:role,[call('getRoleAdmin(bytes32)',arg(role))]:role,
    ...enumerate(role,[operator,operator])};
  let r=await collectAuthority(token,{rpc:fixture({calls:{[token]:calls}})});assert(!r.mintRole.complete);assert.deepEqual(r.mintRole.holders,[operator]);
  delete calls[call('MINTER_ROLE()')];calls[supports('ffffffff')]=word(1);
  r=await collectAuthority(token,{rpc:fixture({calls:{[token]:calls}})});assert.equal(r.mintRole,null);
});
