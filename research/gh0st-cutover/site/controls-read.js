// Opt-in public reads. All results come from one identified Robinhood block per lookup.
const providers=['https://rpc.mainnet.chain.robinhood.com','https://robinhood.drpc.org','https://robinhood.api.pocket.network'];
const word=/^0x[0-9a-f]{64}$/i;
const address=/^0x[0-9a-f]{40}$/i;
const zeroAddress='0x'+'0'.repeat(40);
const selectors={target:'0xd4b83992',authority:'0xbf7e214f',nextNonce:'0xd69c3d30',pauseEpoch:'0xb139603c',paused:'0x5c975abb',responder:'0x25efc91d'};
function check(condition,message){if(!condition) throw Error(message);}
function member(raw) {
  check(word.test(raw) && /^0x0{24}/i.test(raw),'The contract returned an invalid authority address.');
  return '0x'+raw.slice(26).toLowerCase();
}
function number(raw) {
  check(word.test(raw),'The contract did not expose the expected policy values.');
  return BigInt(raw);
}
export async function readAtBlock(query,rpc,hashCode) {
  const {controller,proxy,operation,implementation}=query;
  check(address.test(controller) && address.test(proxy) && controller.toLowerCase()!==proxy.toLowerCase(),'Enter the controller and its separate managed proxy.');
  const [network,block]=await Promise.all([rpc('eth_chainId',[]),rpc('eth_getBlockByNumber',['latest',false])]);
  check(network?.toLowerCase()==='0x1237','The public endpoint returned a different chain.');
  check(/^0x[0-9a-f]+$/i.test(block?.number) && word.test(block.hash),'The public endpoint could not pin a block.');
  const height=Number(BigInt(block.number));
  check(Number.isSafeInteger(height) && height>0,'The public endpoint returned an invalid block number.');
  const view=(to,key)=>rpc('eth_call',[{to,data:selectors[key]},block.number]);
  const [target,authority]=await Promise.all([view(controller,'target'),view(proxy,'authority')]);
  check(member(target)===proxy.toLowerCase() && member(authority)===controller.toLowerCase(),'The controller and proxy do not identify each other at this block.');
  const result={height,blockHash:block.hash};
  if(query.kind==='hash') {
    check(operation==='upgrade' && address.test(implementation),'Enter the deployed implementation address.');
    const code=await rpc('eth_getCode',[implementation,block.number]);
    check(typeof code==='string' && /^0x(?:[0-9a-f]{2})+$/i.test(code),'There is no implementation code at that address.');
    result.codeHash=hashCode(code);
    check(word.test(result.codeHash),'Could not hash the implementation code.');
  } else {
    if(operation!=='pause')result.nonce=number(await view(controller,'nextNonce')).toString();
    if(operation==='pause'||operation==='reopen') {
      const [epoch,paused,responder]=await Promise.all([view(proxy,'pauseEpoch'),view(proxy,'paused'),view(proxy,'responder')]);
      result.pauseEpoch=number(epoch).toString();
      const state=number(paused);check(state<=1n,'Pause state could not be read.');
      result.paused=state===1n;result.responder=member(responder);
      check(result.responder!==zeroAddress,'Responder address is unavailable.');
    }
  }
  const again=await rpc('eth_getBlockByNumber',[block.number,false]);
  check(again?.hash?.toLowerCase()===block.hash.toLowerCase() && again.number.toLowerCase()===block.number.toLowerCase(),'The selected block changed during the read. Please retry.');
  return result;
}

export async function fetchControlValues(query,signal) {
  const {getAddress,keccak256}=await import('./controls-wallet.js');
  for(const key of ['controller','proxy',...(query.kind==='hash'?['implementation']:[])]) {
    try {check(getAddress(query[key])!==zeroAddress,'Zero address');}
    catch {throw Error('Check the '+key+' address and its capitalization.');}
  }
  const timeout=AbortSignal.timeout(14000);
  const stop=signal?AbortSignal.any([signal,timeout]):timeout;
  for(const endpoint of providers) {
    let request=0;
    async function rpc(method,params) {
      const id=++request;
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
        signal:AbortSignal.any([stop,AbortSignal.timeout(4000)]),body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
      if(!response.ok)throw Error('Provider unavailable');
      const record=await response.json();
      if(record.jsonrpc!=='2.0' || record.id!==id || record.error || !Object.hasOwn(record,'result'))throw Error('Provider unavailable');
      return record.result;
    }
    try {return await readAtBlock(query,rpc,keccak256);}
    catch(e) {
      stop.throwIfAborted();
      if(!['Provider unavailable','Failed to fetch','Load failed'].includes(e.message) && e.name!=='TimeoutError' && !(e instanceof TypeError))throw e;
    }
  }
  throw Error('Robinhood could not confirm the requested policy values. Recheck the addresses and try again.');
}
