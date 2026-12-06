import {keccak256} from 'ethers';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const curl=promisify(execFile);
const networks = [
  ['Ethereum',1,'ethereum'],['Base',8453,'base'],['Arbitrum One',42161,'arbitrum-one'],
  ['Optimism',10,'optimism'],['Polygon',137,'polygon-bor'],['BNB Smart Chain',56,'bsc'],
  ['Avalanche',43114,'avalanche-c-chain'],['Gnosis',100,'gnosis'],['Linea',59144,'linea'],
  ['Scroll',534352,'scroll'],['Blast',81457,'blast'],['Mantle',5000,'mantle'],
];
const verifier='0x891b273174f1f29653841ff209111227cc3b7d72';
const expected='0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
async function check([name,chainId,host]){
  const endpoint='https://'+host+'-rpc.publicnode.com';
  async function rpc(method,params){
    const {stdout}=await curl('curl',['-fsS','--max-time','15','--retry','1','-H','Content-Type: application/json','--data',JSON.stringify({jsonrpc:'2.0',id:1,method,params}),endpoint],{maxBuffer:8*1024*1024});
    const reply=JSON.parse(stdout);
    if(reply.error||reply.id!==1||reply.result==null)throw Error('Invalid RPC reply for '+method);
    return reply.result;
  }
  try{
    if(BigInt(await rpc('eth_chainId',[]))!==BigInt(chainId))throw Error('Wrong chain');
    const block=await rpc('eth_getBlockByNumber',['latest',false]);
    const code=await rpc('eth_getCode',[verifier,block.number]);
    return {name,chainId,block:block.number,blockHash:block.hash,configuredVerifier:code==='0x'?'absent':keccak256(code)===expected?'match':'different code'};
  }catch(e){return {name,chainId,error:e.message};}
}
console.log(JSON.stringify(await Promise.all(networks.map(check)),null,2));
