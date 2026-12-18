import {test} from "node:test";
import assert from "node:assert/strict";
import {bootGame} from "./mock-game.mjs";
import scene from "../src/photoScene.js";
import {sample} from "./placement-samples.mjs";
const frame={x:8,y:64,w:345,h:480};
const photo={width:720,height:1080};
const art={width:256,height:256};

test("仅普通牛马使用撕纸，三秒只计算前台时间，重试和降级不重复动画",()=>{
  const {g}=bootGame();
  for(const id of ["shengdan-niuma","diaohuan-hou","shafa-tudou-mao"]) {
    assert.equal(scene.enablePaper(scene.create(photo,art,()=>0,id),false).paper,undefined);
  }
  for(const reduced of [false,true]){
    const cues=[];
    const s=scene.enablePaper(scene.create(photo,art,()=>0,"niu-ma",reduced),reduced,n=>cues.push(n));
    scene.draw(g.ctx,s,frame,0);
    scene.pause(s,600);
    scene.draw(g.ctx,s,frame,6600);
    scene.draw(g.ctx,s,frame,8999);
    assert.equal(s.paper.ready,false);
    scene.draw(g.ctx,s,frame,9000);
    assert.equal(s.paper.ready,true);
    scene.select(s,9000);scene.select(s,9010);
    scene.reveal(g.ctx,s,frame,9400);
    scene.pause(s,9400);
    scene.reveal(g.ctx,s,frame,19000);
    assert.equal(s.jumpAt===null,reduced);
    scene.reveal(g.ctx,s,frame,21000);
    assert.equal(s.jumpAt,null);
    scene.reveal(g.ctx,s,frame,25000);
    assert.deepEqual(cues,reduced?[]:["rip","spring","land"]);
  }
});

test("受限画布在任何撕纸变换前降级，保留照片和原点击区",()=>{
  const {g}=bootGame();
  let draws=0;
  const s=scene.enablePaper(scene.create(photo,art,()=>0,"niu-ma",true),true);
  const ctx={...g.ctx,bezierCurveTo:undefined,drawImage(){draws++;},save(){assert.fail("不能进入撕纸绘制");}};
  const [hit]=scene.draw(ctx,s,frame,0);
  assert.equal(s.paper,null);
  assert.ok(hit.w>=48);
  assert.equal(draws,2);
});

test("小游戏真实相遇入口只对牛马开放撕纸，不能提前停指针，跳过不重扣",async t=>{
  const {g,wx,tap}=bootGame({t:Date.now()},{photoPlacement:["keyboard"]});
  t.after(()=>g.go({id:"home"}));
  const f=sample(0);
  wx.createImage=()=>photo;
  g.images[f.id]=g.images["locked/"+f.id]=art;
  g.rng=()=>0;
  let requests=0;
  g.recognizer=()=>{requests++;return {ok:true,result:f.response};};
  g.startRecognize({tempFilePath:"wxfile://office"},"camera");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(g.scene.place.kind,"keyboard");
  assert.ok(g.scene.paper);
  tap("found");
  g.stopCatch();
  assert.equal(g.catch.armed,false);
  assert.equal(g.catch.stopped,false);
  tap("skip-pop");
  assert.equal(g.scene.jumpAt,null);
  assert.equal(g.services.remainingScans(),4);
  assert.equal(requests,1);
  assert.equal(g.services.album.ownedCount(),0);
  g.go({id:"home"});
  assert.equal(g.scene,null);
});

test("长按跨过自动出场，松手不会判定捕捉",async t=>{
  const {g,wx}=bootGame();
  t.after(()=>g.go({id:"home"}));
  const f=sample(0);
  wx.createImage=()=>photo;
  g.images[f.id]=g.images["locked/"+f.id]=art;
  g.rng=()=>0;
  g.recognizer=()=>({ok:true,result:f.response});
  g.startRecognize({tempFilePath:"wxfile://test"},"album");
  await new Promise(resolve=>setImmediate(resolve));
  g.onTouchStart({touches:[{clientX:160,clientY:250}]});
  assert.ok(g.touch);
  g.scene.elapsed=3001;
  g.render();
  assert.ok(g.scene.paper.ready);
  for(let i=0; i<40 && g.screen.id==="encounter"; i++) await new Promise(resolve=>setTimeout(resolve,15));
  assert.equal(g.screen.id,"catch");
  assert.equal(g.touch,null);
  g.onAction("skip-pop");
  g.catch.armed=true;
  g.onTouchEnd({changedTouches:[{clientX:160,clientY:250}]});
  assert.equal(g.screen.id,"catch");
  assert.equal(g.catch.stopped,false);
  assert.equal(g.services.remainingScans(),4);
});
