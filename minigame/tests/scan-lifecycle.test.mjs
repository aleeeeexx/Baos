import { test } from "node:test";
import assert from "node:assert/strict";
import { bootGame } from "./mock-game.mjs";
import { sample } from "./placement-samples.mjs";
import recognition from "../src/platform/recognize.js";
import lasso from "../src/niuMaLasso.js";

const tick = () => new Promise(resolve => setImmediate(resolve));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const file = { tempFilePath: "wxfile://round.jpg" };
const result = sample(0).response;
const fileID = "cloud://test.bucket/scan/1733900000000-123.jpg";

function game(t, options = {}) {
  const env = bootGame({ t: Date.now() }, options);
  const { g, wx } = env;
  t.after(() => g.go({ id: "home" }));
  wx.getImageInfo = o => o.success({ width: 800, height: 600 });
  wx.getFileSystemManager = () => ({ readFile(o) { o.success({ data: new ArrayBuffer(16) }); } });
  return env;
}

test("微信返回时取消压缩中的扫描，拦截本地上传和云上传", async t => {
  for (const backend of ["local", "cloud"]) {
    const { g, wx } = game(t, { scan: { backend } });
    let release, requests = 0;
    wx.getImageInfo = o => { release = () => o.success({ width: 800, height: 600 }); };
    wx.request = () => requests++;
    wx.cloud = { uploadFile() { requests++; }, callFunction() { requests++; } };
    g.startRecognize(file, "camera");
    g.onAction("back");
    release();
    await tick();
    assert.equal(requests, 0);
    assert.equal(g.services.remainingScans(), 5);
    assert.equal(g.screen.id, "scan");
  }
});

test("微信取消在途请求，迟到成功不会影响本轮或扣次", async t => {
  const { g, wx } = game(t);
  let late, aborts = 0;
  wx.request = o => {
    late = () => o.success({ statusCode: 200, data: result });
    return { abort() { aborts++; o.fail({}); } };
  };
  g.startRecognize(file, "camera");
  await tick();
  g.onAction("back");
  assert.equal(aborts, 1);
  late();
  await tick();
  assert.equal(g.screen.id, "scan");
  assert.equal(g.services.remainingScans(), 5);
});

test("云上传后取消，晚到文件清理且不再调用识别；删除失败时由客户端补删", async t => {
  const { wx } = game(t);
  let upload, calls = 0, aborted = 0;
  const removed = [];
  wx.cloud = {
    uploadFile(o) { upload = () => o.success({ fileID }); return { abort() { aborted++; } }; },
    callFunction(o) { calls++; o.success({ result: { ...result, deleted: false, statusCode: 200 } }); },
    deleteFile(o) { removed.push(...o.fileList); },
  };
  const run = recognition.createRecognizer(wx, { backend: "cloud" });
  const control = recognition.createScanControl();
  const pending = run(file, "album", control);
  await tick();
  control.cancel();
  upload();
  assert.equal((await pending).reason, "cancelled");
  await tick();
  assert.equal(calls, 0);
  assert.equal(aborted, 1);
  assert.deepEqual(removed, [fileID]);
  const next = run(file);
  await tick();
  upload();
  assert.equal((await next).ok, true);
  assert.equal(calls, 1);
  assert.deepEqual(removed, [fileID, fileID]);
});

function bull(t, photo = { width: 1200, height: 800 }) {
  const env = game(t, { ads: { adUnitId: "test" } });
  const { g, wx } = env;
  wx.createImage = () => photo;
  g.images["niu-ma"] = { width: 256, height: 256 };
  g.images["locked/niu-ma"] = { width: 256, height: 256 };
  g.rng = () => 0;
  g.recognizer = () => ({ ok: true, result });
  return env;
}

