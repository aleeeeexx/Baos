#!/usr/bin/env node
/**
 * Phase 5 自动化测试：存储、次数与 Phase 4 遗留问题。
 *
 * 用法（仓库任意目录）：
 *   node --test minigame/tests/phase5.test.mjs
 *   TZ=UTC node --test minigame/tests/phase5.test.mjs   # 换设备时区，确认按北京时间
 *
 * 覆盖：
 * - storage.js 写入失败：本次运行读到刚写入的值；失败状态可见（getStatus）；恢复后补写回 wx。
 * - 重新进入游戏后百宝册和当日次数仍在（用同一份模拟 wx 存储新建 services）。
 * - 跨北京时间日期后每日次数重置；百宝册不重置。
 * - 免费扫描次数、广告加次上限、失败重试次数与浏览器版 game/src/logic/daily.ts 一致（从浏览器版源码读取常量并对比行为）。
 * - 压缩超时；云模式客户端超时后不再调用云函数、上传完成后删除照片。
 * - 云函数：deleteFile 没有 fileList 不算成功；只处理 scan/ 目录的 fileID；imageBase64 默认关闭。
 *
 * 不调用真实识别服务，不需要 API Key。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
const REPO = path.resolve(MINIGAME, "..");
const require = createRequire(path.join(REPO, "game", "package.json"));
const esbuild = require("esbuild");

const storageMod = require(path.join(MINIGAME, "src/logic/storage.js"));
const dailyMod = require(path.join(MINIGAME, "src/logic/daily.js"));
const albumMod = require(path.join(MINIGAME, "src/logic/album.js"));
const servicesMod = require(path.join(MINIGAME, "src/platform/services.js"));
const photoMod = require(path.join(MINIGAME, "src/platform/photo.js"));
const recognizeMod = require(path.join(MINIGAME, "src/platform/recognize.js"));
const scanFn = require(path.join(REPO, "cloudfunctions/scan/index.js"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 模拟 wx 存储。data 可以在多次「进入游戏」之间共享，模拟持久化。 */
function fakeWxStorage(data = {}, opts = {}) {
  const log = { sets: 0, gets: 0 };
  return {
    data,
    log,
    opts,
    getStorageSync(k) {
      log.gets++;
      if (opts.getThrows) throw new Error("getStorageSync:fail");
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : "";
    },
    setStorageSync(k, v) {
      log.sets++;
      if (opts.setThrows) throw new Error("setStorageSync:fail exceed storage max size");
      if (opts.silentDrop) return; // 不抛错但也没写进去
      data[k] = String(v);
    },
    removeStorageSync(k) {
      delete data[k];
    },
  };
}

// ======================= 1. storage.js 写入失败 =======================

test("storage：wx 写入失败后，本次运行读到的是刚写入的值（不会读到 wx 里的旧值）", () => {
  const wx = fakeWxStorage({ baos_daily_v1: "old-daily", baos_album_v1: "old-album" });
  const s = storageMod.createWxStorage(wx);
  assert.equal(s.getItem("baos_daily_v1"), "old-daily");
  wx.opts.setThrows = true;
  assert.equal(s.setItem("baos_daily_v1", "new-daily"), false);
  assert.equal(wx.data.baos_daily_v1, "old-daily", "wx 里仍是旧值（写入失败）");
  assert.equal(s.getItem("baos_daily_v1"), "new-daily");
  s.setItem("baos_album_v1", "new-album");
  assert.equal(s.getItem("baos_album_v1"), "new-album");
  // 连续多次写入失败，始终以最后一次为准
  s.setItem("baos_daily_v1", "newer-daily");
  assert.equal(s.getItem("baos_daily_v1"), "newer-daily");
  // 之前没有值的 key
  s.setItem("fresh", "v1");
  assert.equal(s.getItem("fresh"), "v1");
});

test("storage：wx 写入不抛错但回读不一致，也按写入失败处理，读到刚写入的值", () => {
  const wx = fakeWxStorage({ k: "old" }, { silentDrop: true });
  const s = storageMod.createWxStorage(wx);
  assert.equal(s.setItem("k", "new"), false);
  assert.equal(s.getItem("k"), "new");
  assert.equal(s.getStatus().degraded, true);
});

test("storage：写入失败时有明确状态，不静默；恢复写入后补写回 wx 并恢复状态", () => {
  const wx = fakeWxStorage({ baos_daily_v1: "old" });
  const s = storageMod.createWxStorage(wx);
  const ok0 = s.getStatus();
  assert.equal(ok0.degraded, false);
  assert.equal(ok0.message, "");
  wx.opts.setThrows = true;
  s.setItem("baos_daily_v1", "d1");
  s.setItem("baos_album_v1", "a1");
  const st = s.getStatus();
  assert.equal(st.degraded, true);
  assert.equal(st.writeFailed, true);
  assert.equal(st.persistent, false);
  assert.match(st.message, /存储写入失败/);
  assert.match(st.message, /关闭后可能丢失/);
  assert.deepEqual(st.pendingKeys.sort(), ["baos_album_v1", "baos_daily_v1"]);

  // 存储恢复：下一次写入成功时，把之前失败的 key 一并补写回 wx
  wx.opts.setThrows = false;
  assert.equal(s.setItem("baos_daily_v1", "d2"), true);
  assert.equal(wx.data.baos_daily_v1, "d2");
  assert.equal(wx.data.baos_album_v1, "a1");
  const st2 = s.getStatus();
  assert.equal(st2.degraded, false);
  assert.deepEqual(st2.pendingKeys, []);
  assert.equal(s.getItem("baos_album_v1"), "a1");
});

