import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {getCreateAddress,id,ZeroAddress} from "ethers";
import {compileWallet} from "../../core/compile.mjs";
import {materializeRuntime} from "../../core/attestation.mjs";
import {readPortfolio,savePortfolio,loadPortfolio,clearPortfolio} from "../src/portfolio.mjs";

const payer="0x1000000000000000000000000000000000000001";
const unrelated="0x1000000000000000000000000000000000000002";
const verifier="0x2000000000000000000000000000000000000001";
const made=nonce=>getCreateAddress({from:payer,nonce});
const account=made(0),trading=made(1),foreign=made(2);
const tag="0x42",hash=id("canonical block");
const template="0x"+compileWallet().evm.deployedBytecode.object;
const wallet=key=>materializeRuntime(template,{publicKey:id(key),verifier});
const code=new Map([[account,wallet("same")],[trading,wallet("same")],[foreign,wallet("another")],
  [verifier,(await readFile(new URL("../../test/guard-verifier-runtime.hex",import.meta.url),"utf8")).trim()]]);
const amounts=new Map([[account,5000000000000000n],[trading,0n],[payer,1857386235624000n],[foreign,99999999n]]);
const fixture=(options={})=>async(method,params)=>{
  switch(method){
    case "eth_chainId":return options.chain??"0x1237";
    case "eth_getBlockByNumber":return {number:tag,hash:options.reorg&&params[0]===tag?id("fork"):hash};
    case "eth_getCode":{
      assert.equal(params[1],tag);
      if(params[0]===options.unavailableCode)throw Error("unavailable");
      return (options.overrides?.get(params[0])??code.get(params[0]))||"0x";
    }
    case "eth_getTransactionCount":
      assert.equal(params[1],tag);return options.count??"0x3";
    case "eth_getBalance":{
      assert.equal(params[1],tag);
      if(params[0]===options.unavailableBalance)throw Error("unavailable");
      if(params[0]===options.malformedBalance)return "0x";
      return "0x"+(amounts.get(params[0])??0n).toString(16);
    }
    default:throw Error("not a read in this test: "+method);
  }
};

test("same-key wallets and verified fee account are counted once in exact wei",async()=>{
  const result=await readPortfolio(fixture(),{account:trading,fee:payer});
  assert.deepEqual(result.accounts.map(r=>[r.address,r.kind,r.original,r.balance]),[
    [account,"wallet",true,5000000000000000n],[trading,"wallet",false,0n],[payer,"fee",false,1857386235624000n]]);
  assert.equal(result.complete,true);assert.equal(result.total,6857386235624000n);assert.equal(result.block,66n);
  assert.equal(result.feeVerified,true);
});
test("without a fee address the extension reports only the selected wallet",async()=>{
  const r=await readPortfolio(fixture(),{account});assert.equal(r.total,amounts.get(account));assert.equal(r.accounts.length,1);assert.equal(r.feeVerified,false);
});
test("unrelated fee addresses and mismatched runtime are rejected",async()=>{
  await assert.rejects(readPortfolio(fixture(),{account,fee:unrelated}),/did not create/);
  await assert.rejects(readPortfolio(fixture(),{account,fee:account}),/separate/);
  await assert.rejects(readPortfolio(fixture({overrides:new Map([[verifier,"0x00"]])}),{account}),/signing configuration/);
  await assert.rejects(readPortfolio(fixture(),{account:ZeroAddress}),/nonzero/);
});
test("no total is presented across a missing balance or incomplete ownership read",async()=>{
  for(const options of [{unavailableCode:foreign},{unavailableBalance:account},{malformedBalance:payer}]){
    const r=await readPortfolio(fixture(options),{account:trading,fee:payer});
    assert.equal(r.complete,false);assert.equal(r.total,null);
    if(options.unavailableBalance)assert.equal(r.accounts.find(v=>v.address===account).balance,null);
  }
});
test("bounded discovery, changed block and wrong network cannot report the full total",async()=>{
  const r=await readPortfolio(fixture({count:"0x30"}),{account,fee:payer});
  assert.equal(r.scanLimited,true);assert.equal(r.complete,false);assert.equal(r.total,null);
  await assert.rejects(readPortfolio(fixture({reorg:true}),{account,fee:payer}),/changed/);
  await assert.rejects(readPortfolio(fixture({chain:"0x1"}),{account}),/Robinhood/);
});
test("old public selection migrates, fee metadata stays tied to selection, and forget clears both",()=>{
  const slots=new Map();const storage={getItem:k=>slots.get(k)??null,setItem:(k,v)=>slots.set(k,v),removeItem:k=>slots.delete(k)};
  storage.setItem("publicSwapWallet",trading.toLowerCase());
  assert.deepEqual(loadPortfolio(storage),{account:trading,fee:""});
  savePortfolio({account,fee:payer},storage);assert.deepEqual(loadPortfolio(storage),{account,fee:payer});
  storage.setItem("publicSwapWallet",trading);assert.deepEqual(loadPortfolio(storage),{account:trading,fee:""});
  assert.throws(()=>savePortfolio({account,fee:account},storage),/separate/);
  assert.deepEqual(loadPortfolio(storage),{account:trading,fee:""});
  clearPortfolio(storage);assert.deepEqual(loadPortfolio(storage),{account:"",fee:""});assert.equal(slots.size,0);
});
