import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const share = require(path.join(__dirname, "../src/platform/share.js"));
const card = require(path.join(__dirname, "../src/platform/shareCard.js"));
const attr = require(path.join(__dirname, "../src/data/attributes.js"));

/** 记录绘制调用的模拟 2D 上下文 */
function recordingCtx() {
  const texts = [];
  const images = [];
  const draws = [];
  const ctx = {
    texts,
    images,
    draws,
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arcTo() {},
    arc() {},
    ellipse() {},
    quadraticCurveTo() {},
    clip() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeRect() {},
    translate() {},
    scale() {},
    setLineDash() {},
    measureText(t) {
      // 按当前字号估算宽度；乘 1.3 留出余量，模拟真机字体偏宽的情况
      const m = /(\d+(?:\.\d+)?)px/.exec(ctx.font || "");
      const size = m ? Number(m[1]) : 14;
      return { width: Array.from(String(t)).length * size * 1.3 };
    },
    fillText(t, x, y) {
      texts.push(String(t));
      draws.push({ text: String(t), x, y, align: ctx.textAlign, width: ctx.measureText(String(t)).width });
    },
    drawImage(img) {
      images.push(img);
    },
  };
  return ctx;
}

test("分享图内容：识别出的环境名、稀有度、名字和文案", () => {
  const label = attr.sceneDisplayLabel("办公室工位");
  const c = card.buildShareCardContent({ sceneLabel: label, rarity: "SR", name: "上司狗" });
  assert.equal(c.sceneLine, "捕捉环境：办公室工位");
  assert.equal(c.caption, "我在办公室工位抓到了 SR 上司狗！");
});

test("分享图内容：旧场景键仍显示为地铁/办公室/家/马路", () => {
  const cases = { subway: "地铁", office: "办公室", home: "家", street: "马路" };
  for (const [key, label] of Object.entries(cases)) {
    const c = card.buildShareCardContent({ sceneLabel: attr.sceneDisplayLabel(key), rarity: "SSR", name: "颠车之狼" });
    assert.equal(c.caption, "我在" + label + "抓到了 SSR 颠车之狼！");
  }
});

test("分享图绘制：形象、环境、文案、稀有度和小游戏码占位都画出来；占位不伪装成二维码", () => {
  const ctx = recordingCtx();
  const img = { width: 300, height: 400, id: "art" };
  const content = card.drawShareCard(ctx, {
    creature: { id: "dianche-zhi-lang", name: "颠车之狼", rarity: "SSR", flavorText: "早高峰の王" },
    sceneLabel: "地铁",
    image: img,
  });
  assert.ok(ctx.images.includes(img), "应绘制宝贝形象");
  assert.equal(content.artSource, "image");
  for (const t of ["宝 的 梦", "颠车之狼", "SSR", "捕捉环境：地铁", "小游戏码占位", "正式小游戏码尚未生成"]) {
    assert.ok(ctx.texts.includes(t), "缺少文字 " + t + "，实际：" + ctx.texts.join("|"));
  }
  assert.ok(ctx.texts.join("").includes("我在地铁抓到了 SSR 颠车之狼！"), ctx.texts.join("|"));
  assert.equal(content.qrDrawn, "placeholder");
  assert.ok(!ctx.texts.some((t) => /宝可梦|精灵球|Pokémon|Pokemon/i.test(t)));
});

test("分享图绘制：无图角色使用占位形象，任意稀有度（N）也可以晒", () => {
  const ctx = recordingCtx();
  const content = card.drawShareCard(ctx, {
    creature: { id: "niu-ma", name: "牛马", rarity: "N", flavorText: "x" },
    sceneLabel: "办公室工位",
  });
  assert.equal(content.artSource, "placeholder");
  assert.ok(ctx.texts.includes("牛马"));
  assert.ok(ctx.texts.join("").includes("我在办公室工位抓到了 N 牛马！"));
});