test("storage：wx 读取失败时退回本次运行已知的最近值，并标记读取失败状态", () => {
  const wx = fakeWxStorage({});
  const s = storageMod.createWxStorage(wx);
  s.setItem("k", "v1");
  wx.opts.getThrows = true;
  assert.equal(s.getItem("k"), "v1");
  assert.equal(s.getStatus().degraded, true);
  assert.match(s.getStatus().message, /读取失败/);
  wx.opts.getThrows = false;
  assert.equal(s.getItem("k"), "v1");
});

test("storage：没有 wx 存储接口时退回内存，并标记为非持久（有提示文案）", () => {
  const s = storageMod.createDefaultStorage(null);
  assert.equal(s.kind, "memory");
  const st = s.getStatus();
  assert.equal(st.degraded, true);
  assert.equal(st.persistent, false);
  assert.match(st.message, /无本地存储/);
  // 测试用内存存储不提示
  assert.equal(storageMod.createMemoryStorage().getStatus().degraded, false);
});

test("storage：写入失败时，扫描扣次和百宝册收录在同一次运行里不丢失", () => {
  const today = dailyMod.shanghaiDate(Date.now());
  const wx = fakeWxStorage({
    baos_daily_v1: JSON.stringify({ date: today, scansUsed: 0, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 }),
    baos_album_v1: JSON.stringify({}),
  });
  const svc = servicesMod.createServices(wx);
  assert.equal(svc.remainingScans(), 5);
  wx.opts.setThrows = true;
  const out = svc.handleRecognizeOutcome({ ok: true, result: { creatureId:"diaohuan-hou", reason:"吊环", scene: "subway", confidence: 0.9, objects: [] } }, { rng: () => 0.1 });
  assert.equal(out.consumed, true, "扣次应当生效");
  assert.equal(svc.remainingScans(), 4, "扣次后剩余 4，而不是读到旧值 5");
  svc.album.addCatch("niu-ma", "office");
  assert.equal(svc.album.ownedCount(), 1, "收录在本次运行中保留");
  svc.album.addCatch("niu-ma", "office");
  assert.equal(svc.album.loadAlbum()["niu-ma"].count, 2);
  assert.equal(svc.storage.getStatus().degraded, true);
});

// ======================= 2. 重新进入游戏 =======================

test("重新进入游戏：百宝册和当日次数仍在（同一份 wx 存储，新建 services 模拟重新启动）", () => {
  const data = {};
  const wx1 = fakeWxStorage(data);
  const a = servicesMod.createServices(wx1);
  a.daily.consumeScan();
  a.daily.consumeScan();
  a.daily.grantAdScan();
  a.daily.consumeRetry("free");
  a.album.addCatch("dianche-zhi-lang", "subway");
  a.album.addCatch("niu-ma", "office");
  a.album.addCatch("niu-ma", "office");

  const b = servicesMod.createServices(fakeWxStorage(data));
  assert.equal(b.remainingScans(), 5 + 1 - 2);
  assert.equal(b.daily.loadDaily().scansUsed, 2);
  assert.equal(b.daily.loadDaily().adGranted, 1);
  assert.equal(b.daily.canRetry().kind, "ad", "免费再试已用，重新进入后仍记得");
  assert.equal(b.album.ownedCount(), 2);
  assert.equal(b.album.loadAlbum()["niu-ma"].count, 2);
  assert.equal(b.album.loadAlbum()["dianche-zhi-lang"].firstCaughtScene, "subway");
});

// ======================= 3. 跨北京时间日期 =======================

test("跨北京时间日期：每日次数（扫描、广告加次、再试）重置，百宝册保留；北京时间当天内不重置", () => {
  const data = {};
  // 北京时间 2026-12-11 23:59:00 = UTC 15:59:00
  let nowMs = Date.UTC(2026, 11, 11, 15, 59, 0);
  const mk = () => servicesMod.createServices(fakeWxStorage(data), { now: () => nowMs });
  const a = mk();
  for (let i = 0; i < 5; i++) assert.equal(a.daily.consumeScan(), true);
  assert.equal(a.daily.grantAdScan().ok, true);
  assert.equal(a.daily.consumeScan(), true);
  a.daily.consumeRetry("free");
  a.daily.consumeRetry("ad");
  a.album.addCatch("niu-ma", "office");
  assert.equal(a.remainingScans(), 0);

  // 北京时间 23:59:59，仍是同一天
  nowMs = Date.UTC(2026, 11, 11, 15, 59, 59);
  const same = mk();
  assert.equal(same.remainingScans(), 0);
  assert.equal(same.daily.loadDaily().date, "2026-12-11");

  // 北京时间 2026-12-12 00:00:00 = UTC 16:00:00
  nowMs = Date.UTC(2026, 11, 11, 16, 0, 0);
  const next = mk();
  const d = next.daily.loadDaily();
  assert.equal(d.date, "2026-12-12");
  assert.equal(next.remainingScans(), 5);
  assert.equal(d.adGranted, 0);
  assert.equal(next.daily.canRetry().kind, "free");
  assert.equal(next.album.ownedCount(), 1, "跨日后百宝册保留");

  // UTC 日期变化但北京时间未跨日：UTC 2026-12-12 10:00 = 北京时间 18:00，同一天
  next.daily.consumeScan();
  nowMs = Date.UTC(2026, 11, 12, 10, 0, 0);
  assert.equal(mk().remainingScans(), 4);
  // UTC 2026-12-12 15:59 = 北京 23:59
  nowMs = Date.UTC(2026, 11, 12, 15, 59, 0);
  assert.equal(mk().remainingScans(), 4);
  // UTC 2026-12-12 16:00 = 北京 12-13 00:00
  nowMs = Date.UTC(2026, 11, 12, 16, 0, 0);
  assert.equal(mk().remainingScans(), 5);
});

