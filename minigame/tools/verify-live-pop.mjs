// Replay the response observed with the synthetic office photo, without another model call.
import {createRequire} from "node:module";
import {existsSync,mkdirSync} from "node:fs";
import {fileURLToPath} from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
const root=fileURLToPath(new URL("../../game/",import.meta.url));
const require=createRequire(new URL("../../game/package.json",import.meta.url));
const out=path.resolve(process.argv[2]||path.join(root,"node_modules/live-pop"));
mkdirSync(out,{recursive:true});
const exe=process.env.CHROME_PATH||["/usr/bin/google-chrome","/usr/bin/chromium","/usr/bin/chromium-browser"].find(existsSync);
const server=await require("vite").preview({root,configFile:false,preview:{host:"127.0.0.1",port:5393}});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try {
  const browser=await require("puppeteer-core").launch({executablePath:exe,headless:true,args:["--no-sandbox"]});
  try {
    for(const auto of [false,true]) {
      const page=await browser.newPage(),errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.setViewport({width:390,height:800,deviceScaleFactor:1});
      await page.evaluateOnNewDocument(()=>{
        localStorage.setItem("baos_privacy_ok_v2","1");
        window.__BAOS_OPTIONS__={photoPlacement:["keyboard"]};
        Math.random=()=>0;
        window.calls=0;
        window.fetch=async (url,options)=>{
          if(url!=="/api/scan"||options.method!=="POST"||options.body.type!=="image/jpeg")throw Error("Unexpected upload");
          window.calls++;
          return Response.json({
            creatureId:"niu-ma",reason:"加班工位",environment:"办公室工位",tags:["木质桌面","显示器","键盘鼠标","咖啡杯","绿植","笔记本","铅笔"],
            objects:[],confidence:.95,anchors:[{kind:"keyboard",box:[.18,.51,.82,.67],confidence:.91}]
          });
        };
      });
      await page.goto(server.resolvedUrls.local[0]);
      const shot=name=>page.screenshot({path:path.join(out,name+".png")});
      // Both tabs share a fresh test profile. Check the delta as well as the cumulative totals.
      const totals=()=>page.evaluate(()=>[calls,__baos.remainingScans(),JSON.parse(localStorage.baos_album_v1||"{}")["niu-ma"]?.count||0]);
      assert.deepEqual(await totals(),auto?[0,4,1]:[0,5,0]);
      await page.click("#btn-scan");
      await (await page.$(auto?"#file-camera":"#file-album")).uploadFile(path.join(root,"public/niuma-desk.png"));
      await page.waitForSelector(".paper-search canvas#catch");
      await sleep(200);
      await shot("hunt");
      const huntBox=await (await page.$("#catch")).boundingBox();
      if(!auto) {
        const box=await (await page.$("#catch")).boundingBox();
        await page.mouse.click(box.x+3,box.y+10);
        await page.waitForSelector(".paper-search");
        await page.mouse.click(box.x+box.width*.5,box.y+box.height*.59);
      }
      await page.waitForSelector(".paper-catch.entering",{timeout:auto?4500:800});
      const entryBox=await (await page.$(".paper-catch canvas")).boundingBox();
      assert.ok(Math.abs(huntBox.y-entryBox.y)<2 && Math.abs(huntBox.height-entryBox.height)<2,"photo moved on tap");
      await page.mouse.click(115,260);
      if(auto)await page.click(".skip-pop");
      else {
        await sleep(380);await shot("peek");
        await sleep(755);await shot("jump");
        assert.equal(await page.$eval("#ptr",p=>parseFloat(p.style.left)||0),0);
      }
      await page.waitForSelector(".paper-catch:not(.entering)");
      await shot("catch");
      const stop=async hit=>{
        await page.waitForFunction(hit=>{
          const x=parseFloat(document.querySelector("#ptr").style.left);
          return hit ? x>42 && x<56 : x>3 && x<12;
        },{timeout:4500},hit);
        await page.$eval("#stop",b=>b.click());
        await page.waitForSelector("canvas[aria-label*=套索]",{timeout:1500});
        await page.click(".hero button.ghost");
      };
      if(!auto) {
        await stop(false);await page.click("#retry");
        await page.waitForSelector(".paper-catch:not(.entering)",{timeout:500});
      }
      await stop(true);
      await page.waitForSelector("#memo");
      assert.deepEqual(await totals(),auto?[1,3,2]:[1,4,1]);
      await page.click("#memo");
      await page.waitForFunction(()=>document.querySelector("dialog img")?.naturalWidth>0);
      await shot("souvenir");
      assert.deepEqual(errors,[]);
      console.log(auto?"camera/auto/skip":"album/tap/retry","PASS: 1 request, 1 scan, 1 catch, souvenir");
      await page.close();
    }
  }finally{await browser.close();}
}finally{server.httpServer.close();}
