import test from "node:test";
import assert from "node:assert/strict";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";
import {AbiCoder,ZeroAddress,toQuantity} from "ethers";
import {compileWallet} from "../../core/compile.mjs";
import {part,format,amountUnits,identify,feeCap} from "../src/swap-core.mjs";

test("balance shortcuts round down exactly in the smallest units of the token",()=>{
  for(const digits of [0,2,6,8,18,77]){
    for(const b of [0n,1n,3n,7n,1001n,90071992547409931234567891n,(1n<<256n)-1n]){
      for(const p of [25,50,75,100]){
        const amount=part(b,p);
        assert(amount<=b&&amount*100n<=b*BigInt(p)&&(amount+1n)*100n>b*BigInt(p));
        if(amount)assert.equal(amountUnits(format(amount,digits),digits),amount);
      }
    }
  }
  assert.equal(amountUnits(".001",18),1000000000000000n);
  for(const s of ["1.1e3","0","-1","1.001"])assert.throws(()=>amountUnits(s,2));
  assert.equal(identify("eth").address,ZeroAddress);
  assert.equal(identify(identify("NVDA").address.toLowerCase()).ticker,"NVDA");
  assert.throws(()=>part(1n,99));assert.throws(()=>identify("0x123"));
  assert.equal(feeCap(11n),104000000n);
});