// ======================= 4. 次数上限与浏览器版一致 =======================

async function loadBrowserDaily() {
  const src = fs.readFileSync(path.join(REPO, "game/src/logic/daily.ts"), "utf8");
  const consts = {};
  for (const name of ["FREE_SCANS", "AD_SCANS_CAP", "FREE_RETRY", "AD_RETRY_CAP"]) {
    const m = new RegExp("const\\s+" + name + "\\s*=\\s*(\\d+)").exec(src);
    assert.ok(m, "浏览器版 daily.ts 中找不到 " + name);
    consts[name] = Number(m[1]);
  }
  const built = await esbuild.build({
    entryPoints: [path.join(REPO, "game/src/logic/daily.ts")],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    logLevel: "silent",
  });
  const mod = { exports: {} };
  new Function("module", "exports", "localStorage", built.outputFiles[0].text)(mod, mod.exports, browserLS);
  return { consts, daily: mod.exports };
}

let lsMap = new Map();
const browserLS = {
  getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
  setItem: (k, v) => lsMap.set(k, String(v)),
  removeItem: (k) => lsMap.delete(k),
};

test("次数上限：免费扫描次数、广告加次上限、失败重试次数与浏览器版一致（以浏览器版源码为准）", async () => {
  const b = await loadBrowserDaily();
  const m = dailyMod.DAILY_LIMITS;
  assert.equal(m.FREE_SCANS, b.consts.FREE_SCANS);
  assert.equal(m.AD_SCANS_CAP, b.consts.AD_SCANS_CAP);
  assert.equal(m.FREE_RETRY, b.consts.FREE_RETRY);
  assert.equal(m.AD_RETRY_CAP, b.consts.AD_RETRY_CAP);
  assert.deepEqual(
    { FREE_SCANS: m.FREE_SCANS, AD_SCANS_CAP: m.AD_SCANS_CAP, FREE_RETRY: m.FREE_RETRY, AD_RETRY_CAP: m.AD_RETRY_CAP },
    b.daily.DAILY_LIMITS,
    "浏览器版导出的 DAILY_LIMITS 也应一致"
  );

  // 行为对比：连续扫描直到不能再扫；连续广告加次直到上限；再试顺序
  lsMap = new Map();
  const bd = b.daily;
  const md = dailyMod.createDaily({ storage: storageMod.createMemoryStorage() });
  const trace = (d) => {
    const t = { scans: 0, grants: [], retries: [] };
    while (d.consumeScan()) t.scans++;
    for (let i = 0; i < b.consts.AD_SCANS_CAP + 3; i++) {
      const g = d.grantAdScan();
      t.grants.push(g.ok);
      while (d.consumeScan()) t.scans++;
    }
    for (let i = 0; i < b.consts.FREE_RETRY + b.consts.AD_RETRY_CAP + 3; i++) {
      const r = d.canRetry();
      t.retries.push(r.kind);
      if (r.ok) d.consumeRetry(r.kind);
    }
    t.remaining = d.remainingScans();
    return t;
  };
  const tb = trace(bd);
  const tm = trace(md);
  assert.deepEqual(tm, tb);
  assert.equal(tb.scans, b.consts.FREE_SCANS + b.consts.AD_SCANS_CAP);
  assert.equal(tb.grants.filter(Boolean).length, b.consts.AD_SCANS_CAP);
  assert.equal(tb.retries.filter((k) => k === "free").length, b.consts.FREE_RETRY);
  assert.equal(tb.retries.filter((k) => k === "ad").length, b.consts.AD_RETRY_CAP);
  console.log("    浏览器版常量：", JSON.stringify(b.consts), " 行为：", JSON.stringify(tb));
});

// ======================= 5. 压缩超时 =======================

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 1, 2, 3, 4]);

function photoWx(files, opts = {}) {
  const wx = {
    getImageInfo({ src, success, fail }) {
      if (opts.infoHang) return;
      files[src] ? success({ width: files[src][0], height: files[src][1], path: src }) : fail({ errMsg: "getImageInfo:fail" });
    },
    getFileSystemManager: () => ({
      readFile({ filePath, success, fail }) {
        files[filePath] ? success({ data: JPEG.buffer.slice(JPEG.byteOffset, JPEG.byteOffset + JPEG.byteLength) }) : fail({});
      },
    }),
  };
  if (!opts.noCompress) {
    wx.compressImage = (o) => {
      if (opts.compressHang) return;
      const out = "wxfile://c.jpg";
      files[out] = opts.compressOut || [o.compressedWidth, o.compressedHeight];
      o.success({ tempFilePath: out });
    };
  }
  wx.createCanvas = () => {
    const c = { width: 0, height: 0, getContext: () => ({ drawImage() {} }) };
    c.createImage = () => {
      const img = {};
      Object.defineProperty(img, "src", {
        set() {
          if (opts.imgHang) return;
          setTimeout(() => img.onload && img.onload(), 0);
        },
      });
      return img;
    };
    c.toTempFilePath = (o) => {
      if (opts.exportHang) return;
      const out = "wxfile://cv.jpg";
      files[out] = [o.destWidth, o.destHeight];
      setTimeout(() => o.success({ tempFilePath: out }), 0);
    };
    return c;
  };
  return wx;
}

