import assert from "node:assert/strict";
import { test } from "node:test";
import layout from "../src/photoLayout.js";
import scene from "../src/photoScene.js";
import recognize from "../src/platform/recognize.js";
import { bootGame } from "./mock-game.mjs";
import { sample, enabled } from "./placement-samples.mjs";

const area = { x:16, y:88, w:343, h:360 };
const sticker = {width:268,height:236};
const keyboard = sample(0).response.anchors[0];
const close = (a,b,epsilon=1e-6) => assert.ok(Math.abs(a-b)<epsilon, a+" vs "+b);
function checkContact(f, rect, [x,y,w,h], tolerance) {
  const [l,t,r,b] = f.box;
  close(x+w*f.contactX,rect.x+(l+r)*.5*rect.w,tolerance);
  close(y+h*f.contactY,rect.y+(t+(b-t)*f.surface)*rect.h,tolerance);
}

test("30 个已标注目标和 10 个负例，按原图比例对齐，重绘及带文案合影不漂移", () => {
  const {g}=bootGame();
  for (let i=0;i<40;i++) {
    const f=sample(i);
    const photo={width:f.width*3,height:f.height*3};
    const calls=[];
    let rolls=0;
    const s=scene.create(photo,sticker,()=>{ rolls++; return .2; },f.id,false,f.response.anchors,enabled);
    g.ctx.drawImage=(img,...rect)=>{ if (img===sticker) calls.push(rect); };
    for (const view of [area,{x:57,y:20,w:560,h:420},area]) {
      const [hit]=scene.draw(g.ctx,s,view,0);
      scene.draw(g.ctx,s,view,2000);
      const r=layout.fit(view,photo.width,photo.height);
      assert.ok(hit.w>=48 && hit.h>=48);
      assert.ok(hit.x>=r.x && hit.y>=r.y && hit.x+hit.w<=r.x+r.w+1e-6 && hit.y+hit.h<=r.y+r.h+1e-6);
      assert.equal(s.place.kind, f.positive ? f.kind : undefined, "sample "+i);
      if (f.positive) checkContact(f,r,calls.at(-1));
    }
    assert.equal(rolls,f.positive ? 0 : 1);
    const out=scene.compose({getContext:()=>g.ctx},s,"合影");
    if (f.positive) checkContact(f,{x:0,y:0,w:out.width,h:Math.round(photo.height*1440/Math.max(photo.width,photo.height))},calls.at(-1),.6);
  }
});

test("开关按种类放行，关闭或不匹配恢复原随机落点，不受坏框影响",()=>{
  const {g}=bootGame();
  const photo={width:960,height:720};
  const draw=(id,anchors,kinds,blocked=[])=>{
    const s=scene.create(photo,sticker,()=>.28,id,false,anchors,kinds);
    scene.draw(g.ctx,s,area,0,true,blocked);
    return s.place;
  };
  const baseline=draw("niu-ma");
  for (const mask of [undefined,[],["strap"],true]) assert.deepEqual(draw("niu-ma",[keyboard],mask),baseline);
  assert.equal(draw("not-mapped",[keyboard],enabled).kind,undefined);
  for (const bad of [null,{kind:"sofa"},{confidence:.699},{confidence:NaN},{confidence:1.1},
    {box:[0,0,1,.1]}, {box:[.1,.4,.12,.41]}, {box:[0,.5,1,.501]}, {box:[0,.4,Infinity,.5]}]) {
    assert.deepEqual(draw("niu-ma",[bad && {...keyboard,...bad}],enabled),baseline);
  }
  const ok=draw("niu-ma",[{...keyboard,confidence:.7}],enabled);
  assert.equal(ok.kind,"keyboard");
  const blocked=[ok.box];
  const fallback=draw("niu-ma",[keyboard],enabled,blocked);
  assert.equal(fallback.kind,undefined);
  assert.ok(!layout.overlaps(ok.box,fallback.box));
  const alternate={...keyboard,box:[.55,.63,.95,.91],confidence:.8};
  const two=[alternate,keyboard];
  assert.deepEqual(draw("niu-ma",two,enabled),ok);
  assert.deepEqual(draw("niu-ma",two,enabled,blocked),draw("niu-ma",[alternate],enabled));
});

