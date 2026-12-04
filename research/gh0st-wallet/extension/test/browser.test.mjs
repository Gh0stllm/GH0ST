import assert from "node:assert/strict";
import test from "node:test";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";
import {slh_dsa_sha2_128s as slh} from "@noble/post-quantum/slh-dsa.js";
import {ZeroAddress,getBytes,hexlify} from "ethers";
import {paymentDigest} from "../../core/payment.mjs";

const dir=process.env.CHROME_EXTENSION_DIR || fileURLToPath(new URL("../unpacked/",import.meta.url));
const request={schema:"gh0st-wallet/payment-v1",chainId:4663,account:"0x"+"11".repeat(20),
  token:ZeroAddress,recipient:"0x"+"22".repeat(20),amount:"1250000000000000000",nonce:"0",
  expiry:String(Math.floor(Date.now()/1000)+3600)};
const jsonFile=(name,obj)=>({name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(obj))});
const rawFile=(name,raw)=>({name,mimeType:"application/json",buffer:Buffer.from(raw)});

test("unpacked MV3 exchanges payment files and verifies two distinct Android-format public approvals without network access",async()=>{
  const home=await mkdtemp(path.join(os.tmpdir(),"gh0st-chrome-"));
  let ctx;
  try{
    ctx=await chromium.launchPersistentContext(home,{
      executablePath:process.env.CHROME_BIN||chromium.executablePath(),
      headless:true,ignoreDefaultArgs:["--disable-extensions"],
      args:["--no-sandbox","--disable-extensions-except="+dir,"--load-extension="+dir]
    });
    const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent("serviceworker",{timeout:20000});
    const launcher=await ctx.newPage(),errors=[],external=[];
    await launcher.goto(new URL("popup.html",worker.url()).href);
    const manifest=await launcher.evaluate(()=>chrome.runtime.getManifest());
    assert.equal(manifest.manifest_version,3);
    const packageInfo=JSON.parse(await readFile(new URL("../package.json",import.meta.url),"utf8"));
    assert.equal(manifest.version,packageInfo.version);assert.equal(manifest.action.default_popup,"popup.html");
    assert.equal(manifest.permissions,undefined);
    assert.equal(manifest.host_permissions,undefined);
    assert.deepEqual(manifest.optional_host_permissions,["https://rpc.mainnet.chain.robinhood.com/*"]);
    assert.equal(await launcher.locator(".brand img").evaluate(im=>im.complete&&im.naturalWidth===128),true);
    // Exercise the real toolbar-launch message and its persistent review tab.
    const opened=ctx.waitForEvent("page");
    await launcher.getByRole("button",{name:"Import request"}).click();
    const page=await opened;
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{if(/^https?:/.test(r.url()))external.push(r.url());});
    await page.getByRole("heading",{name:"Import request"}).waitFor();
    assert.equal(await page.evaluate(async()=>(await chrome.windows.getCurrent()).type),"normal");
    await page.locator("#show-compose").click();
    assert.equal(await page.locator("#network").inputValue(),String(request.chainId));
    await page.locator("#account").fill(request.account);
    await page.locator("#recipient").fill(request.recipient);
    await page.locator("#amount").fill("1.25");await page.locator("#nonce").fill("0");
    await page.getByRole("button",{name:/Review transfer/}).click();
    await page.locator("#review").waitFor({state:"visible"});
    assert.equal(await page.locator("#to").textContent(),request.recipient);
    assert.equal(await page.locator("#from").textContent(),request.account);
    assert.equal(await page.locator("#send-amount").textContent(),"1.25");
    assert.equal(await page.locator("#check-panel").getAttribute("data-tone"),"");
    assert.equal(await page.locator("#preflight-status").textContent(),"");
    assert.equal(await page.locator("#simulate-status").textContent(),"");
    await page.locator("#transaction-details summary").click();
    assert.equal(await page.locator("#details-list").isVisible(),true);
    await page.locator("#transaction-details summary").click();
    const event=page.waitForEvent("download");
    await page.locator("#save-request").click();
    const file=await event;
    const made=JSON.parse(await readFile(await file.path()));
    assert.equal(made.amount,request.amount);assert.equal(made.chainId,request.chainId);assert.equal(made.token,ZeroAddress);
    await page.locator("#edit").click();
    await page.locator("#asset").selectOption("erc20");
    await page.locator("#token").fill("0x"+"33".repeat(20));
    await page.locator("#amount").fill("1300000");
    await page.getByRole("button",{name:/Review transfer/}).click();
    await page.locator("#review").waitFor({state:"visible"});
    assert.equal(await page.locator("#send-unit").textContent(),"base units");
    assert.equal(await page.locator("#send-amount").textContent(),"1300000");
    assert.equal(await page.locator("#review-asset").textContent(),"0x"+"33".repeat(20));
    await page.locator("#edit").click();
    const encoded=JSON.stringify(request);
    for(const bad of [
      encoded.replace('"chainId":4663','"chainId":4663.0'),encoded.replace('"chainId":4663','"chainId":4.663e3'),
      encoded.replace('"nonce":"0"','"\\u006eonce":"7","nonce":"0"')
    ]){
      await page.locator("#import-request").setInputFiles(rawFile("invalid-request.json",bad));
      await page.waitForFunction(()=>document.querySelector("#form-status").dataset.tone==="error");
      assert.equal(await page.locator("#review").isVisible(),false);
    }
    await page.locator("#import-request").setInputFiles(jsonFile("from-android.json",request));
    const digest=paymentDigest(request);
    await page.waitForFunction(d=>document.querySelector("#summary").textContent.includes(d),digest);
    await page.locator("#verify-panel > summary").click();
    const views=["primary","second"],pairs=[slh.keygen(),slh.keygen()],envelopes=[];
    for(let i=0;i<2;i++){
      const role=views[i],key=pairs[i],pk=hexlify(key.publicKey);
      const approval={schema:"gh0st-wallet/signature-v1",digest,publicKey:pk,signature:hexlify(slh.sign(getBytes(digest),key.secretKey))};
      envelopes.push(approval);
      if(i===1)await page.locator("#cosign summary").click();
      await page.locator("#"+role+"-key").fill(pk);
      if(i===0){
        const duplicate=JSON.stringify(approval).replace('{"schema"', '{"digest":"0x00","schema"');
        await page.locator("#primary-file").setInputFiles(rawFile("ambiguous.json",duplicate));
        await page.waitForFunction(()=>document.querySelector("#primary-status").dataset.tone==="error");
        assert.equal(await page.locator("#simulate").isEnabled(),false);
      }
      await page.locator("#"+role+"-file").setInputFiles(jsonFile(role+".json",approval));
      await page.waitForFunction(id=>document.getElementById(id+"-status").dataset.tone==="ok",role);
    }
    assert.equal(await page.locator("#simulate").isEnabled(),true);
    await page.locator("#import-request").setInputFiles(jsonFile("wrong-network.json",{...request,chainId:4663001}));
    await page.waitForFunction(()=>document.getElementById("form-status").dataset.tone==="error");
    assert.equal(await page.locator("#review").isVisible(),false);
    const changed={...request,recipient:"0x"+"33".repeat(20)};
    await page.locator("#import-request").setInputFiles(jsonFile("changed.json",changed));
    await page.waitForFunction(d=>document.querySelector("#summary").textContent.includes(d),paymentDigest(changed));
    await page.locator("#verify-panel > summary").click();
    await page.locator("#primary-file").setInputFiles(jsonFile("old-signature.json",envelopes[0]));
    await page.waitForFunction(()=>document.getElementById("primary-status").dataset.tone==="error");
    assert.equal(await page.locator("#simulate").isEnabled(),false);
    for(const width of [390,320]){
      await page.setViewportSize({width,height:820});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }
    await page.locator("#import-request").setInputFiles(jsonFile("expired.json",{...request,expiry:"1"}));
    await page.waitForFunction(()=>document.getElementById("form-status").dataset.tone==="error");
    if(process.env.ANDROID_REQUEST || process.env.ANDROID_ENVELOPE || process.env.ANDROID_PUBLIC_KEY) {
      assert(process.env.ANDROID_REQUEST&&process.env.ANDROID_ENVELOPE&&process.env.ANDROID_PUBLIC_KEY,"Supply all three Android fixture inputs.");
      const deviceRequest=JSON.parse(await readFile(process.env.ANDROID_REQUEST,"utf8"));
      await page.locator("#import-request").setInputFiles(process.env.ANDROID_REQUEST);
      await page.waitForFunction(d=>document.querySelector("#summary").textContent.includes(d),paymentDigest(deviceRequest));
      if(process.env.CHROME_REVIEW_SCREENSHOT) {
        await page.setViewportSize({width:430,height:760});
        await page.locator("main.wallet").screenshot({path:process.env.CHROME_REVIEW_SCREENSHOT});
      }
      await page.locator("#verify-panel > summary").click();
      await page.locator("#primary-key").fill(process.env.ANDROID_PUBLIC_KEY);
      await page.locator("#primary-file").setInputFiles(process.env.ANDROID_ENVELOPE);
      await page.waitForFunction(()=>document.getElementById("primary-status").dataset.tone==="ok");
      assert.equal(await page.locator("#simulate").isEnabled(),true);
      console.info("Loaded the provided Android approval in actual Chromium; the pinned public key and payment digest matched.");
    }
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.info("Checked actual unpacked extension, signatures, modified recipient, expiry, 390/320px and zero HTTP requests.");
  }finally{
    if(ctx)await ctx.close();
    await rm(home,{recursive:true,force:true});
  }
});