const within = (p, ms) =>
  Promise.race([
    p.then((v) => ({ v }), (e) => ({ e: e.code || e.message })),
    sleep(ms).then(() => "PENDING"),
  ]);

test("压缩超时：getImageInfo / compressImage / 离屏 Canvas 一直不回调时，到时以 timeout 失败", async () => {
  let files = { "wxfile://big.jpg": [2048, 1536] };
  let r = await within(photoMod.compressPhoto(photoWx(files, { infoHang: true }), "wxfile://big.jpg", { timeoutMs: 60 }), 1000);
  assert.equal(r.e, "timeout", JSON.stringify(r));

  files = { "wxfile://big.jpg": [2048, 1536] };
  r = await within(photoMod.compressPhoto(photoWx(files, { compressHang: true }), "wxfile://big.jpg", { timeoutMs: 60 }), 1000);
  assert.equal(r.e, "timeout", JSON.stringify(r));

  files = { "wxfile://big.jpg": [2048, 1536] };
  r = await within(photoMod.compressPhoto(photoWx(files, { compressOut: [2048, 1536], imgHang: true }), "wxfile://big.jpg", { timeoutMs: 60 }), 1000);
  assert.equal(r.e, "timeout", JSON.stringify(r));

  files = { "wxfile://big.jpg": [2048, 1536] };
  r = await within(photoMod.compressPhoto(photoWx(files, { noCompress: true, exportHang: true }), "wxfile://big.jpg", { timeoutMs: 60 }), 1000);
  assert.equal(r.e, "timeout", JSON.stringify(r));

  // 正常压缩不受影响
  files = { "wxfile://big.jpg": [2048, 1536], "wxfile://small.jpg": [800, 600] };
  const okBig = await photoMod.compressPhoto(photoWx(files), "wxfile://big.jpg");
  assert.equal(Math.max(okBig.width, okBig.height), 1024);
  const okSmall = await photoMod.compressPhoto(photoWx(files), "wxfile://small.jpg");
  assert.equal(okSmall.resized, false);
  assert.ok(photoMod.COMPRESS_TIMEOUT_MS > 0);
});

test("识别器：压缩超时 → 返回识别超时（不扣次数由 handleRecognizeOutcome 保证）", async () => {
  const files = { "wxfile://big.jpg": [2048, 1536] };
  const rec = recognizeMod.createRecognizer(photoWx(files, { infoHang: true }), { compressTimeoutMs: 60 });
  const out = await within(rec("wxfile://big.jpg"), 1000);
  assert.equal(out.v.ok, false);
  assert.equal(out.v.reason, "timeout");
  const flow = require(path.join(MINIGAME, "src/logic/recognizeFlow.js"));
  const daily = dailyMod.createDaily({ storage: storageMod.createMemoryStorage() });
  const h = flow.handleRecognizeOutcome(daily, out.v);
  assert.equal(h.next, "error");
  assert.equal(daily.remainingScans(), 5);
});

// ======================= 6. 云模式客户端超时 =======================

test("云模式：上传阶段客户端超时后，上传之后才完成时不再调用云函数，并删除上传的照片", async () => {
  const files = { "wxfile://s.jpg": [800, 600] };
  const wx = photoWx(files);
  const log = { deleted: [], calls: 0, uploads: [] };
  let upSuccess;
  wx.cloud = {
    uploadFile(o) { log.uploads.push(o.cloudPath); upSuccess = o.success; },
    callFunction(o) { log.calls++; o.success({ result: { statusCode: 200, scene: "home" } }); },
    deleteFile(o) { log.deleted.push(...o.fileList); },
  };
  const out = await within(recognizeMod.createRecognizer(wx, { backend: "cloud", timeoutMs: 50 })("wxfile://s.jpg"), 1000);
  assert.equal(out.v.reason, "timeout");
  assert.match(log.uploads[0], /^scan\/\d+-\d+\.jpg$/);
  upSuccess({ fileID: "cloud://env.bucket/scan/late.jpg" });
  await sleep(30);
  assert.equal(log.calls, 0, "超时后不应再调用云函数");
  assert.deepEqual(log.deleted, ["cloud://env.bucket/scan/late.jpg"]);
});

test("云模式：上传阶段超时后上传失败，不产生未处理的异常", async () => {
  const files = { "wxfile://s.jpg": [800, 600] };
  const wx = photoWx(files);
  let upFail;
  const log = { calls: 0 };
  wx.cloud = {
    uploadFile(o) { upFail = o.fail; },
    callFunction() { log.calls++; },
    deleteFile() {},
  };
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  const out = await within(recognizeMod.createRecognizer(wx, { backend: "cloud", timeoutMs: 50 })("wxfile://s.jpg"), 1000);
  upFail({ errMsg: "uploadFile:fail" });
  await sleep(30);
  process.off("unhandledRejection", onUnhandled);
  assert.equal(out.v.reason, "timeout");
  assert.equal(log.calls, 0);
  assert.equal(unhandled.length, 0);
});

