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
const account="0x"+"11".repeat(20),recipient="0x"+"22".repeat(20),other="0x"+"33".repeat(20);
const key=slh.keygen();
const pk=hexlify(key.publicKey);
const file=(name,raw)=>({name,mimeType:"application/json",buffer:Buffer.from(raw)});
const sample=()=>({schema:"gh0st-wallet/payment-v1",chainId:4663,account,recipient,token:ZeroAddress,
  amount:"1000000000000000",nonce:"0",expiry:String(Math.floor(Date.now()/1000)+120)});
async function approval(page,role,p) {
  const digest=paymentDigest(p);
  const envelope={schema:"gh0st-wallet/signature-v1",digest,publicKey:pk,signature:hexlify(slh.sign(getBytes(digest),key.secretKey))};
  await page.locator("#"+role+"-key").fill(pk);
  await page.locator("#"+role+"-file").setInputFiles(file("approval.json",JSON.stringify(envelope)));
}
async function matchStatus(page,id,tone) {
  await page.waitForFunction(([i,t])=>document.getElementById(i+"-status").dataset.tone===t,[id,tone]);
}
async function importRequest(page,p) {
  await page.locator("#import-request").setInputFiles(file("payment.json",JSON.stringify(p)));
  await page.waitForFunction(d=>!document.getElementById("review").hidden&&document.getElementById("details-list").textContent.includes(d),paymentDigest(p));
}

