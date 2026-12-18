import { test } from "node:test";
import assert from "node:assert/strict";
import scene from "../src/photoScene.js";
import { CREATURES } from "../src/data/creatures.js";
import { bootGame } from "./mock-game.mjs";

const photo = {width:600,height:500}, sticker = {width:260,height:240};
const area = {x:0,y:0,w:360,h:300};
test("全角色出场分派，仅普通牛马使用专属动作", () => {
  for (const c of CREATURES) {
    const s = scene.create(photo,sticker,()=>0,c.id);
    assert.equal(s.motion,c.id==="niu-ma",c.name);
    assert.equal(scene.create(photo,sticker,()=>0,c.id,true).motion,false);
  }
});
test("牛马下方初露、爬出、低头、复位；点中直接跳向中央且不重播", () => {
  const {g} = bootGame();
  const draws = [];
  g.ctx.drawImage = (source,...args)=>{ if(source===sticker) draws.push(args.slice(-4)); };
  const s = scene.create(photo,sticker,()=>0,"niu-ma");
  function frame(t) {
    draws.length = 0;
    const [target] = scene.draw(g.ctx,s,area,t);
    assert.ok(target.w>=48 && target.y+target.h<=area.h);
    return draws[0][1];
  }
  const first=frame(0), standing=frame(940), down=frame(1210);
  assert.ok(first>standing && down>standing);
  assert.equal(frame(1600),standing);
  assert.equal(s.place.v,1);
  scene.select(s,1600);
  scene.reveal(g.ctx,s,area,1810);
  const middle=draws.at(-1);
  scene.reveal(g.ctx,s,area,2020);
  const final=draws.at(-1);
  assert.ok(middle[2]<final[2]);
  assert.equal(final[0]+final[2]/2,180);
  assert.equal(s.jumpAt,null);
  scene.select(s,2300);
  assert.equal(s.jumpAt,null);
});
test("牛马初露即可点，暂停恢复不会重播，静态回退不跳动", () => {
  const {g}=bootGame();
  for (const reduced of [false,true]) {
    const s=scene.create(photo,sticker,()=>0.6,"niu-ma",reduced);
    const [hit]=scene.draw(g.ctx,s,area,0);
    assert.equal(hit.h,78);
    scene.pause(s,60);
    scene.draw(g.ctx,s,area,2000);
    scene.select(s,2020);
    assert.equal(s.elapsed,80);
    assert.equal(s.jumpAt,reduced?null:2020);
  }
});