test("云模式：云函数调用阶段超时，客户端删除照片；之后云函数才返回时再删一次，结果被忽略", async () => {
  const files = { "wxfile://s.jpg": [800, 600] };
  const wx = photoWx(files);
  const log = { deleted: [] };
  let cfSuccess;
  wx.cloud = {
    uploadFile(o) { o.success({ fileID: "cloud://env.bucket/scan/1-2.jpg" }); },
    callFunction(o) { cfSuccess = o.success; },
    deleteFile(o) { log.deleted.push(...o.fileList); },
  };
  const out = await within(recognizeMod.createRecognizer(wx, { backend: "cloud", timeoutMs: 50 })("wxfile://s.jpg"), 1000);
  assert.equal(out.v.reason, "timeout");
  assert.deepEqual(log.deleted, ["cloud://env.bucket/scan/1-2.jpg"]);
  cfSuccess({ result: { statusCode: 200, scene: "home" } });
  await sleep(20);
  assert.equal(log.deleted.length, 2);
  assert.equal(out.v.ok, false);
});

test("云模式：正常流程不受影响（上传 → 调云函数 → 返回结果，客户端不额外删除）", async () => {
  const files = { "wxfile://s.jpg": [800, 600] };
  const wx = photoWx(files);
  const log = { deleted: [], calls: 0 };
  wx.cloud = {
    uploadFile(o) { o.success({ fileID: "cloud://env.bucket/scan/1-2.jpg" }); },
    callFunction(o) { log.calls++; assert.equal(o.data.fileID, "cloud://env.bucket/scan/1-2.jpg"); o.success({ result: { statusCode: 200, scene: "office", confidence: 0.8, objects: [], deleted: true } }); },
    deleteFile(o) { log.deleted.push(...o.fileList); },
  };
  const out = await recognizeMod.createRecognizer(wx, { backend: "cloud" })("wxfile://s.jpg");
  assert.equal(out.ok, true);
  assert.equal(out.result.scene, "office");
  assert.equal(log.calls, 1);
  assert.deepEqual(log.deleted, []);
});

// ======================= 7. 云函数 =======================

const reply = (obj) => async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: JSON.stringify(obj) } }] }) });
function cloudMock(files, delResult) {
  const log = { downloaded: [], deleted: [] };
  return {
    log,
    async downloadFile({ fileID }) {
      log.downloaded.push(fileID);
      if (!(fileID in files)) throw new Error("not found");
      return { fileContent: files[fileID] };
    },
    async deleteFile({ fileList }) {
      log.deleted.push(...fileList);
      return delResult !== undefined ? delResult : { fileList: fileList.map((fileID) => ({ fileID, status: 0 })) };
    },
  };
}
const SCAN_ID = "cloud://env.bucket/scan/1733900000000-123456789.jpg";

test("云函数：deleteFile 返回结果没有 fileList、fileList 为空、status 非 0 或缺失时，deleted=false", async () => {
  for (const delResult of [{}, { fileList: [] }, { fileList: [{ fileID: SCAN_ID, status: -503003 }] }, { fileList: [{ fileID: SCAN_ID }] }, null]) {
    const c = cloudMock({ [SCAN_ID]: JPEG }, delResult);
    const out = await scanFn.main({ fileID: SCAN_ID }, {}, { cloud: c, env: { VL_API_KEY: "fake" }, fetch: reply({ scene: "home" }) });
    assert.equal(out.statusCode, 200);
    assert.equal(out.deleted, false, JSON.stringify(delResult));
  }
  const c = cloudMock({ [SCAN_ID]: JPEG });
  const out = await scanFn.main({ fileID: SCAN_ID }, {}, { cloud: c, env: { VL_API_KEY: "fake" }, fetch: reply({ scene: "home" }) });
  assert.equal(out.deleted, true);
});

test("云函数：只处理 scan/ 目录下符合上传命名的 fileID；其它 fileID 拒绝且不下载、不删除", async () => {
  const bad = [
    "cloud://someone-elses-file",
    "cloud://env.bucket/avatars/1733900000000-1.jpg",
    "cloud://env.bucket/scan/../secret.jpg",
    "cloud://env.bucket/scan/sub/1733900000000-1.jpg",
    "cloud://env.bucket/other/scan/1733900000000-1.jpg",
    "https://example.com/scan/1733900000000-1.jpg",
    "cloud://env.bucket/scan/abc.jpg",
  ];
  for (const id of bad) {
    const c = cloudMock({ [id]: JPEG });
    const out = await scanFn.main({ fileID: id }, {}, { cloud: c, env: { VL_API_KEY: "fake" }, fetch: reply({ scene: "home" }) });
    assert.equal(out.statusCode, 400, id);
    assert.equal(out.error, "bad_request", id);
    assert.deepEqual(c.log.downloaded, [], id);
    assert.deepEqual(c.log.deleted, [], id);
  }
  for (const id of [SCAN_ID, "cloud://env-1.b_ucket/scan/1733900000000-1.png", "cloud://env.bucket/scan/1733900000000-999999999.jpeg"]) {
    assert.equal(scanFn._isScanFileID(id), true, id);
  }
});

test("云函数：imageBase64 默认不接受；只有 SCAN_ALLOW_BASE64=1（本地联调）时接受", async () => {
  const b64 = JPEG.toString("base64");
  let out = await scanFn.main({ imageBase64: b64 }, {}, { env: { VL_API_KEY: "fake" }, fetch: reply({ scene: "home" }) });
  assert.equal(out.statusCode, 400);
  assert.equal(out.error, "bad_request");
  assert.equal(out.scene, undefined);
  out = await scanFn.main({ imageBase64: b64 }, {}, { env: { VL_API_KEY: "fake", SCAN_ALLOW_BASE64: "1" }, fetch: reply({ scene: "home" }) });
  assert.equal(out.statusCode, 200);
  assert.equal(out.environment, "家");
  assert.equal(out.scene, undefined);
});

