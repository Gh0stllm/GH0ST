'use strict';

const fs=require('node:fs');
const {formatEther}=require('ethers');
const C=require('./mainnet-core.cjs');
const R=require('./mainnet-run.cjs');

async function main() {
  const [mode='status',hash,retryOption,retryHash,...extra]=process.argv.slice(2);
  if(!['status','prepare','refresh','review','execute'].includes(mode) || extra.length ||
    (mode!=='execute' && hash) || (retryOption && (retryOption!=='--retry-same-hash' || !/^0x[0-9a-f]{64}$/.test(retryHash||'')))) {
    throw Error('Use status, prepare, refresh, review, or execute [funding-hash] [--retry-same-hash hash].');
  }
  const rpc=await C.rpcProvider(),keys=C.wallets(),f=await C.fixture(keys);
  if(mode==='status'){
    const status={chainId:C.chainId,owner:C.owner,sponsor:keys.sponsor.address,contract:f.contract,transactions:R.localStatus(),
      ownerBalanceEth:formatEther(await rpc('eth_getBalance',[C.owner,'latest'])),sponsorBalanceEth:formatEther(await rpc('eth_getBalance',[keys.sponsor.address,'latest']))};
    if(fs.existsSync(C.reviewPath)){const p=C.read(C.reviewPath);C.checkPlan(p,keys,f);status.capEth=p.totalMaxEth;status.quotedAt=p.quotedAt;}
    console.log(C.json(status));return;
  }
  const p=await R.prepare(rpc,keys,f,mode==='refresh');
  if(mode==='review'){await require('./mainnet-review.cjs').serve(rpc,keys,f,p);return;}
  if(mode==='execute'){console.log(C.json(await R.execute(rpc,keys,f,p,hash,retryHash)));return;}
  console.log(C.json({...p,fundingUnsigned:undefined}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