test("分享图绘制：有正式小游戏码图片时绘制该图片", () => {
  const ctx = recordingCtx();
  const qr = { width: 200, height: 200, id: "qr" };
  const content = card.drawShareCard(ctx, { creature: { id: "a", name: "牛马", rarity: "N" }, sceneLabel: "家", qrImage: qr });
  assert.ok(ctx.images.includes(qr));
  assert.equal(content.qrDrawn, "image");
  assert.ok(!ctx.texts.includes("小游戏码占位"));
});

function fakeCanvas(exportImpl) {
  const ctx = recordingCtx();
  const c = { width: 0, height: 0, ctx, getContext: () => ctx };
  if (exportImpl) c.toTempFilePath = exportImpl;
  return c;
}

test("生成分享图：canvas.toTempFilePath 成功时返回临时文件路径，画布尺寸 750×1200", async () => {
  let seen = null;
  const canvas = fakeCanvas((opts) => {
    seen = opts;
    opts.success({ tempFilePath: "wxfile://tmp/share.png" });
  });
  const r = await new Promise((resolve) =>
    card.generateShareCard({ wx: {}, createCanvas: () => canvas, creature: { id: "a", name: "牛马", rarity: "N" }, sceneLabel: "家" }, resolve)
  );
  assert.equal(r.ok, true);
  assert.equal(r.path, "wxfile://tmp/share.png");
  assert.equal(canvas.width, 750);
  assert.equal(canvas.height, 1200);
  assert.equal(seen.fileType, "png");
  const calls = [];
  const wx = { shareAppMessage: (o) => calls.push(o) };
  share.shareAppMessage(wx, { title: r.content.caption, imageUrl: r.path });
  assert.equal(calls[0].imageUrl, "wxfile://tmp/share.png");
});

test("生成分享图：没有 canvas.toTempFilePath 时用 wx.canvasToTempFilePath", async () => {
  const canvas = fakeCanvas(null);
  const wx = {
    canvasToTempFilePath(opts) {
      assert.equal(opts.canvas, canvas);
      opts.success({ tempFilePath: "wxfile://tmp/b.png" });
    },
  };
  const r = await new Promise((resolve) => card.generateShareCard({ wx, createCanvas: () => canvas, creature: { name: "牛马" } }, resolve));
  assert.equal(r.ok, true);
  assert.equal(r.path, "wxfile://tmp/b.png");
});

test("生成分享图：导出失败时 ok 为 false", async () => {
  const canvas = fakeCanvas((opts) => opts.fail({ errMsg: "toTempFilePath:fail" }));
  const r = await new Promise((resolve) => card.generateShareCard({ wx: {}, createCanvas: () => canvas, creature: { name: "牛马" } }, resolve));
  assert.equal(r.ok, false);
  assert.match(r.reason, /导出失败/);
});

test("生成分享图：无法创建离屏画布时 ok 为 false", async () => {
  const r = await new Promise((resolve) => card.generateShareCard({ wx: {}, createCanvas: () => null, creature: { name: "牛马" } }, resolve));
  assert.equal(r.ok, false);
});

const save = (wx, p) => new Promise((resolve) => share.saveImageToAlbum(wx, p, resolve));

test("保存相册：成功回调后才算已保存", async () => {
  const calls = [];
  const wx = {
    saveImageToPhotosAlbum(o) {
      calls.push(o.filePath);
      o.success({});
    },
  };
  const r = await save(wx, "wxfile://tmp/share.png");
  assert.equal(r.ok, true);
  assert.deepEqual(calls, ["wxfile://tmp/share.png"]);
});

test("保存相册：之前已授权时直接保存", async () => {
  const wx = {
    getSetting(o) {
      o.success({ authSetting: { "scope.writePhotosAlbum": true } });
    },
    saveImageToPhotosAlbum(o) {
      o.success({});
    },
  };
  assert.equal((await save(wx, "p")).ok, true);
});