test("云函数客户端上传路径与云函数允许的 fileID 规则一致", async () => {
  const files = { "wxfile://s.jpg": [800, 600] };
  const wx = photoWx(files);
  let cloudPath = "";
  wx.cloud = {
    uploadFile(o) { cloudPath = o.cloudPath; o.success({ fileID: "cloud://env-x.bucket/" + o.cloudPath }); },
    callFunction(o) { o.success({ result: { statusCode: 200, scene: "home", confidence: 0.5, objects: [] } }); },
  };
  await recognizeMod.createRecognizer(wx, { backend: "cloud" })("wxfile://s.jpg");
  assert.equal(scanFn._isScanFileID("cloud://env-x.bucket/" + cloudPath), true, cloudPath);
});

// ======================= 8. 启动时读取失败（Phase 5 第一次审核的阻塞问题） =======================

/** 可按 key 让读取失败的模拟 wx 存储 */
function fakeWxReadable(data, opts = {}) {
  const log = { sets: [] };
  return {
    data,
    opts,
    log,
    getStorageSync(k) {
      if (opts.getThrows || (opts.failKeys && opts.failKeys[k])) throw new Error("getStorageSync:fail");
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : "";
    },
    setStorageSync(k, v) {
      log.sets.push(k);
      if (opts.setThrows) throw new Error("setStorageSync:fail");
      data[k] = String(v);
    },
    removeStorageSync(k) {
      delete data[k];
    },
  };
}

function savedProgress() {
  const today = dailyMod.shanghaiDate(Date.now());
  return {
    baos_daily_v1: JSON.stringify({ date: today, scansUsed: 3, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 }),
    baos_album_v1: JSON.stringify({ "niu-ma": { creatureId: "niu-ma", count: 2, firstCaughtAt: 1, firstCaughtScene: "office" } }),
  };
}

test("读取失败：readItem 区分「读取失败」和「没有记录」；某个 key 读取成功不会清掉另一个 key 的读取失败状态", () => {
  const data = savedProgress();
  const wx = fakeWxReadable(data, { failKeys: { baos_album_v1: true } });
  const s = storageMod.createWxStorage(wx);
  const a = s.readItem("baos_album_v1");
  assert.equal(a.ok, false, "读取失败不能返回成没有记录");
  const d = s.readItem("baos_daily_v1");
  assert.equal(d.ok, true);
  assert.equal(s.readItem("missing_key").ok, true);
  assert.equal(s.readItem("missing_key").value, null, "确实没有记录时 ok=true, value=null");
  const st = s.getStatus();
  assert.equal(st.readFailed, true, "每日次数读取成功后，百宝册的读取失败状态仍在");
  assert.equal(st.degraded, true);
  assert.match(st.message, /读取失败/);
  assert.deepEqual(st.readFailedKeys, ["baos_album_v1"]);
  wx.opts.failKeys = {};
  assert.equal(s.readItem("baos_album_v1").ok, true);
  assert.equal(s.getStatus().readFailed, false);
});

test("启动时所有读取一直失败：不写入新的每日次数，不覆盖百宝册；有读取失败提示", () => {
  const data = savedProgress();
  const before = JSON.stringify(data);
  const wx = fakeWxReadable(data, { getThrows: true });
  const svc = servicesMod.createServices(wx);
  assert.equal(svc.album.progressText(), "0 / 23", "读不到时本次运行暂时显示为空（读取失败期间的临时显示）");
  svc.remainingScans();
  assert.equal(JSON.stringify(data), before, "启动后存储内容不变");
  assert.deepEqual(wx.log.sets, [], "读取失败时不应写入任何记录");
  const st = svc.storage.getStatus();
  assert.equal(st.degraded, true);
  assert.equal(st.readFailed, true);
  assert.match(st.message, /读取失败/);

  // 读取失败期间继续玩：扣次、收录都只记在内存，不写存储
  assert.equal(svc.daily.consumeScan(), true);
  svc.album.addCatch("dianche-zhi-lang", "subway");
  assert.equal(JSON.stringify(data), before, "读取失败期间的写入不会覆盖存储");
  assert.equal(svc.storage.getStatus().readFailed, true);

  // 读取恢复：原来的记录 + 本次运行的新进度
  wx.opts.getThrows = false;
  assert.equal(svc.remainingScans(), 5 - (3 + 1), "恢复后：原来已用 3 次 + 本次用 1 次");
  const album = svc.album.loadAlbum();
  assert.equal(album["niu-ma"].count, 2, "原来的牛马 ×2 仍在");
  assert.equal(album["dianche-zhi-lang"].count, 1, "本次新收录合并进来");
  assert.equal(JSON.parse(data.baos_daily_v1).scansUsed, 4);
  assert.equal(svc.storage.getStatus().degraded, false);

  const again = servicesMod.createServices(fakeWxReadable(data));
  assert.equal(again.remainingScans(), 1);
  assert.equal(again.album.loadAlbum()["niu-ma"].count, 2);
  assert.equal(again.album.ownedCount(), 2);
});

