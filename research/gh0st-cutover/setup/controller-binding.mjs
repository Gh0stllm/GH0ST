import {getAddress,getBytes,hexlify,isHexString,keccak256} from 'ethers';

export function controllerFields(runtime,t){
  if(!isHexString(runtime,t.bytes))return null;
  const normalized=getBytes(runtime),fields={};
  for(const [name,offsets] of Object.entries(t.refs)){
    let value;
    for(const offset of offsets){
      const word=hexlify(normalized.slice(offset,offset+32));
      if(value && value!==word)return null;
      value=word;normalized.fill(0,offset,offset+32);
    }
    if(name==='pqPublicKey'){if(BigInt(value)===0n)return null;fields[name]=value;}
    else{if(!/^0x0{24}/.test(value)||BigInt(value)===0n)return null;fields[name]=getAddress('0x'+value.slice(-40));}
  }
  return keccak256(normalized)===t.maskedHash?fields:null;
}