test("保存相册：保存失败时明确提示未保存", async () => {
  const wx = {
    saveImageToPhotosAlbum(o) {
      o.fail({ errMsg: "saveImageToPhotosAlbum:fail system error" });
    },
  };
  const r = await save(wx, "p");
  assert.equal(r.ok, false);
  assert.match(r.reason, /保存到相册失败/);
  assert.match(r.reason, /未保存/);
});

test("保存相册：用户拒绝相册权限时明确提示未保存", async () => {
  const wx = {
    saveImageToPhotosAlbum(o) {
      o.fail({ errMsg: "saveImageToPhotosAlbum:fail auth deny" });
    },
  };
  const r = await save(wx, "p");
  assert.equal(r.ok, false);
  assert.equal(r.denied, true);
  assert.match(r.reason, /没有相册权限/);
  assert.match(r.reason, /未保存/);
});

test("保存相册：之前拒绝过权限，设置页仍未开启时不保存", async () => {
  let saved = 0;
  const wx = {
    getSetting(o) {
      o.success({ authSetting: { "scope.writePhotosAlbum": false } });
    },
    openSetting(o) {
      o.success({ authSetting: { "scope.writePhotosAlbum": false } });
    },
    saveImageToPhotosAlbum() {
      saved++;
    },
  };
  const r = await save(wx, "p");
  assert.equal(r.ok, false);
  assert.equal(r.denied, true);
  assert.equal(saved, 0);
});

test("保存相册：之前拒绝过权限，在设置页开启后保存成功", async () => {
  const wx = {
    getSetting(o) {
      o.success({ authSetting: { "scope.writePhotosAlbum": false } });
    },
    openSetting(o) {
      o.success({ authSetting: { "scope.writePhotosAlbum": true } });
    },
    saveImageToPhotosAlbum(o) {
      o.success({});
    },
  };
  assert.equal((await save(wx, "p")).ok, true);
});

test("保存相册：接口不存在时明确失败", async () => {
  const r1 = await save({}, "p");
  assert.equal(r1.ok, false);
  assert.equal(r1.unsupported, true);
  assert.match(r1.reason, /不支持保存到相册/);
  const r2 = await save(null, "p");
  assert.equal(r2.ok, false);
});

test("保存相册：没有图片文件或只有 data URL 时不调用保存接口", async () => {
  let saved = 0;
  const wx = {
    saveImageToPhotosAlbum() {
      saved++;
    },
  };
  assert.equal((await save(wx, null)).ok, false);
  assert.equal((await save(wx, "data:image/png;base64,AAAA")).ok, false);
  assert.equal(saved, 0);
});

test("分享图绘制：左下角说明和页脚都限制在小游戏码占位框左侧，并留出间距", () => {
  const qrLeft = 750 - 64 - 170;
  const cases = [
    { creature: { id: "a", name: "吊环猴", rarity: "N", flavorText: "站着也能刷完一条视频。" }, sceneLabel: "地铁" },
    { creature: { id: "b", name: "沙发土豆猫", rarity: "N", flavorText: "周末的终极形态。" }, sceneLabel: "家" },
    { creature: { id: "c", name: "牛马", rarity: "N", flavorText: "周一到周五，牛马不停蹄。" }, sceneLabel: "办公室工位" },
    { creature: { id: "d", name: "牛马", rarity: "N", flavorText: "这是一段很长很长很长很长很长很长很长很长很长很长很长很长很长的描述文字用来测试换行" }, sceneLabel: "办公室工位" },
  ];
  for (const c of cases) {
    const ctx = recordingCtx();
    const content = card.drawShareCard(ctx, c);
    assert.ok(Array.isArray(content.footerLines) && content.footerLines.join("") === content.footer, "页脚文字应完整画出");
    const left = ctx.draws.filter((d) => d.align === "left" && d.y > 966);
    assert.ok(left.some((d) => content.footerLines.includes(d.text)), "应记录到页脚绘制");
    for (const d of left) {
      assert.ok(d.x + d.width <= qrLeft - 24, "「" + d.text + "」右边界 " + (d.x + d.width) + " 越过小游戏码左边界 " + qrLeft + " 前的间距");
    }
  }
});
