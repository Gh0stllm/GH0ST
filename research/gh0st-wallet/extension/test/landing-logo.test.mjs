import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";
import os from "node:os";
import {chromium} from "playwright-core";

const dir=process.env.CHROME_EXTENSION_DIR||fileURLToPath(new URL("../unpacked/",import.meta.url));
test("landing art glints and winks, then sleeps; reduced motion restores the original",async()=>{
  const profile=await mkdtemp(path.join(os.tmpdir(),"gh0st-logo-"));
  let context;
  try{
    context=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.CHROME_BIN||chromium.executablePath(),
      ignoreDefaultArgs:["--disable-extensions"],args:["--disable-extensions-except="+dir,"--load-extension="+dir]});
    const worker=context.serviceWorkers()[0]||await context.waitForEvent("serviceworker");
    const tab=await context.newPage();const jsErrors=[];tab.on("pageerror",e=>jsErrors.push(e.message));
    await tab.bringToFront();await tab.emulateMedia({reducedMotion:"no-preference"});
    await tab.setViewportSize({width:392,height:490});
    await tab.addInitScript(()=>{
      const trace=[];
      window.heroFrames=trace;
      let start;
      function sample(timestamp){
        const canvas=document.querySelector("#living-mark");
        if(canvas&&!canvas.hidden){
          start??=timestamp;
          const data=canvas.getContext("2d").getImageData(0,0,320,320).data;
          let glint=0,eye=0;
          for(let y=0;y<130;y+=2)for(let x=0;x<320;x+=2)glint+=data[4*(320*y+x)+2];
          for(let y=136;y<=152;y++)for(let x=169;x<=189;x++){
            const i=4*(320*y+x);if(data[i]>150&&data[i+2]>130)eye++;
          }
          trace.push({age:timestamp-start,eye,glint,cornerAlpha:data[3]});
          if(timestamp-start>=1850)return;
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    await tab.goto(new URL("popup.html",worker.url()).href);
    await tab.waitForFunction(()=>window.heroFrames.at(-1)?.age>=1850,null,{timeout:10000});
    const frames=await tab.evaluate(()=>window.heroFrames);
    const last=frames.at(-1);
    assert(Math.max(...frames.map(f=>f.glint))>last.glint+250,"lit dots should brighten");
    assert(Math.min(...frames.map(f=>f.eye))<last.eye*.65,"right eye should wink");
    assert(frames.every(f=>f.cornerAlpha===0),"the animated logo must keep its background transparent");
    assert(frames.filter(f=>f.age>1500).every(f=>f.glint===last.glint&&f.eye===last.eye),"logo should rest");
    if(process.env.LANDING_LOGO_SHOT)await tab.screenshot({path:process.env.LANDING_LOGO_SHOT});
    await tab.emulateMedia({reducedMotion:"reduce"});
    await tab.waitForFunction(()=>document.querySelector("#living-mark").hidden);
    assert(await tab.locator("#landing-mark").isVisible());
    await tab.emulateMedia({reducedMotion:"no-preference"});
    await tab.waitForFunction(()=>!document.querySelector("#living-mark").hidden);
    await tab.locator("#swap").focus();assert(await tab.locator("#swap").evaluate(el=>el===document.activeElement));
    await tab.setViewportSize({width:320,height:600});
    for(const rootSize of ["16px","32px"]){
      await tab.evaluate(size=>{document.documentElement.style.fontSize=size;},rootSize);
      const layout=await tab.evaluate(()=>{
        const live=document.querySelector("#living-mark");
        const active=live.hidden?document.querySelector("#landing-mark"):live;
        const art=active.getBoundingClientRect();
        const title=document.querySelector(".desk-card h1").getBoundingClientRect();
        return {
          canvasWidth:document.documentElement.scrollWidth,
          viewportWidth:innerWidth,
          backgroundBottom:document.querySelector(".wallet").getBoundingClientRect().bottom,
          viewportHeight:innerHeight,
          artVisible:art.width>0 && art.height>0 && getComputedStyle(active).visibility==="visible",
          textAndArtOverlap:Math.min(title.right,art.right)-Math.max(title.left,art.left)>1 &&
            Math.min(title.bottom,art.bottom)-Math.max(title.top,art.top)>1
        };
      });
      assert(layout.canvasWidth<=layout.viewportWidth,"the popup must fit narrow screens");
      assert(layout.backgroundBottom>=layout.viewportHeight-1,"the wallet background should fill the window");
      assert(layout.artVisible,"the artwork should remain visible");
      assert(!layout.textAndArtOverlap,"the mark and title need separate space");
    }
    assert.deepEqual(jsErrors,[]);
  }finally{await context?.close();await rm(profile,{recursive:true,force:true});}
});
