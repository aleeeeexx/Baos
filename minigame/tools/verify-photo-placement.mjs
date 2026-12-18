// Run after npm --prefix game run build. All pictures and responses are synthetic.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { sample, enabled } from "../tests/placement-samples.mjs";

const root = fileURLToPath(new URL("../../game/", import.meta.url));
const require = createRequire(new URL("../../game/package.json", import.meta.url));
const output = path.resolve(process.argv[2] || path.join(root,"node_modules/baos-phase8"));
mkdirSync(output, { recursive:true });
const exe = process.env.CHROME_PATH || ["/usr/bin/google-chrome","/usr/bin/chromium","/usr/bin/chromium-browser"].find(existsSync);
const bundle = await require("esbuild").build({
  entryPoints:[path.resolve(root,"../minigame/game.js")], bundle:true, format:"iife", platform:"neutral", write:false
});

// Draw only the test environment. No player photos enter the replay.
function picture(f) {
  const c=document.createElement("canvas");
  const w=c.width=f.width, h=c.height=f.height;
  const ctx=c.getContext("2d");
  const [l,t,r,b]=f.box;
  const x=l*w,y=t*h,a=(r-l)*w,d=(b-t)*h;
  function rect(x,y,w,h,color,radius=0) {
    ctx.fillStyle=color; ctx.beginPath();
    ctx.roundRect(x,y,w,h,radius); ctx.fill();
  }
  rect(0,0,w,h,"#c7ded8");
  rect(0,h*.48,w,h*.52,"#ecc6a1");
  if (f.kind==="keyboard") {
    rect(w*.45,h*.29,w*.1,h*.16,"#657884");
    rect(w*.32,h*.43,w*.36,h*.03,"#384855",6);
    rect(w*.17,-18,w*.66,h*.35,"#32404e",18);
    rect(w*.19,-12,w*.62,h*.31,"#749ba7",12);
    rect(w*.23,h*.04,w*.25,h*.02,"#cee8ca");
    rect(w*.23,h*.09,w*.46,h*.02,"#c2e5f4");
    rect(w*.23,h*.14,w*.36,h*.02,"#e8eee5");
    rect(w*.23,h*.19,w*.13,h*.02,"#ede4b9");
    rect(w*.87,h*.65,w*.08,h*.14,"#ecefee",40);
    rect(w*.905,h*.67,w*.01,h*.03,"#213143",4);
  } else if(f.kind==="strap") {
    rect(0,0,w,h,"#e4e7e3");
    for(let i=0;i<3;i++){
      rect(w*(i*.37-.06),h*.28,w*.34,h*.58,"#92a4a6",18);
      rect(w*(i*.37-.04),h*.3,w*.30,h*.45,"#3c5166",24);
      rect(w*(i*.37-.02),h*.34,w*.26,h*.04,"#7592a2",10);
    }
    rect(0,h*.81,w,h*.19,"#527a9d");
    rect(0,y-10,w,20,"#798687",6);
    rect(w*.17,0,18,h,"#a9b9bc",6);
  } else {
    rect(w*.37,h*.05,w*.28,h*.24,"#fff7e6",3);
    rect(w*.39,h*.08,w*.24,h*.18,"#df977a",1);
    rect(w*.42,h*.15,w*.18,h*.11,"#496f62",8);
    rect(w*.08,h*.83,w*.84,h*.15,"#f9e5bc",50);
  }
  if (!f.positive && f.index<35) return c.toDataURL("image/jpeg",.94);
  if (f.kind==="keyboard") {
    rect(x,y,a,d,"#344757",12);
    for(let j=0;j<5;j++)for(let i=0;i<13;i++){
      const space=j===4 && i===3;
      rect(x+(i+.23)*a/13,y+(j+.2)*d/5,(space?5.63:.63)*a/13,.63*d/5,"#edf1f2",4);
      if(space)i+=5;
    }
  } else if (f.kind==="strap") {
    rect(x+a*.38,y,a*.24,d*.55,"#535b68");
    ctx.beginPath();ctx.moveTo(x+a*.5,y+d*.43);ctx.lineTo(x+a*.92,y+d*.9);
    ctx.lineTo(x+a*.08,y+d*.9);ctx.closePath();
    ctx.strokeStyle="#efac2c";ctx.lineWidth=a*.15;ctx.lineJoin="round";ctx.stroke();
  } else {
    rect(x+a*.1,y+d*.84,a*.08,d*.16,"#554339",5);
    rect(x+a*.82,y+d*.84,a*.08,d*.16,"#554339",5);
    rect(x+a*.05,y,a*.9,d*.88,"#40685d",32);
    for(let i=0;i<2;i++){
      rect(x+a*(.1+.4*i),y+d*.04,a*.39,d*.48,"#82a995",18);
      rect(x+a*(.1+.4*i),y+d*.54,a*.39,d*.24,"#a1c9ae",15);
    }
    for(const q of [0,.86])rect(x+q*a,y+d*.4,a*.14,d*.49,"#679482",20);
  }
  if (!f.positive) rect(x,y,a*.85,d,"#a49782",8);
  return c.toDataURL("image/jpeg",.94);
}