test("packaged wallet edge cases in a disposable Chrome profile",async t=>{
  const home=await mkdtemp(path.join(os.tmpdir(),"gh0st-browser-boundaries-"));
  let ctx;
  try{
    ctx=await chromium.launchPersistentContext(home,{executablePath:process.env.CHROME_BIN||chromium.executablePath(),
      headless:true,ignoreDefaultArgs:["--disable-extensions"],args:["--no-sandbox","--disable-extensions-except="+dir,"--load-extension="+dir]});
    const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent("serviceworker",{timeout:15000});
    const url=new URL("wallet.html",worker.url()).href;
    const newPage=async (sub,clockStart)=>{
      const page=await ctx.newPage();sub.after(()=>page.close());page.setDefaultTimeout(5000);
      if(clockStart)await page.clock.install({time:clockStart});
      await page.goto(url);return page;
    };
    // Every permitted RPC in this test ends at a local fixture. Other external requests are blocked.
    let rpcStatus=503, requests=[];
    await ctx.route(/^https?:\/\//,async route=>{
      assert.equal(route.request().url(),"https://rpc.mainnet.chain.robinhood.com/");
      const body=route.request().postDataJSON();requests.push(body.method);
      await route.fulfill({status:rpcStatus,contentType:"application/json",headers:{"Access-Control-Allow-Origin":"*"},body:JSON.stringify({jsonrpc:"2.0",id:body.id,result:"0x1"})});
    });
    await t.test("changing asset or token contract requires a new amount",async sub=>{
      const page=await newPage(sub);
      await page.locator("#asset").selectOption("erc20");await page.locator("#token").fill(other);
      await page.locator("#amount").fill("1200000");
      await page.locator("#asset").selectOption("native");
      assert.equal(await page.locator("#amount").inputValue(),"","old token amount carried into ETH");
      await page.locator("#amount").fill("2");await page.locator("#asset").selectOption("erc20");
      assert.equal(await page.locator("#amount").inputValue(),"");
      await page.locator("#amount").fill("800");await page.locator("#token").fill(recipient);
      assert.equal(await page.locator("#amount").inputValue(),"");
    });
    await t.test("account switch clears previous signer keys and manually reviewed nonce",async sub=>{
      const page=await newPage(sub),p=sample();await importRequest(page,p);
      await page.locator("#verify-panel > summary").click();await approval(page,"primary",p);await matchStatus(page,"primary","ok");
      await page.locator("#edit").click();await page.locator("#account").fill(other);
      assert.equal(await page.locator("#primary-key").inputValue(),"","key from previous account is still shown");
      assert.equal(await page.locator("#nonce").inputValue(),"");
      await importRequest(page,{...p,account:other});assert(await page.locator("#simulate").isDisabled());
    });
    await t.test("a request expiring on screen visibly clears its approval and handoff actions",async sub=>{
      const start=new Date();
      const page=await newPage(sub,start),p=sample();
      p.expiry=String(Math.floor(start.getTime()/1000)+3600);
      await importRequest(page,p);await page.locator("#verify-panel > summary").click();
      await approval(page,"primary",p);await matchStatus(page,"primary","ok");
      try{
        await page.clock.fastForward(3_601_000);
        assert(await page.locator("#save-request").isDisabled(),"expired request still offers enabled export");
        assert(await page.locator("#simulate").isDisabled());assert(await page.locator("#preflight").isDisabled());
        assert.match(await page.locator("#handoff-status").innerText(),/expired/i);
        assert.equal(await page.locator("#primary-status").innerText(),"");
        await importRequest(page,{...p,expiry:String(BigInt(p.expiry)+3600n)});
        assert(await page.locator("#save-request").isEnabled());assert(await page.locator("#simulate").isDisabled());
      }finally{
        await page.clock.setSystemTime(new Date());
      }
    });
    await t.test("independent signers are required in either order of file import",async sub=>{
      const page=await newPage(sub),p=sample();await importRequest(page,p);
      await page.locator("#verify-panel > summary").click();await page.locator("#cosign > summary").click();
      await approval(page,"second",p);await matchStatus(page,"second","ok");
      await approval(page,"primary",p);
      await page.waitForFunction(()=>document.getElementById("primary-status").dataset.tone!=="");
      assert.equal(await page.locator("#primary-status").getAttribute("data-tone"),"error");
      assert(await page.locator("#simulate").isDisabled());
    });
    await t.test("wire file size boundary, invalid field types and fresh valid import after each error",async sub=>{
      const page=await newPage(sub),p=sample();const raw=JSON.stringify(p);
      for(const invalid of [raw.padEnd(64001),raw+"{}",JSON.stringify({...p,extra:"unused"}),JSON.stringify({...p,recipient:null}),
        JSON.stringify({...p,amount:(1n<<256n).toString()}),JSON.stringify({...p,chainId:"4663"}),JSON.stringify({...p,nonce:"00"}),
        JSON.stringify({...p,recipient:recipient.slice(2)}),JSON.stringify({...p,account:account.slice(2)}),JSON.stringify({...p,token:other.slice(2)})]){
        await page.locator("#import-request").setInputFiles(file("invalid.json",invalid));await matchStatus(page,"form","error");
        assert(await page.locator("#review").isHidden());await importRequest(page,p);assert(await page.locator("#save-request").isEnabled());
      }
      await page.locator("#import-request").setInputFiles(file("exact.json",raw.padEnd(64000)));
      await page.locator("#review").waitFor();const downloaded=page.waitForEvent("download");await page.locator("#save-request").click();
      assert.deepEqual(JSON.parse(await readFile(await (await downloaded).path(),"utf8")),p);
    });
    await t.test("full-width wire expiry remains exact in the review and export; editing requires a usable local date",async sub=>{
      const page=await newPage(sub),p={...sample(),expiry:((1n<<256n)-1n).toString()};
      await importRequest(page,p);assert.match(await page.locator("#details-list").textContent(),/Expiry \(Unix seconds\)/);
      assert((await page.locator("#details-list").textContent()).includes(p.expiry));
      const next=page.waitForEvent("download");await page.locator("#save-request").click();
      assert.deepEqual(JSON.parse(await readFile(await (await next).path(),"utf8")),p);
      await page.locator("#edit").click();assert.equal(await page.locator("#expiry").inputValue(),"");
      await page.getByRole("button",{name:/Review transfer/}).click();assert(await page.locator("#review").isHidden());
      const normal=sample();await importRequest(page,normal);
      assert((await page.locator("#details-list").textContent()).includes(new Date(Number(normal.expiry)*1000).toISOString()));
      await page.locator("#edit").click();await page.getByRole("button",{name:/Review transfer/}).click();await page.locator("#review").waitFor();
      assert((await page.locator("#details-list").textContent()).includes(paymentDigest(normal)));
    });
    await t.test("denied permission, unavailable RPC and wrong chain show errors without destroying offline review",async sub=>{
      const page=await newPage(sub),p=sample();await importRequest(page,p);requests=[];
      await page.evaluate(()=>{chrome.permissions.request=async()=>false;});
      await page.locator("#preflight").click();await matchStatus(page,"preflight","error");
      assert.match(await page.locator("#preflight-status").textContent(),/declined/);assert.deepEqual(requests,[]);
      await page.evaluate(()=>{chrome.permissions.request=async()=>true;});
      rpcStatus=503;await page.locator("#preflight").click();await matchStatus(page,"preflight","error");
      assert.match(await page.locator("#preflight-status").textContent(),/did not answer/);
      rpcStatus=200;await page.locator("#preflight").click();await matchStatus(page,"preflight","error");
      assert.match(await page.locator("#preflight-status").textContent(),/wrong chain/);
      assert.deepEqual(requests,["eth_chainId","eth_chainId"]);assert(await page.locator("#save-request").isEnabled());
    });
    await t.test("a second window starts empty; keyboard edit resets approval and keeps exact recipient visible",async sub=>{
      const page=await newPage(sub),p=sample();await importRequest(page,p);
      const second=await newPage(sub);assert(await second.locator("#review").isHidden());assert.equal(await second.locator("#account").inputValue(),"");
      await page.locator("#verify-panel > summary").focus();await page.keyboard.press("Enter");
      await approval(page,"primary",p);await matchStatus(page,"primary","ok");
      await page.locator("#edit").focus();await page.keyboard.press("Enter");
      assert.equal(await page.locator("#recipient").evaluate(n=>document.activeElement===n),true);
      await page.locator("#recipient").fill(other);await page.locator("#recipient").press("Enter");await page.locator("#review").waitFor();
      assert(await page.locator("#simulate").isDisabled());assert.equal(await page.locator("#to").textContent(),other);
    });
    await t.test("a transfer inherits the home wallet and an imported or edited draft cannot switch it",async sub=>{
      const page=await newPage(sub);
      await page.evaluate(address=>localStorage.setItem("publicSwapWallet",address),account);
      await page.reload();assert.equal(await page.locator("#account").inputValue(),account);
      await page.locator("#account").fill(other);
      assert.equal(await page.evaluate(()=>localStorage.getItem("publicSwapWallet")),account);
      await importRequest(page,{...sample(),account:other});
      assert.equal(await page.locator("#from").textContent(),other);
      const next=await newPage(sub);
      assert.equal(await next.locator("#account").inputValue(),account);
      assert.equal(await next.locator("#nonce").inputValue(),"");
      assert.equal(await next.locator("#recipient").inputValue(),"");
    });
  }finally{if(ctx)await ctx.close();await rm(home,{recursive:true,force:true});}
});