const dir=process.env.CHROME_EXTENSION_DIR||fileURLToPath(new URL("../unpacked/",import.meta.url));
test("packaged swap, funded wallet, guest, failures and phone handoff",async t=>{
  const routerCodes=process.env.SWAP_ROUTER_FIXTURE?JSON.parse(await readFile(process.env.SWAP_ROUTER_FIXTURE,"utf8")):{};
  const wallet="0x"+"13".repeat(20),fake="0x"+"25".repeat(20);
  const runtime="0x"+compileWallet("GhostWalletV5").evm.deployedBytecode.object;
  const abi=AbiCoder.defaultAbiCoder(),methods=new Set(),headHash="0x"+"18".repeat(32);
  let funds=1000000000000000003n,fail=false,reorg=false;
  const qty="10000000000000000",gas="120000";
  async function result(m,p){
    methods.add(m);
    switch(m){
      case "eth_chainId":return "0x1237";
      case "eth_gasPrice":return "0x64";
      case "eth_getBlockByNumber":return {number:"0x24",timestamp:"0x12",hash:reorg&&p[0]!=="latest"?"0x"+"01".repeat(32):headHash};
      case "eth_getBalance":return toQuantity(funds);
      case "eth_getCode":{
        const addr=p[0].toLowerCase();
        if(addr===wallet)return runtime;if(addr===fake)return "0x";
        if(!routerCodes[addr]){
          const req=await fetch("https://rpc.mainnet.chain.robinhood.com",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:m,params:[addr,"latest"]})});
          routerCodes[addr]=(await req.json()).result;
        }
        return routerCodes[addr];
      }
      case "eth_call":{
        const {to,data}=p[0];
        if(data.startsWith("0x313ce567"))return abi.encode(["uint8"],[identify(to).decimals]);
        if(data.startsWith("0x70a08231"))return abi.encode(["uint256"],[funds]);
        if(to.toLowerCase().startsWith("0x33e885"))return abi.encode(["uint256","uint160","uint32","uint256"],[qty,1,1,gas]);
        if(to.toLowerCase().startsWith("0x8dc178"))return abi.encode(["uint256","uint256"],[BigInt(qty)*2n,gas]);
      }
    }
    throw Error("Unexpected request "+m);
  }
  const home=await mkdtemp(path.join(os.tmpdir(),"gh0st-swap-qa-"));
  let ctx;
  try{
    ctx=await chromium.launchPersistentContext(home,{headless:true,executablePath:process.env.CHROME_BIN||chromium.executablePath(),
      ignoreDefaultArgs:["--disable-extensions"],args:["--disable-extensions-except="+dir,"--load-extension="+dir]});
    const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent("serviceworker");
    await ctx.addInitScript(()=>{if(globalThis.chrome?.permissions){chrome.permissions.request=async()=>true;chrome.permissions.contains=async()=>true;}});
    await ctx.route(/^https?:/,async route=>{
      assert.equal(route.request().url(),"https://rpc.mainnet.chain.robinhood.com/");
      const {id,method,params}=route.request().postDataJSON();
      const body=fail?{error:{code:-32603,message:"Temporarily unavailable"}}:{result:await result(method,params)};
      await route.fulfill({json:{jsonrpc:"2.0",id,...body}});
    });
    const launcher=await ctx.newPage();
    await launcher.goto(new URL("popup.html",worker.url()).href);
    const opened=ctx.waitForEvent("page");await launcher.locator("#swap").click();const page=await opened;
    page.setDefaultTimeout(5000);await page.locator("#from-picker").waitFor();const hits=[];
    page.on("pageerror",e=>hits.push(e.message));const el=id=>page.locator("#"+id);
    for(const [preference,active] of [["no-preference",true],["reduce",false]]){
      await page.emulateMedia({reducedMotion:preference});
      await el("to-picker").click();
      assert.equal(await el("picker").evaluate(node=>getComputedStyle(node).animationName!=="none"),active);
      assert.equal(await el("search").evaluate(node=>node===document.activeElement),true);
      await page.keyboard.press("Escape");
      assert.equal(await el("to-picker").evaluate(node=>node===document.activeElement),true);
    }
    await page.emulateMedia({reducedMotion:"no-preference"});
    const pick=async(side,value)=>{await el(side+"-picker").click();await el("search").fill(value);await el("results").getByRole("button").first().click();};
    assert.equal(await page.locator(".presets button:disabled").count(),4);assert(await el("preview").isDisabled());
    await el("to-picker").click();await el("search").fill("no such token");assert.match(await el("results").innerText(),/No matching/);await page.keyboard.press("Escape");
    await pick("to","NVDA");await el("size").fill(".001");
    for(const width of [320,390,448]){
      await page.setViewportSize({width,height:750});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      for(const btn of await page.locator(".presets button").all())assert((await btn.boundingBox()).height>=44);
    }
    await el("size").blur();
    assert.equal(await el("size").inputValue(),"0.001","show the full fractional amount after editing");
    await page.evaluate(()=>chrome.permissions.request=async()=>false);
    await el("preview").click();await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("Allow Robinhood"));
    await page.evaluate(()=>chrome.permissions.request=async()=>true);
    await el("preview").click();await el("review-title").waitFor();
    assert.match(await el("floor").innerText(),/^0\.0199 NVDA$/);
    assert.match(await el("pay").innerText(),/^0\.001 ETH$/);
    await el("continue").click();await el("qr").waitFor();
    if(process.env.SWAP_TEST_QR)await el("qr").screenshot({path:process.env.SWAP_TEST_QR});
    await el("edit").click();await el("flip").click();
    assert.equal(await el("size").inputValue(),"");assert.match(await el("from-picker").innerText(),/NVDA/);
    await el("flip").click();await el("account-toggle").click();await el("address").fill(fake);
    await page.getByRole("button",{name:"Use address"}).click();await page.waitForFunction(()=>document.querySelector("#account-status").textContent.includes("Receive"));
    await el("address").fill(wallet);await page.getByRole("button",{name:"Use address"}).click();
    const chip=p=>page.locator(".presets").getByRole("button",{name:p+"%",exact:true});
    for(const percent of [25,50,75,100]){
      await chip(percent).click();
      await page.waitForFunction(expected=>document.querySelector("#size").value===expected,format(part(funds,percent),18));
      assert.equal(await chip(percent).getAttribute("aria-pressed"),"true");
    }
    funds=2000000000000000000n;await chip(50).click();
    await page.waitForFunction(()=>document.querySelector("#size").value==="1");
    funds=1000000000000000003n;
    await el("size").fill(".001");assert.equal(await chip(100).getAttribute("aria-pressed"),"false");
    if(process.env.SWAP_TEST_SCREEN){await el("size").blur();await page.mouse.move(0,0);await page.waitForFunction(()=>document.querySelector("#estimate").textContent.includes("NVDA"));await page.screenshot({path:process.env.SWAP_TEST_SCREEN});}
    funds=0n;await el("preview").click();await el("review-title").waitFor();assert(await el("continue").isDisabled());assert.match(await el("notice").innerText(),/needs another/);
    await el("edit").click();await page.waitForFunction(()=>document.querySelector("#balance").textContent.includes("Available"));
    assert.equal(await page.locator(".presets button:disabled").count(),4);
    reorg=true;await el("preview").click();await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("block changed"));reorg=false;
    fail=true;await el("preview").click();await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("RPC"));fail=false;
    await el("account-toggle").click();await el("forget").click();assert.equal(await el("account-toggle").innerText(),"Add wallet");
    assert.equal(await page.evaluate(()=>localStorage.getItem("publicSwapWallet")),null);
    // Profiles from the previous release may have a saved public address. Using or
    // clearing a different address for a swap must leave that home choice intact.
    await page.evaluate(address=>localStorage.setItem("publicSwapWallet",address),wallet);
    await page.reload();await el("account-toggle").click();assert.equal(await el("address").inputValue(),wallet);
    await el("forget").click();assert.equal(await el("account-toggle").innerText(),"Add wallet");
    assert.equal(await page.evaluate(()=>localStorage.getItem("publicSwapWallet")),wallet);
    await page.reload();await el("account-toggle").click();assert.equal(await el("address").inputValue(),wallet);
    assert.deepEqual(hits,[]);assert([...methods].every(m=>["eth_chainId","eth_getBlockByNumber","eth_getBalance","eth_getCode","eth_gasPrice","eth_call"].includes(m)));
  }finally{await ctx?.close();await rm(home,{recursive:true,force:true});}
});
