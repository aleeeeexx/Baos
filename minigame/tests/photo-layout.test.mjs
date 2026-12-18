import { test } from "node:test";
import assert from "node:assert/strict";
import layout from "../src/photoLayout.js";

const area = { x: 16, y: 88, w: 288, h: 396 };
test("横竖、方图和小屏，位置和点击区都在可见照片内", () => {
  for (const [w,h] of [[4032,3024],[3024,4032],[500,500],[1600,320],[240,1200]]) {
    const photo = layout.fit(area, w, h);
    assert.ok(Math.abs(photo.w / photo.h - w / h) < 1e-6);
    const seen = new Set();
    for (let i = 0; i < 8; i++) {
      const p = layout.choose(photo, () => i / 8);
      seen.add([p.box.x, p.box.y].join());
      const { x,y,w,h } = p.box;
      assert.ok(w >= 48 && h >= 48);
      assert.ok(x >= photo.x && y >= photo.y);
      assert.ok(x+w <= photo.x+photo.w+1e-6 && y+h <= photo.y+photo.h+1e-6);
      const resized = layout.choose(area, () => assert.fail("不能重抽"), [], p);
      assert.equal(resized.u, p.u);
      assert.equal(resized.v, p.v);
    }
    assert.equal(seen.size, 8);
  }
});

test("排除控件、向内回退和被完全挡住时降级", () => {
  const blocked = [{ ...area, h: 80 }];
  for (let i=0; i<10; i++) assert.ok(layout.choose(area, () => i/10, blocked).box.y >= area.y + 80);
  const border = [blocked[0], { ...area,y:405,h:79 }, { ...area,w:80 }, { ...area,x:224,w:80 }];
  assert.equal(layout.choose(area, Math.random, border).u, 0.5);
  assert.equal(layout.choose(area, Math.random, [area]), null);
  assert.equal(layout.choose(layout.fit(area, 8000, 100)), null);
  assert.equal(layout.fit(area, 0, 50), null);
  assert.equal(layout.sticker({}, {}, null), null);
  assert.equal(layout.sticker({getContext:()=>null},areaAsImage(),areaAsImage()), null);
  function areaAsImage() { return { width: 100, height: 100 }; }
});