test("识别先于照片、贴纸就绪，仍在同一次相遇中撕纸并可合影", async t => {
  const photo = { width: 0, height: 0 };
  const { g, tap } = bull(t, photo);
  const mask = g.images["locked/niu-ma"] = { width: 0, height: 0 };
  g.startRecognize(file, "camera");
  await tick();
  const enc = g.screen.encounter;
  assert.ok(g.sceneWait);
  assert.ok(!g.buttons.some(b => b.id === "catch"));
  Object.assign(photo, { width: 1200, height: 800 });
  photo.onload();
  assert.ok(g.sceneWait);
  Object.assign(mask, { width: 256, height: 256 });
  g.render();
  assert.equal(g.sceneWait, null);
  assert.equal(g.screen.encounter, enc);
  assert.ok(g.scene.paper);
  tap("found");
  tap("skip-pop");
  g.catch.armed = true;
  g.catch.pos = 0.5;
  g.stopCatch();
  tap("skip-lasso");
  assert.ok(g.buttons.some(b => b.id === "souvenir"));
  assert.equal(g.services.remainingScans(), 4);
});

test("资源等待超时或读图失败时仍可捕捉，放弃后不被旧回调覆盖", async t => {
  for (const mode of ["back", "fail", "timeout"]) {
    const photo = { width: 0, height: 0 };
    const { g } = bull(t, photo);
    g.startRecognize(file, "album");
    await tick();
    assert.ok(g.sceneWait);
    const late = photo.onload;
    if (mode === "back") g.onAction("back");
    if (mode === "fail") photo.onerror();
    if (mode === "timeout") await sleep(2050);
    assert.equal(g.sceneWait, null);
    Object.assign(photo, { width: 800, height: 600 });
    late();
    if (mode === "back") assert.equal(g.screen.id, "scan");
    else assert.ok(g.buttons.some(b => b.id === "catch"));
    assert.equal(g.scene, null);
    assert.equal(g.services.remainingScans(), 4);
  }
});

test("套索动画切后台后自动恢复，不需要跳过，不重复入册", async t => {
  const { g, wx, tap } = bull(t);
  g.startRecognize(file, "album");
  await tick();
  tap("found");
  tap("skip-pop");
  g.catch.armed = true;
  g.catch.pos = 0.5;
  g.stopCatch();
  assert.equal(g.screen.id, "lasso");
  const start = g.screen.start;
  wx.hide();
  await sleep(85);
  assert.equal(g.animRunning, false);
  wx.show();
  assert.ok(g.screen.start > start);
  assert.ok(g.animRunning);
  g.screen.start -= lasso.duration;
  await sleep(85);
  assert.equal(g.screen.id, "success");
  assert.equal(g.services.album.loadAlbum()["niu-ma"].count, 1);
});

test("旧轮广告结束不会消耗重试或把前一只带进下一张照片", async t => {
  const { g, wx } = bull(t);
  let close;
  wx.createRewardedVideoAd = () => ({ onClose(cb) { close = cb; }, show() {} });
  g.services.daily.consumeRetry("free");
  g.recognizer = () => ({ ok: true, result: {creatureId:"diaohuan-hou",reason:"吊环",environment:"地铁", tags: ["吊环"] } });
  g.startRecognize(file, "camera");
  await tick();
  const old = g.screen.encounter;
  assert.notEqual(old.creature.id, "niu-ma");
  g.go({ id: "flee", encounter: old });
  g.onAction("retry");
  g.onAction("home");
  g.recognizer = () => ({ ok: true, result });
  g.startRecognize(file, "album");
  await tick();
  const current = g.screen;
  close({ isEnded: true });
  assert.equal(g.screen, current);
  assert.equal(g.scene.id, "niu-ma");
  assert.equal(g.screen.encounter.creature.id, g.scene.id);
  assert.equal(g.services.daily.loadDaily().adRetryUsed, 0);
  assert.equal(g.adWatching, false);
});

test("扫描线从照片上沿移动到下沿再返回，不扫过留白", t => {
  const { g } = game(t);
  const lines = [];
  g.roundPhoto = { width: 1200, height: 600 };
  g.ctx.fillRect = (x,y,w,h) => { if (h === 3 && w === 343) lines.push(y); };
  for (const phase of [0, Math.PI, Math.PI * 2]) {
    g.spin = phase;
    g.renderRecognizing();
  }
  assert.equal(lines.length, 3);
  assert.ok(Math.abs(lines[1] - lines[0] - (343/2 - 3)) < 0.01);
  assert.equal(lines[0], lines[2]);
});
