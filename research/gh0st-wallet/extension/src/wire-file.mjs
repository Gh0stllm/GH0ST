// Both Android file formats are flat JSON objects. Match their wire types while
// parsing, before a generic JSON parser can discard a duplicate property.
const fields={
  payment:["schema","chainId","account","token","recipient","amount","nonce","expiry"],
  signature:["schema","digest","publicKey","signature"]
};
export function readWireFile(raw,kind) {
  const expected=fields[kind];
  if(!expected||typeof raw!=="string"||raw.length>64000)throw Error("Invalid wallet file.");
  let offset=0;
  const result=Object.create(null);
  const ws=/[\u0020\u0009\u000a\u000d]*/y;
  const string=/"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
  const chainId=/4663(?=[\u0020\u0009\u000a\u000d]*[,}])/y;
  function take(pattern){
    pattern.lastIndex=offset;
    const match=pattern.exec(raw);
    if(!match)throw Error("Invalid "+kind+" JSON field or value.");
    offset=pattern.lastIndex;return match[0];
  }
  function literal(c){take(ws);if(raw[offset++]!==c)throw Error("Invalid "+kind+" JSON structure.");}
  literal("{");
  for(let i=0;i<expected.length;i++){
    if(i)literal(",");
    take(ws);
    const key=JSON.parse(take(string));
    if(!expected.includes(key))throw Error("Unexpected "+kind+" field.");
    if(Object.hasOwn(result,key))throw Error("Duplicate "+kind+" field.");
    literal(":");take(ws);
    result[key]=key==="chainId"?Number(take(chainId)):JSON.parse(take(string));
  }
  literal("}");take(ws);
  if(offset!==raw.length)throw Error("Unexpected data after the "+kind+".");
  return result;
}
