import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {keccak256, zeroPadValue} from 'ethers';
import {buildHash,getRpc,privateDir,reconcile} from './policy.mjs';

// Canonical receipt + bytecode at mining and publication time. This script has no broadcast method.
export async function publication(rpc, journal) {
  const verified = await reconcile(rpc, journal);
  assert.equal(verified.state, 'verified', 'A successful canonical deployment receipt is required.');
  const [factory, verifier, getter, block] = await Promise.all([
    rpc('eth_getCode',[verified.factory,'latest']), rpc('eth_getCode',[verified.verifier,'latest']),
    rpc('eth_call',[{to:verified.factory,data:'0x2b7ac3f3'},'latest']),
    rpc('eth_getBlockByNumber',[journalBlock(verified.block),false])]);
  assert.equal(keccak256(factory),verified.factoryHash,'Current factory runtime differs.');
  assert.equal(keccak256(verifier),verified.verifierHash,'Current verifier runtime differs.');
  assert.equal(getter.toLowerCase(),zeroPadValue(verified.verifier,32).toLowerCase(),'Current verifier address differs.');
  assert.equal(block?.hash,verified.blockHash,'Deployment block changed during verification.');
  const config={chainId:4663, factory:verified.factory, verifier:verified.verifier, factoryCodeHash:verified.factoryHash,
    verifierCodeHash:verified.verifierHash, deploymentBlock:verified.block};
  const proof={...config, verified:true, transactionHash:verified.transactionHash, deploymentBlockHash:verified.blockHash, deployer:verified.deployer,
    initCodeHash:buildHash, valueEth:'0', gasUsed:verified.gasUsed, effectiveGasPriceWei:verified.effectiveGasPriceWei, feeEth:verified.feeEth};
  return {config,proof};
}
const journalBlock = number => '0x' + number.toString(16);
function atomicWrite(url,value){
  const file=fileURLToPath(url), tmp=file+'.'+randomUUID()+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o644});
  try{fs.renameSync(tmp,file);}finally{if(fs.existsSync(tmp)) fs.unlinkSync(tmp);}
}
async function main(){
  const file=path.join(privateDir,'signed.json');
  assert(fs.existsSync(file),'The main wallet has not signed this deployment.');
  const {config,proof}=await publication(await getRpc(),JSON.parse(fs.readFileSync(file,'utf8')));
  atomicWrite(new URL('../reports/mainnet-deployment.json',import.meta.url),proof);
  atomicWrite(new URL('../site/deployment.json',import.meta.url),config);
  console.log(JSON.stringify(proof,null,2));
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(e=>{console.error(String(e.message).split('\n')[0]);process.exitCode=1;});
}
