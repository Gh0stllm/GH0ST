// Public runtime fingerprints are checked against the compiler output by controls/authority.test.mjs.
// Each immutable's repeated 32-byte operands must agree before restoring the compiler's zero template.
export const pins={
  proxy:{bytes:2704,sha256:'5823855790657601d05442a25a596f07c03ae3c11f1cafa60e47683715a5b2ae',words:{responder:[410,1051]}},
  controller:{bytes:5597,sha256:'056587bac7c220513acaa69c873c80a8df091819585cc5f591a99ac25e9487fa',
    words:{target:[476,683,1563,1949,3132,4009,4327],ownerECDSA:[291,1338,2634,3778,4982],
      pqPublicKey:[997,1726,2314,3472,4645],verifier:[774,2086,3244,4090,4425]}},
  v1:{bytes:2098,sha256:'c4bb61ec490fb6685755cd59464c43b1bb2ad22d80c015d580c540b25191abc9'},
  v2:{bytes:2322,sha256:'04c79c2b5fad8716b7c255a60e57c13da6e04519c5f84a9609a37f217703626c'}
};
const verifier='0x891b273174f1f29653841ff209111227cc3b7d72';
const verifierSHA='88493bdfc6b238ecc987979bb2ac865794ef10924eb972a6393b1a3562316b0c';
const endpoints=['https://rpc.mainnet.chain.robinhood.com','https://robinhood.drpc.org','https://robinhood.api.pocket.network'];
const sources=[{label:'Four-control policy source',url:'https://github.com/Gh0stllm/GH0ST/tree/research/gh0st-cutover/research/gh0st-cutover/controls/contracts'}];
const selectors={authority:'0xbf7e214f',implementation:'0x5c60da1b',responder:'0x25efc91d',handedOff:'0xc6fc6df2',
  target:'0xd4b83992',owner:'0xed44ea3d',pk:'0x98c577f9',verifier:'0x2b7ac3f3',member:'0xc4e58e54',paused:'0x5c975abb'};
