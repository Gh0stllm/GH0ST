import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import ganache from "ganache";
import {getBytes,hexlify,ZeroAddress} from "ethers";
import {slh_dsa_sha2_128s as slh} from "@noble/post-quantum/slh-dsa.js";
import {compileWallet} from "../../core/compile.mjs";
import {materializeRuntime} from "../../core/attestation.mjs";
import {paymentDigest} from "../../core/payment.mjs";
import {readAccount,readRpc,inspectRequest,simulate} from "../src/review.mjs";

test("desktop simulates only an attested, funded, correctly cosigned wallet; read method allowlist rejects writes",async()=>{
  await assert.rejects(readRpc(4663)("eth_sendTransaction",[]),/read-only/);
  const artifact=compileWallet();
  const verifier="0x891B273174f1F29653841Ff209111227cc3b7d72";
  const verifierCode=(await readFile(new URL("../../test/guard-verifier-runtime.hex",import.meta.url),"utf8")).trim();
  const account="0x"+"11".repeat(20),recipient="0x"+"22".repeat(20);
  const primary=slh.keygen(),second=slh.keygen(),foreign=slh.keygen();
  const config={publicKey:hexlify(primary.publicKey),secondPublicKey:hexlify(second.publicKey),verifier,nativeCosignThreshold:100};
  const runtime=materializeRuntime("0x"+artifact.evm.deployedBytecode.object,config);
  const chainId=4663;
  {
    const isolated=ganache.provider({chain:{chainId,hardfork:"shanghai"},logging:{quiet:true}});
    const rpc=(method,params=[])=>isolated.request({method,params});
    try{
      assert.throws(()=>readRpc(1),/Unsupported chain/);
      await assert.rejects(readAccount(rpc,chainId,account,ZeroAddress),/code/);
      await rpc("evm_setAccountCode",[verifier,verifierCode]);await rpc("evm_setAccountCode",[account,runtime]);
      await rpc("evm_setAccountBalance",[account,"0xffffffffffffff"]);
      const state=await readAccount(rpc,chainId,account,ZeroAddress);
      assert.equal(state.publicKey,config.publicKey);assert.equal(state.nativeCosignThreshold,"100");assert.equal(state.nextNonce,"0");
      const p={schema:"gh0st-wallet/payment-v1",chainId,account,recipient,token:ZeroAddress,amount:"101",nonce:"0",expiry:String(Math.floor(Date.now()/1000)+3600)};
      const inspected=await inspectRequest(rpc,p);
      assert.equal(inspected.needsSecond,true);assert(inspected.balance>=BigInt(p.amount));
      assert.equal((await inspectRequest(rpc,{...p,amount:"99"})).needsSecond,false);
      await assert.rejects(inspectRequest(rpc,{...p,expiry:"1"}),/expired/);
      await assert.rejects(inspectRequest(rpc,{...p,amount:(inspected.balance+1n).toString()}),/insufficient/);
      await assert.rejects(inspectRequest(rpc,{...p,token:recipient}),/no code/);
      const digest=paymentDigest(p);
      const sign=key=>({schema:"gh0st-wallet/signature-v1",digest,publicKey:hexlify(key.publicKey),signature:hexlify(slh.sign(getBytes(digest),key.secretKey))});
      const a=sign(primary),b=sign(second);
      await assert.rejects(simulate(rpc,p,a,undefined),/second signer/);
      await assert.rejects(simulate(rpc,p,a,sign(foreign)),/signature/);
      await assert.rejects(simulate(rpc,{...p,nonce:"1"},a,b),/nonce/);
      await assert.rejects(simulate(rpc,{...p,chainId:4663001},a,b),/network|supported/);
      const before=await rpc("eth_getBalance",[recipient,"latest"]);
      const valid=await simulate(rpc,p,a,b);
      assert.equal(valid.needsSecond,true);assert(valid.gas>0n);assert(valid.fee!=="0.0");
      assert.equal(await rpc("eth_getBalance",[recipient,"latest"]),before);
      assert.equal((await readAccount(rpc,chainId,account,ZeroAddress)).nextNonce,"0");
    }finally{await isolated.disconnect();}
  }
});
