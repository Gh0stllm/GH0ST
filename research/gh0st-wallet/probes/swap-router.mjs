// Public Robinhood RPC. This probe only reads code, block headers and contract views/quotes.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { Interface, keccak256 } from 'ethers';

const rpcUrl = 'https://rpc.mainnet.chain.robinhood.com';
const router = '0xcaf681a66d020601342297493863e78c959e5cb2';
const quoter = '0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7';
const factory = '0x1f7d7550b1b028f7571e69a784071f0205fd2efa';
const weth = '0x0bd7d308f8e1639fab988df18a8011f41eacad73';
const usdg = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
const fee = 100;
const abi = new Interface([
  'function factory() view returns(address)', 'function WETH9() view returns(address)',
  'function getPool(address,address,uint24) view returns(address)', 'function token0() view returns(address)',
  'function token1() view returns(address)', 'function fee() view returns(uint24)', 'function liquidity() view returns(uint128)',
  'function symbol() view returns(string)', 'function decimals() view returns(uint8)',
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96)) returns(uint256,uint160,uint32,uint256)',
]);
async function rpc(method,params) {
  const res = await fetch(rpcUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(15000)});
  assert.ok(res.ok,'RPC returned HTTP '+res.status);
  const reply=await res.json();
  if(reply.error)throw new Error(method+' failed: '+reply.error.message);
  return reply.result;
}
assert.equal(Number(await rpc('eth_chainId',[])),4663);
const block=await rpc('eth_getBlockByNumber',['latest',false]);
async function read(addr,name,args=[]) {
  const data=abi.encodeFunctionData(name,args);
  const result=await rpc('eth_call',[{to:addr,data},block.number]);
  return abi.decodeFunctionResult(name,result);
}
async function code(addr) {
  const bytes=await rpc('eth_getCode',[addr,block.number]);
  assert.notEqual(bytes,'0x','Expected deployed code at '+addr);
  if(addr===router && process.env.GH0ST_PUBLIC_ROUTER_RUNTIME)await writeFile(process.env.GH0ST_PUBLIC_ROUTER_RUNTIME,bytes+'\n');
  return keccak256(bytes);
}
const [rh,qh,fh]=await Promise.all([router,quoter,factory].map(code));
assert.equal(rh,'0x6f36c378e272c6324c48f045182bcb54bd8ad654cf9ebd42e8893d52c4cb25dc');
assert.equal(qh,'0x3db0868d945e9304c9bc6a8b2181948109ea617647142f3c4083e14393496a28');
assert.equal(fh,'0xec72b1abd1f2faee020cfea9c646bd8994f9fb389054f6e574f103a895091739');
for(const service of [router,quoter]){
  const [f,w]=await Promise.all([read(service,'factory'),read(service,'WETH9')]);
  assert.equal(f[0].toLowerCase(),factory);assert.equal(w[0].toLowerCase(),weth);
}
const pool=(await read(factory,'getPool',[weth,usdg,fee]))[0].toLowerCase();
const [t0,t1,f,l,pf]=await Promise.all(['token0','token1','fee','liquidity','factory'].map(m=>read(pool,m).then(r=>r[0])));
assert.deepEqual([t0.toLowerCase(),t1.toLowerCase()].sort(),[usdg,weth].sort());assert.equal(f,BigInt(fee));assert.ok(l>0n);assert.equal(pf.toLowerCase(),factory);
const tokens=await Promise.all([weth,usdg].map(async address=>({address,symbol:(await read(address,'symbol'))[0],decimals:Number((await read(address,'decimals'))[0])})));
const quotes=await Promise.all([[weth,usdg,10n**15n],[usdg,weth,10n**BigInt(tokens[1].decimals)]].map(async ([tokenIn,tokenOut,amountIn])=>{
  const [amountOut]=await read(quoter,'quoteExactInputSingle',[[tokenIn,tokenOut,amountIn,fee,0]]);
  assert.ok(amountOut>0n);
  return {tokenIn,tokenOut,amountIn:amountIn.toString(),amountOut:amountOut.toString()};
}));
assert.equal((await rpc('eth_getBlockByNumber',[block.number,false])).hash,block.hash);
console.log(JSON.stringify({chainId:4663,rpc:rpcUrl,blockNumber:Number(BigInt(block.number)),blockHash:block.hash,blockTime:new Date(Number(BigInt(block.timestamp))*1000).toISOString(),upstream:'https://github.com/Uniswap/sdks/blob/main/sdks/sdk-core/src/addresses.ts',router,routerHash:rh,quoter,quoterHash:qh,factory,factoryHash:fh,pool,fee,liquidity:l.toString(),tokens,quotes,broadcasts:0},null,2));