test("启动时所有读取失败、期间没有新进度：恢复后重新进入，原来的当日 3 次和牛马 ×2 都在", () => {
  const data = savedProgress();
  const before = JSON.stringify(data);
  const wx = fakeWxReadable(data, { getThrows: true });
  const svc = servicesMod.createServices(wx);
  svc.remainingScans();
  svc.album.progressText();
  svc.remainingScans();
  assert.equal(JSON.stringify(data), before);
  // 读取一直失败就关闭：存储里仍是原来的数据
  const closed = servicesMod.createServices(fakeWxReadable(data));
  assert.equal(closed.remainingScans(), 2);
  assert.equal(closed.album.loadAlbum()["niu-ma"].count, 2);
  assert.equal(JSON.stringify(data), before);

  // 同一次运行中恢复
  const data2 = savedProgress();
  const wx2 = fakeWxReadable(data2, { getThrows: true });
  const s2 = servicesMod.createServices(wx2);
  s2.remainingScans();
  wx2.opts.getThrows = false;
  assert.equal(s2.remainingScans(), 2);
  assert.equal(s2.album.progressText(), "1 / 23");
  const re = servicesMod.createServices(fakeWxReadable(data2));
  assert.equal(re.remainingScans(), 2);
  assert.equal(re.album.loadAlbum()["niu-ma"].count, 2);
});

test("只让百宝册读取失败：每日次数正常读到，读取失败状态和提示不被清掉；新收录不会用空百宝册覆盖已保存的百宝册", () => {
  const data = savedProgress();
  const albumBefore = data.baos_album_v1;
  const wx = fakeWxReadable(data, { failKeys: { baos_album_v1: true } });
  const svc = servicesMod.createServices(wx);
  assert.equal(svc.album.ownedCount(), 0);
  assert.equal(svc.remainingScans(), 2, "每日次数能读到：剩余 2");
  const st = svc.storage.getStatus();
  assert.equal(st.readFailed, true, "百宝册读取失败的状态不被每日次数读取成功清掉");
  assert.match(st.message, /读取失败/);

  svc.album.addCatch("dianche-zhi-lang", "subway");
  assert.equal(data.baos_album_v1, albumBefore, "存储里的百宝册没有被换成只含新角色");
  assert.equal(svc.album.loadAlbum()["dianche-zhi-lang"].count, 1, "本次运行能看到新收录");
  assert.equal(svc.storage.getStatus().readFailed, true);

  // 恢复读取：合并
  wx.opts.failKeys = {};
  const merged = svc.album.loadAlbum();
  assert.equal(merged["niu-ma"].count, 2);
  assert.equal(merged["niu-ma"].firstCaughtScene, "office");
  assert.equal(merged["dianche-zhi-lang"].count, 1);
  assert.equal(svc.remainingScans(), 2);
  assert.equal(svc.storage.getStatus().degraded, false);

  const re = servicesMod.createServices(fakeWxReadable(data));
  assert.equal(re.album.loadAlbum()["niu-ma"].count, 2);
  assert.equal(re.album.loadAlbum()["dianche-zhi-lang"].count, 1);
  assert.equal(re.remainingScans(), 2);
});

test("只让百宝册读取失败，期间重复收录原来已有的角色：恢复后次数相加，首次收录信息保留原来的", () => {
  const data = savedProgress();
  const wx = fakeWxReadable(data, { failKeys: { baos_album_v1: true } });
  const svc = servicesMod.createServices(wx);
  svc.album.loadAlbum();
  svc.album.addCatch("niu-ma", "home");
  assert.equal(JSON.parse(data.baos_album_v1)["niu-ma"].count, 2);
  wx.opts.failKeys = {};
  const a = svc.album.loadAlbum()["niu-ma"];
  assert.equal(a.count, 3);
  assert.equal(a.firstCaughtScene, "office");
  assert.equal(a.firstCaughtAt, 1);
});

test("只让每日次数读取失败：不写入新记录；期间扣次在恢复后叠加到原来的已用次数上", () => {
  const data = savedProgress();
  const dailyBefore = data.baos_daily_v1;
  const wx = fakeWxReadable(data, { failKeys: { baos_daily_v1: true } });
  const svc = servicesMod.createServices(wx);
  svc.remainingScans();
  assert.equal(data.baos_daily_v1, dailyBefore);
  svc.daily.consumeScan();
  svc.daily.consumeScan();
  assert.equal(data.baos_daily_v1, dailyBefore);
  assert.equal(svc.storage.getStatus().readFailed, true);
  wx.opts.failKeys = {};
  assert.equal(svc.daily.loadDaily().scansUsed, 5);
  assert.equal(JSON.parse(data.baos_daily_v1).scansUsed, 5);
  const re = servicesMod.createServices(fakeWxReadable(data));
  assert.equal(re.remainingScans(), 0);
});

test("读取失败期间跨过北京时间零点：恢复后按新的一天计算，不把昨天的已用次数带过来", () => {
  let nowMs = Date.UTC(2026, 11, 11, 15, 0, 0); // 北京 12-11 23:00
  const data = {
    baos_daily_v1: JSON.stringify({ date: "2026-12-11", scansUsed: 3, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 }),
  };
  const wx = fakeWxReadable(data, { getThrows: true });
  const svc = servicesMod.createServices(wx, { now: () => nowMs });
  svc.remainingScans();
  nowMs = Date.UTC(2026, 11, 11, 16, 30, 0); // 北京 12-12 00:30
  svc.daily.consumeScan();
  wx.opts.getThrows = false;
  const d = svc.daily.loadDaily();
  assert.equal(d.date, "2026-12-12");
  assert.equal(d.scansUsed, 1);
});

test("存储里本来就没有记录时，读取成功：仍然按原来的规则写入当天的新记录", () => {
  const data = {};
  const svc = servicesMod.createServices(fakeWxReadable(data));
  assert.equal(svc.remainingScans(), 5);
  assert.ok(data.baos_daily_v1, "没有记录时写入新记录（与原来一致）");
  assert.equal(svc.storage.getStatus().degraded, false);
});

