// Deterministic browser replay; no live recognition or external page assets.
import { createRequire } from "node:module";
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
const root=fileURLToPath(new URL("../../game/",import.meta.url));
const require=createRequire(new URL("../../game/package.json",import.meta.url));
const output=path.resolve(process.argv[2]||path.join(root,"node_modules/baos-pop"));
mkdirSync(output,{recursive:true});
const exe=process.env.CHROME_PATH||["/usr/bin/google-chrome","/usr/bin/chromium","/usr/bin/chromium-browser"].find(existsSync);
const server=await require("vite").preview({root,configFile:false,preview:{host:"127.0.0.1",port:5381}});
try{
  const browser=await require("puppeteer-core").launch({executablePath:exe,headless:true,args:["--no-sandbox"]});
  try{
    const page=await browser.newPage(),errors=[],scans=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{if(r.method()!=="GET"||r.url().includes("/api/"))scans.push(r.url());});
    await page.setViewport({width:390,height:800});
    await page.evaluateOnNewDocument(()=>{
      const queue=new Map();let id=0,now=100;
      window.requestAnimationFrame=fn=>{queue.set(++id,fn);return id;};
      window.cancelAnimationFrame=i=>queue.delete(i);
      window.advance=ms=>{
        do{
          const dt=Math.min(40,ms);
          now+=dt;ms-=dt;
          const tasks=[...queue.values()];queue.clear();
          tasks.forEach(fn=>fn(now));
        }while(ms>0);
      };
    });
    await page.goto(server.resolvedUrls.local[0]+"niuma.html",{waitUntil:"networkidle0"});
    const advance=ms=>page.evaluate(n=>window.advance(n),ms);
    const state=async s=>assert.equal(await page.$eval("main",el=>el.dataset.state),s);
    const shot=async name=>{
      await page.screenshot({path:path.join(output,name+".png")});
      assert.equal(await page.$eval("canvas",el=>el.getContext("2d").getImageData(3,3,1,1).data[3]),255,name+" empty frame");
    };
    const click=sel=>page.$eval(sel,b=>b.click());
    await state("ready");await advance(0);await shot("ready");
    await click("#shutter");await advance(940);await state("hunt");await shot("hunt");
    const rect=await (await page.$("canvas")).boundingBox();
    await page.mouse.click(rect.x+15,rect.y+40);await state("hunt");
    await page.mouse.click(rect.x+rect.width*.46,rect.y+rect.height*.58);await state("pop");
    for(const [ms,name] of [[400,"peek"],[400,"shock"],[300,"launch"],[200,"jump"],[280,"land"],[440,"catch"]]){
      await advance(ms);await shot(name);
    }
    await state("catch");await advance(900);
    await click("#action");await state("result");await advance(260);await shot("result");
    assert.match(await page.$eval("#message",e=>e.textContent),/抓到/);
    await click("#action");await state("ready");
    await click("#shutter");await advance(2999);await state("hunt");
    await advance(2);await state("pop");await advance(10);await state("pop");
    await click("#action");await state("catch");await advance(270);await click("#action");
    await state("result");assert.match(await page.$eval("#message",e=>e.textContent),/溜了/);
    await click("#old");await click("#shutter");await advance(3200);await state("hunt");await shot("original");
    await click("#action");await advance(480);await state("catch");await shot("original-catch");
    await click("#paper");await state("ready");
    await page.setViewport({width:320,height:568});
    await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"}]);
    await (await page.$("#file")).uploadFile(path.join(root,"public/doodle/niu-ma.jpg"));
    await page.waitForFunction(()=>document.querySelector("#message").textContent.includes("位置"),{polling:50,timeout:3000});
    await advance(40);await click("#shutter");await advance(3020);await state("catch");await shot("small");
    await click("#paper");await click("#reset");
    await page.setViewport({width:1250,height:900});await advance(40);await shot("desktop");
    await page.setViewport({width:844,height:390});
    await click("#shutter");await advance(3040);await state("catch");
    await advance(260);await click("#action");await state("result");
    assert.ok(await page.$eval("#message",el=>el.offsetHeight>0 && el.textContent.includes("溜了")));
    await advance(50);await shot("landscape-result");
    assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[]);
    assert.deepEqual(scans,[]);assert.deepEqual(errors,[]);
    console.log("PASS tap, miss, auto, jump, capture, flee, replay, original, custom, reduced motion, no uploads/storage, zero page errors");
  }finally{await browser.close();}
}finally{server.httpServer.close();}