test("牛马从键盘附近探出，早期可点，跳跃从对应落点开始，过小则静态显示",()=>{
  const {g}=bootGame();
  const photo={width:800,height:800};
  const s=scene.create(photo,sticker,()=>assert.fail(),"niu-ma",false,[keyboard],enabled);
  const [b]=scene.draw(g.ctx,s,area,0);
  assert.equal(s.motion,true);
  assert.deepEqual(scene.draw(g.ctx,s,area,950)[0],b);
  const calls=[];
  g.ctx.drawImage=(img,...args)=>{ if(img===sticker) calls.push(args); };
  scene.select(s,960);
  scene.reveal(g.ctx,s,area,960);
  checkContact(sample(0),layout.fit(area,800,800),calls[0]);
  const small=scene.create(photo,sticker,()=>assert.fail(),"niu-ma",false,[keyboard],enabled);
  scene.draw(g.ctx,small,{x:0,y:0,w:195,h:195},0);
  assert.equal(small.place.kind,"keyboard");
  assert.equal(small.motion,false);
});

test("小游戏旋转图使用解码尺寸，模型失败不重发，无法对齐时只走一次普通识别",async()=>{
  for (const mode of ["cloud","local","error","fallback"]) {
    let requests=0, draws=0;
    const answer={...sample(0).response,deleted:true};
    const wx={
      createImage(){return {width:900,height:1800,set src(v){this.onload();}};},
      createCanvas(){return {
        createImage(){throw new Error("不能优先使用离屏画布的另一种解码器");},
        getContext:()=>({drawImage(img,x,y,w,h){draws++;assert.deepEqual([w,h],[512,1024]);}}),
        toTempFilePath(o){o.success({tempFilePath:"aligned.jpg"});},
      };},
      getImageInfo(o){o.success({width:600,height:300,orientation:"right"});},
      getFileSystemManager:()=>({readFile(o){o.success({data:new Uint8Array([255,216,255,224,0,1]).buffer});}}),
      request(o){requests++;o.success({statusCode:mode==="error"?502:200,data:answer});},
      cloud:{
        uploadFile(o){assert.equal(o.filePath,"aligned.jpg");o.success({fileID:"cloud://test/scan/a.jpg"});},
        callFunction(o){requests++;o.success({result:answer});},
      },
    };
    if (mode==="fallback") delete wx.createImage;
    const out=await recognize.createRecognizer(wx,{backend:mode==="cloud"?"cloud":"local",alignPhoto:true})("original.jpg");
    assert.equal(requests,1,mode);
    assert.equal(draws,mode==="fallback"?0:1,mode);
    assert.equal(out.ok,mode!=="error",mode);
    if(out.ok) assert.equal(Boolean(out.result.anchors),mode!=="fallback",mode);
  }
});

test("小游戏点选、失败重试、成功与合影沿用同一位置，只请求和扣次一次",async()=>{
  const {g,tap,wx,store}=bootGame({t:Date.now()},{photoPlacement:enabled});
  const f=sample(0);
  let requests=0;
  wx.createImage=()=>({width:f.width,height:f.height});
  g.images[f.id]=g.images["locked/"+f.id]=sticker;
  g.rng=()=>f.random;
  g.recognizer=()=>{requests++;return recognize.outcomeFromResponse(200,f.response);};
  g.startRecognize({tempFilePath:"wxfile://test"},"album");
  await new Promise(resolve=>setImmediate(resolve));
  const locked=g.scene;
  const original={...locked.place.box};
  assert.equal(locked.place.kind,f.kind);
  tap("found");
  tap("skip-pop");
  g.catch.armed=true;g.catch.pos=0;g.stopCatch();
  assert.equal(g.screen.id,"lasso");
  tap("skip-lasso");
  tap("retry");
  assert.equal(g.scene.jumpAt,null);
  assert.equal(g.scene,locked);
  g.catch.armed=true;g.catch.pos=.5;g.stopCatch();
  assert.equal(g.screen.id,"lasso");
  tap("skip-lasso");
  assert.equal(g.screen.id,"success");
  assert.equal(g.scene,locked);
  assert.deepEqual({...locked.place.box},original);
  assert.equal(g.services.remainingScans(),4);
  assert.equal(requests,1);
  assert.doesNotMatch(JSON.stringify([...store]),/keyboard|anchors|wxfile/);
  const draws=[];
  g.ctx.drawImage=(img,...args)=>{if(img===locked.sticker)draws.push(args);};
  const out=scene.compose({getContext:()=>g.ctx},locked,"");
  checkContact(f,{x:0,y:0,w:out.width,h:out.height},draws[0]);
  g.onAction("album");
  assert.equal(g.scene,null);
});