// ======================= 9. Phase 5 第一次审核的不阻塞问题 =======================

test("客户端删云存储照片：deleteFile 返回被拒绝的 Promise 时，不产生未处理的异常", async () => {
  const files = { "wxfile://s.jpg": [800, 600] };
  const wx = photoWx(files);
  let calls = 0;
  wx.cloud = {
    uploadFile(o) { o.success({ fileID: "cloud://env.bucket/scan/1-2.jpg" }); },
    callFunction(o) { o.fail({ errMsg: "cloud.callFunction:fail network" }); },
    deleteFile() { calls++; return Promise.reject(new Error("deleteFile:fail")); },
  };
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  const out = await recognizeMod.createRecognizer(wx, { backend: "cloud" })("wxfile://s.jpg");
  await sleep(30);
  process.off("unhandledRejection", onUnhandled);
  assert.equal(out.ok, false);
  assert.ok(calls >= 1);
  assert.equal(unhandled.length, 0);
});

test("云函数：目录规则区分大小写，SCAN/ 被拒绝；deleteFile 返回项 fileID 不一致时不算删除成功", async () => {
  const upper = "cloud://env.bucket/SCAN/1733900000000-123456789.jpg";
  assert.equal(scanFn._isScanFileID(upper), false);
  assert.equal(scanFn._isScanFileID("Cloud://env.bucket/scan/1733900000000-123456789.jpg"), false);
  assert.equal(scanFn._isScanFileID(SCAN_ID), true);
  const c = cloudMock({ [upper]: JPEG });
  const out = await scanFn.main({ fileID: upper }, {}, { cloud: c, env: { VL_API_KEY: "fake" }, fetch: reply({ scene: "home" }) });
  assert.equal(out.statusCode, 400);
  assert.deepEqual(c.log.deleted, []);

  assert.equal(scanFn._deleteSucceeded({ fileList: [{ fileID: "cloud://env.bucket/scan/other.jpg", status: 0 }] }, SCAN_ID), false);
  assert.equal(scanFn._deleteSucceeded({ fileList: [{ status: 0 }] }, SCAN_ID), false);
  assert.equal(scanFn._deleteSucceeded({ fileList: [{ fileID: SCAN_ID, status: 0 }] }, SCAN_ID), true);
  const c2 = cloudMock({ [SCAN_ID]: JPEG }, { fileList: [{ fileID: "cloud://env.bucket/scan/other.jpg", status: 0 }] });
  const out2 = await scanFn.main({ fileID: SCAN_ID }, {}, { cloud: c2, env: { VL_API_KEY: "fake" }, fetch: reply({ scene: "home" }) });
  assert.equal(out2.deleted, false);
});

test("云模式上传路径：扩展名超过 8 个字符或不是字母数字时改用 jpg，云函数能接受", async () => {
  for (const [file, expectExt] of [["wxfile://s.verylongext", "jpg"], ["wxfile://s.jpeg", "jpeg"], ["wxfile://s.PNG", "png"], ["wxfile://noext", "jpg"]]) {
    const files = { [file]: [800, 600] };
    const wx = photoWx(files);
    let cloudPath = "";
    wx.cloud = {
      uploadFile(o) { cloudPath = o.cloudPath; o.success({ fileID: "cloud://env-x.bucket/" + o.cloudPath }); },
      callFunction(o) { o.success({ result: { statusCode: 200, scene: "home", confidence: 0.5, objects: [] } }); },
    };
    await recognizeMod.createRecognizer(wx, { backend: "cloud" })(file);
    assert.equal(cloudPath.split(".").pop(), expectExt, file);
    assert.equal(scanFn._isScanFileID("cloud://env-x.bucket/" + cloudPath), true, cloudPath);
  }
});

test("微信体验版每日 30 次，沿用当天记录，正式版额度保持不变", () => {
  const storage = storageMod.createMemoryStorage();
  const options = { storage, now: () => Date.UTC(2026, 11, 19) };
  const wxFor = envVersion => ({ getAccountInfoSync: () => ({ miniProgram: { envVersion } }) });
  const release = servicesMod.createServices(wxFor("release"), options);
  const ordinaryLimit = dailyMod.DAILY_LIMITS.FREE_SCANS;
  for (let i = 0; i < ordinaryLimit; i++) assert.equal(release.daily.consumeScan(), true);
  assert.equal(release.remainingScans(), 0);

  const trial = servicesMod.createServices(wxFor("trial"), options);
  assert.equal(trial.freeScans, 30);
  assert.equal(trial.remainingScans(), 30 - ordinaryLimit);
  for (let i = ordinaryLimit; i < 30; i++) assert.equal(trial.daily.consumeScan(), true);
  assert.equal(trial.daily.consumeScan(), false);

  const nextDay = { storage, now: () => Date.UTC(2026, 11, 20) };
  assert.equal(servicesMod.createServices(wxFor("trial"), nextDay).remainingScans(), 30);
  assert.equal(servicesMod.createServices(wxFor("release"), nextDay).remainingScans(), ordinaryLimit);
  assert.equal(servicesMod.createServices(wxFor("develop"), nextDay).remainingScans(), ordinaryLimit);
  const unavailable = { getAccountInfoSync() { throw new Error("unavailable"); } };
  assert.equal(servicesMod.createServices(unavailable, nextDay).remainingScans(), ordinaryLimit);
});
