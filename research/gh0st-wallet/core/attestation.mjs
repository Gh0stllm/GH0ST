import {getAddress,getBytes,hexlify,isHexString,keccak256,toBeHex,toQuantity,ZeroHash,zeroPadValue} from 'ethers';
import {paymentAbi} from './payment.mjs';
import pin from './runtime.json' with {type:'json'};
import v2 from './runtime-v2.json' with {type:'json'};
import v4 from './runtime-v4.json' with {type:'json'};
import v5 from './runtime-v5.json' with {type:'json'};

export function identifyWalletRuntime(runtime){
  const versions=[[1,pin],[2,v2],[4,v4],[5,v5]];
  const release=versions.find(([,spec])=>isHexString(runtime,spec.runtimeBytes));
  if(!release)throw Error('Unrecognized wallet code. Use your GH0ST wallet address from Receive on Android.');
  return {version:release[0],...decodeRuntime(runtime,release[1])};
}

export function swapWalletVersion(runtime){
  return identifyWalletRuntime(runtime).version;
}

/** Compile the real contract, then fill its immutable words when preparing a temporary RPC simulation. */
export function materializeRuntime(runtime,config) {
  const bytes=getBytes(runtime);
  if(bytes.length!==pin.runtimeBytes || keccak256(bytes)!==pin.maskedHash) throw Error('Unexpected wallet template.');
  const out=bytes.slice();
  const values={pqPublicKey:config.pqPublicKey??config.publicKey,secondPublicKey:config.secondPublicKey??ZeroHash,
    verifier:config.verifier,nativeCosignThreshold:toBeHex(config.nativeCosignThreshold??0)};
  for(const [key,offsets] of Object.entries(pin.immutableRefs)) {
    const word=getBytes(zeroPadValue(values[key],32));
    for(const start of offsets) out.set(word,start);
  }
  return hexlify(out);
}

function decodeRuntime(runtime,pinForRelease=pin) {
  if(!isHexString(runtime,pinForRelease.runtimeBytes)) throw Error('The account code does not match this wallet release.');
  const code=getBytes(runtime),masked=code.slice(),values={};
  for(const [key,offsets] of Object.entries(pinForRelease.immutableRefs)) {
    for(const start of offsets) {
      const value=hexlify(code.subarray(start,start+32));
      if (Object.hasOwn(values,key) && values[key]!==value) throw Error('Inconsistent wallet immutable.');
      values[key]=value;
      masked.fill(0,start,start+32);
    }
  }
  if(keccak256(masked)!==pinForRelease.maskedHash || !/^0x0{24}/.test(values.verifier)) throw Error('Unrecognized wallet release.');
  return {publicKey:values.pqPublicKey,secondPublicKey:values.secondPublicKey,
    nativeCosignThreshold:BigInt(values.nativeCosignThreshold).toString(),verifier:getAddress('0x'+values.verifier.slice(-40))};
}

/** Verifies pinned code, each immutable occurrence, each key getter and the verifier at a single block. */
export async function attestWallet(rpc,address,blockTag='latest') {
  const account=getAddress(address);
  const lookup=typeof blockTag==='number'||typeof blockTag==='bigint'?toQuantity(blockTag):blockTag;
  const [network,block]=await Promise.all([rpc('eth_chainId',[]),rpc('eth_getBlockByNumber',[lookup,false])]);
  if(BigInt(network)!==4663n||!block?.number||!isHexString(block.hash,32)) throw Error('Expected a Robinhood mainnet block.');
  const tag=block.number;
  const state=identifyWalletRuntime(await rpc('eth_getCode',[account,tag]));
  const read=async name=>paymentAbi.decodeFunctionResult(name,await rpc('eth_call',[{to:account,data:paymentAbi.encodeFunctionData(name)},tag]))[0];
  const [primary,second,threshold,verifier,nonce,verifierCode]=await Promise.all([
    ...['pqPublicKey','secondPublicKey','nativeCosignThreshold','verifier','nextNonce'].map(read),rpc('eth_getCode',[state.verifier,tag])]);
  if(primary!==state.publicKey || second!==state.secondPublicKey || threshold.toString()!==state.nativeCosignThreshold ||
      verifier!==state.verifier || primary===ZeroHash || primary===second || (second===ZeroHash)!==(threshold===0n) ||
      keccak256(verifierCode)!==pin.verifierCodeHash) throw Error('Wallet keys, cosigning policy or verifier do not match the release.');
  if((await rpc('eth_getBlockByNumber',[tag,false]))?.hash!==block.hash) throw Error('The review block changed. Review again.');
  return {...state,nextNonce:nonce.toString(),chainId:Number(BigInt(network)),blockNumber:Number(BigInt(tag)),blockHash:block.hash};
}