const zero='0x'+'0'.repeat(40);
const codeRE=/^0x(?:[0-9a-f]{2})+$/i;
const wordRE=/^0x[0-9a-f]{64}$/i;
const asAddress=word=>wordRE.test(word)&&/^0x0{24}/i.test(word)?'0x'+word.slice(-40).toLowerCase():null;
const asBool=word=>wordRE.test(word)&&BigInt(word)<2n?BigInt(word)===1n:null;
function raw(code){
  const bytes=new Uint8Array((code.length-2)/2);
  for(let i=0;i<bytes.length;i++)bytes[i]=Number.parseInt(code.slice(2+i*2,4+i*2),16);
  return bytes;
}
async function sha(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');}
export async function matchControls(code,pin) {
  if(typeof code!=='string'||code.length!==2+pin.bytes*2 || !codeRE.test(code))return null;
  const normalized=raw(code);const fields={};
  for(const [name,positions] of Object.entries(pin.words||{})){
    let expected;
    for(const offset of positions){
      const value='0x'+code.slice(2+offset*2,2+(offset+32)*2).toLowerCase();
      if(expected!==undefined && expected!==value)return null;
      expected=value;normalized.fill(0,offset,offset+32);
    }
    fields[name]=name==='pqPublicKey'?expected:asAddress(expected);
    if(!fields[name]||/^0x0+$/.test(fields[name]))return null;
  }
  return await sha(normalized)===pin.sha256?fields:null;
}
function entry(label,address){return {label,address};}
function card(title,status,description,addresses=[]){return {title,status,description,addresses,sources};}
function unresolved(f){
  return {address:f.address,blockNumber:f.blockNumber,blockHash:f.blockHash,
    summary:'The proxy matches Cutover Controls. The active implementation or authority could not be fully verified at this block.',
    cards:[
      card('Who can mint?','Mint policy unresolved','Review the current implementation and its role checks.'),
      card('Who can give the role back?','Grant paths unresolved','Direct proxy administration and the delegated code both matter.'),
      card('Can an upgrade bypass both keys?','Authority needs review','The current configuration does not establish that every upgrade path requires both signatures.')],notes:[]};
}
function reported(f,authority,implementation,owner,member,paused){
  let memberText=member===true?'The wallet signer currently holds the mint role.':member===false?'The wallet signer currently has no mint permission.':'The wallet signer’s current membership could not be read.';
  if(paused)memberText+=' Minting is paused.';
  return {address:f.address,blockNumber:f.blockNumber,blockHash:f.blockHash,
    summary:'Cutover Controls is active. Two keys govern upgrades, mint-role changes, transfer fees and reopening.',
    cards:[
      card('Who can mint?',paused?'Minting is paused':'Mint-role holders',memberText+' A permitted minter can mint directly when the token is open.',
        [entry('Wallet signer checked',owner)]),
      card('Who can give the role back?','Two keys to grant or revoke','The controller requires the wallet and post-quantum signatures to change mint permission for a specific account.',
        [entry('Role controller',authority)]),
      card('Can an upgrade bypass both keys?','Two keys to upgrade','The current contracts require both signatures on the replacement address, its code hash and initializer. A jointly approved implementation can change these rules.',
        [entry('Upgrade controller',authority),entry('Active implementation',implementation)])],
    notes:['The membership check covers the named wallet. Other accounts may also hold mint permission.']};
}
function transport(endpoint,signal) {
  let count=0;
  return async(method,params)=>{
    const timeout=AbortSignal.timeout(5000),n=++count;
    const res=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},credentials:'omit',redirect:'error',cache:'no-store',
      referrerPolicy:'no-referrer',signal:signal?AbortSignal.any([signal,timeout]):timeout,body:JSON.stringify({jsonrpc:'2.0',id:n,method,params})});
    if(!res.ok)throw Error('Public provider unavailable.');
    const j=await res.json();if(j.id!==n||j.error||!Object.hasOwn(j,'result'))throw Error('Public provider could not complete the read.');
    return j.result;
  };
}
async function inspect(f,knownProxy,rpc) {
  const tag='0x'+f.blockNumber.toString(16),address=f.address.toLowerCase();
  const verifyBlock=async()=>{const b=await rpc('eth_getBlockByNumber',[tag,false]);
    if(Number(b?.number)!==f.blockNumber||b.hash?.toLowerCase()!==f.blockHash.toLowerCase())throw Error('Selected block changed.');};
  const read=(to,selector)=>rpc('eth_call',[{to,data:selector},tag]);
  const code=to=>rpc('eth_getCode',[to,tag]);
  if(Number(await rpc('eth_chainId',[]))!==4663)throw Error('Wrong chain');
  await verifyBlock();
  try {
    const [authorityWord,implementationWord,responderWord,handoff,pause]=await Promise.all(
      ['authority','implementation','responder','handedOff','paused'].map(k=>read(address,selectors[k])));
    const authority=asAddress(authorityWord),implementation=asAddress(implementationWord),responder=asAddress(responderWord);
    if(!authority||authority===zero||!implementation||implementation===zero||asBool(handoff)!==true||asBool(pause)===null||
      responder!==knownProxy.responder||authority!==f.proxy.admin?.toLowerCase()||implementation!==f.proxy.effectiveImplementation?.toLowerCase())return unresolved(f);
    const [c,logic]=await Promise.all([code(authority),code(implementation)]);
    const [controller,m1,m2]=await Promise.all([matchControls(c,pins.controller),matchControls(logic,pins.v1),matchControls(logic,pins.v2)]);
    if(!controller || (!m1&&!m2) || controller.target!==address || controller.verifier!==verifier)return unresolved(f);
    const [t,o,key,v,verifierCode,member]=await Promise.all([read(authority,selectors.target),read(authority,selectors.owner),
      read(authority,selectors.pk),read(authority,selectors.verifier),code(verifier),
      read(address,selectors.member+controller.ownerECDSA.slice(2).padStart(64,'0')).catch(()=>null)]);
    if(asAddress(t)!==address || asAddress(o)!==controller.ownerECDSA || key?.toLowerCase()!==controller.pqPublicKey ||
      asAddress(v)!==verifier || !codeRE.test(verifierCode) || await sha(raw(verifierCode))!==verifierSHA)return unresolved(f);
    return reported(f,authority,implementation,controller.ownerECDSA,asBool(member),asBool(pause));
  } finally { await verifyBlock(); }
}

export async function assessControlsAuthority(f,{signal,rpc}={}) {
  const knownProxy=await matchControls(f.code,pins.proxy);
  if(!knownProxy)return null;
  signal?.throwIfAborted();
  if(rpc)return inspect(f,knownProxy,rpc);
  for(const endpoint of endpoints){
    try{
      const report=await inspect(f,knownProxy,transport(endpoint,signal));
      signal?.throwIfAborted();return report;
    }catch{signal?.throwIfAborted();}
  }
  return unresolved(f);
}
