// Exercise the same read-only entry point loaded by the published page.
import assert from 'node:assert/strict';
import { assessToken } from '../site/authority.js';

const cases=[
  ['CUTDEMO','0xbE1952466e8778A84804531D0D3e944F3A69CC71','Two keys required','No contract upgrade path'],
  ['$GH0ST','0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559','No further minting','No token upgrade path'],
  ['USDG','0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168','External mint policy','Upgrade can change mint rules'],
  ['Robinhood WETH','0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73',null,'Potential upgrade bypass']
];
const results=[];
for (const [label,address,mint,upgrade] of cases) {
  const r=await assessToken(address,{signal:AbortSignal.timeout(90_000)});
  assert.equal(r.address.toLowerCase(),address.toLowerCase());
  assert(/^0x[0-9a-f]{64}$/i.test(r.blockHash));
  if (mint) assert.equal(r.cards[0].status,mint);
  assert.equal(r.cards[2].status,upgrade);
  if (label==='USDG') {
    assert(r.cards[0].addresses.some(i=>i.label==='Supply-control contract'));
    assert(r.cards[2].addresses.some(i=>i.label==='Confirmed default administrator'));
  }
  results.push({label,...r});
}
await assert.rejects(assessToken('0x61Eaa391e45a9168c77aFa389f7542408cB48512'),/no deployed contract/);
console.log(JSON.stringify({network:'Robinhood mainnet',chainId:4663,checkedAt:new Date().toISOString(),noCodeAddressRejected:true,results},null,2));
