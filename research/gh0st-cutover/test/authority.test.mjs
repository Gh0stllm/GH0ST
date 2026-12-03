import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretAuthority } from '../site/authority.js';
import { CUTOVER_CONTROLLER_TOKEN } from '../site/authority-code.js';

const account='0x'+'1'.repeat(40), manager='0x'+'2'.repeat(40);
const unknown={kind:'unknown'};
const fixed={kind:'fixed-supply-token',sourceUrl:'https://sourcify.dev/'};
const facts={address:CUTOVER_CONTROLLER_TOKEN,blockNumber:42,blockHash:'0x'+'f'.repeat(64),
  minter:null,owner:null,proxy:{slotReads:{implementation:'ok',admin:'ok',beacon:'ok'}},warnings:[]};

test('attached two-key controller must match the token it actually controls',()=>{
  const profiles={profile:{kind:'cutover-token'},minterProfile:{kind:'cutover-controller'}};
  const matched=interpretAuthority({...facts,minter:account,minterToken:CUTOVER_CONTROLLER_TOKEN},profiles);
  assert.deepEqual(matched.cards.map(c=>c.status),['Two keys required','No handback path','No contract upgrade path']);
  const other=interpretAuthority({...facts,address:manager,minter:account,minterToken:CUTOVER_CONTROLLER_TOKEN},profiles);
  assert.equal(other.cards[0].status,'Single minter');
});

test('fixed-supply conclusions never propagate through a proxy to a matching implementation',()=>{
  const direct=interpretAuthority(facts,{profile:fixed});
  assert.equal(direct.cards[0].status,'No further minting');
  const proxy=interpretAuthority({...facts,proxy:{...facts.proxy,implementation:manager,effectiveImplementation:manager}},
    {profile:unknown,implementation:fixed});
  assert.equal(proxy.cards[2].status,'Potential upgrade bypass');
  assert.equal(proxy.cards[0].status,'Mint authority unresolved');
});

test('an owner, an ABI named mint, and empty slots do not prove a transferable role or immutability',()=>{
  const report=interpretAuthority({...facts,owner:account},{profile:unknown,abi:{names:['mint'],source:{label:'Source',url:'https://sourcify.dev'}}});
  assert.equal(report.cards[0].status,'Mint authority unresolved');
  assert.equal(report.cards[1].status,'Owner reported');
  assert.equal(report.cards[2].status,'Upgrade path unresolved');
});

test('role membership distinguished from enforcement, and the exact admin role is surfaced',()=>{
  const report=interpretAuthority({...facts,mintRole:{basis:'conventional',count:'1',complete:true,holders:[account]},
    adminRole:{count:'1',complete:false,holders:[manager]}},{profile:unknown});
  assert.equal(report.cards[0].status,'Standard role checked');
  assert.equal(report.cards[0].addresses[0].address,account);
  assert.equal(report.cards[1].addresses[0].address,manager);
});