async function replay(mode, url, browser) {
  const page=await browser.newPage();
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  const mini=mode==="mini";
  await page.setViewport({width:390,height:844,deviceScaleFactor:1});
  if (mini) {
    await page.setContent('<body style="margin:0"><canvas id="main" style="width:390px;height:844px"></canvas></body>');
    await page.evaluate(()=>{
      const store=new Map();
      let first=true;
      window.wx={
        createCanvas(){ if(first){first=false;return document.querySelector("#main");}return document.createElement("canvas");},
        createImage:()=>new Image(),
        getSystemInfoSync:()=>({windowWidth:390,windowHeight:844,pixelRatio:1}),
        getStorageSync:k=>store.get(k) || "",setStorageSync:(k,v)=>store.set(k,v),
        onTouchStart(){},onTouchMove(){},onTouchEnd(){},
      };
      window.resetStore=()=>{store.clear();store.set("baos_privacy_ok_v2","1");};
      resetStore();
      window.__BAOS_OPTIONS__={rng:()=>window.fixture.random,recognizer:async()=>{
        window.requests++;
        await window.__BAOS_GAME__.roundPhoto.decode();
        return {ok:true,result:window.fixture.response};
      }};
    });
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.evaluate(()=>Promise.all(Object.values(__BAOS_GAME__.images).map(i=>i.decode())));
  } else {
    await page.goto(url);
    await page.evaluate(()=>{
      window.__BAOS_OPTIONS__={};
      window.fetch=async url=>{
        if(url!=="/api/scan") throw Error("Unexpected request");
        window.requests++;
        return Response.json(window.fixture.response);
      };
      const draw=BaosScene.draw;
      BaosScene.draw=(ctx,s,...args)=>{
        window.current=s;
        return draw(ctx,s,...args);
      };
    });
  }
  const records=[];
  for(let i=0;i<40;i++) {
    const f=sample(i);
    const src=await page.evaluate(picture,f);
    if (!mini) writeFileSync(path.join(output,"sample-"+i+".jpg"),Buffer.from(src.split(",")[1],"base64"));
    for(const on of [false,true]){
      await page.evaluate(async (f,src,mask,mini)=>{
        window.fixture=f; window.requests=0; window.current=null;
        window.__BAOS_OPTIONS__.photoPlacement=mask;
        Math.random=()=>f.random;
        if(mini){
          const g=window.__BAOS_GAME__;
          g.go({id:"home"}); resetStore();
          g.startRecognize({tempFilePath:src},"album");
        }else{
          localStorage.clear();localStorage.setItem("baos_privacy_ok_v2","1");
          window.__baos.go({id:"home"});
          document.querySelector("#btn-scan").click();
          const binary=Uint8Array.from(atob(src.split(",")[1]),c=>c.charCodeAt(0));
          const transfer=new DataTransfer();
          transfer.items.add(new File([binary],"sample.jpg",{type:"image/jpeg"}));
          const input=document.querySelector("#file-album");
          input.files=transfer.files;input.dispatchEvent(new Event("change"));
        }
      },f,src,on?enabled:[],mini);
      await page.waitForFunction(()=>!!(window.__BAOS_GAME__?.scene || window.current)?.place,{timeout:3500});
      const result=await page.evaluate(async mini=>{
        const g=window.__BAOS_GAME__;
        const s=g?.scene || window.current;
        s.elapsed=1600;
        if(g) g.render();
        else await new Promise(r=>requestAnimationFrame(r));
        const b=s.place.box;
        const canvas=document.querySelector(mini?"#main":"#catch");
        const rect=canvas.getBoundingClientRect(), scale=g?.scale || 1;
        return {kind:s.place.kind || null,id:s.id,x:rect.left+scale*(b.x+b.w/2),y:rect.top+scale*(b.y+b.h/2),
          requests:window.requests,left:g?g.services.remainingScans():window.__baos.remainingScans()};
      },mini);
      const label=mode+"-"+i+"-"+(on?"on":"off");
      assert.equal(result.requests,1,label);
      assert.equal(result.left,4,label);
      assert.equal(result.id,f.id,label);
      assert.equal(result.kind,on && f.positive?f.kind:null,label);
      if ([0,10,20,36].includes(i)) await page.screenshot({path:path.join(output,label+".png")});
      if(mini) await page.evaluate(({x,y})=>__BAOS_GAME__.handleTap(x/__BAOS_GAME__.scale,y/__BAOS_GAME__.scale),result);
      else await page.mouse.click(result.x,result.y);
      assert.ok(await page.evaluate(()=>window.__BAOS_GAME__?__BAOS_GAME__.screen.id==="catch":!!document.querySelector(".catch-hint")),label);
      records.push({label,...result});
    }
  }
  await page.close();
  assert.deepEqual(errors,[]);
  writeFileSync(path.join(output,mode+".json"),JSON.stringify(records,null,2));
  console.log(mode,records.length,"synthetic scans passed");
}
const server=await require("vite").preview({root,configFile:false,preview:{host:"127.0.0.1",port:5266}});
try {
  const browser=await require("puppeteer-core").launch({executablePath:exe,headless:true,args:["--no-sandbox","--disable-gpu"]});
  try {
    for(const mode of ["web","mini"]) await replay(mode,server.resolvedUrls.local[0],browser);
  } finally { await browser.close(); }
} finally { server.httpServer.close(); }
