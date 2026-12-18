#!/usr/bin/env node
/**
 * Phase 2 自动化测试：小游戏版玩法逻辑 vs 浏览器版 game/src。
 * 2026-12-12：抽怪改为环境属性匹配；本文件仍用旧 scene 字段作输入时，由 spawn 兼容映射为中文环境标签。新规则专项见 spawn-attr.test.mjs / attr-match.test.mjs。
 *
 * 用法（仓库任意目录）：
 *   node minigame/tests/phase2.test.mjs
 *   TZ=UTC node minigame/tests/phase2.test.mjs      # 换设备时区再跑，确认按北京时间
 *
 * 做法：
 * - 浏览器用 esbuild 把 game/src 的 TS 模块打成 ESM，在 Node 里加载，注入内存版 localStorage。
 * - 小游戏版直接 require minigame/src 下的 CommonJS 模块，使用内存存储。
 * - 扣次数规则：启动浏览器版（vite preview），无头 Chrome 里用假照片走真实界面流程，
 *   拦截 /api/scan 返回成功 / unknown / 失败，读取 localStorage 的已用次数，与小游戏版逻辑对比。
 * - 首页剩余次数：模拟微信环境（wx + canvas）启动 minigame/game.js，读出首页显示的次数。
 *
 * 不调用真实识别服务，不需要 API Key。需要先构建浏览器版：cd game && npm run build
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { spawn as spawnProc } from "node:child_process";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
const REPO = path.resolve(MINIGAME, "..");
const GAME = path.join(REPO, "game");
const require = createRequire(path.join(GAME, "package.json"));
const esbuild = require("esbuild");

// ---------- 浏览器版模块 ----------
const memLS = (() => {
  let m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => (m = new Map()),
    _dump: () => Object.fromEntries(m),
  };
})();
globalThis.localStorage = memLS;

let B = {}; // 浏览器版
let tmpDir;
before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "baos-phase2-"));
  const entry = path.join(tmpDir, "browser-entry.ts");
  fs.writeFileSync(
    entry,
    [
      "export * as data from " + JSON.stringify(path.join(GAME, "src/data/creatures.ts")) + ";",
      "export * as spawn from " + JSON.stringify(path.join(GAME, "src/logic/spawn.ts")) + ";",
      "export * as daily from " + JSON.stringify(path.join(GAME, "src/logic/daily.ts")) + ";",
      "export * as album from " + JSON.stringify(path.join(GAME, "src/logic/album.ts")) + ";",
    ].join("\n"),
  );
  const out = path.join(tmpDir, "browser.mjs");
  await esbuild.build({ entryPoints: [entry], bundle: true, outfile: out, format: "esm", platform: "neutral", logLevel: "silent" });
  B = await import(pathToFileURL(out).href);
});

// ---------- 小游戏版模块 ----------
const M = {
  data: require(path.join(MINIGAME, "src/data/creatures.js")),
  spawn: require(path.join(MINIGAME, "src/logic/spawn.js")),
  daily: require(path.join(MINIGAME, "src/logic/daily.js")),
  album: require(path.join(MINIGAME, "src/logic/album.js")),
  storage: require(path.join(MINIGAME, "src/logic/storage.js")),
  flow: require(path.join(MINIGAME, "src/logic/recognizeFlow.js")),
  services: require(path.join(MINIGAME, "src/platform/services.js")),
};

// ---------- 工具 ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 固定序列随机数；记录调用次数 */
function seqRng(seq) {
  let i = 0;
  const f = () => {
    const v = seq[i % seq.length];
    i++;
    return v;
  };
  f.calls = () => i;
  return f;
}
function fixedClock(ms) {
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(ms);
      else super(...args);
    }
    static now() {
      return ms;
    }
  };
  return () => {
    globalThis.Date = RealDate;
  };
}
const plain = (x) => JSON.parse(JSON.stringify(x));

// ---------- 1. 内容表 ----------
test("内容表：角色数量、字段、场景、稀有度、刷新权重、捕捉成功区比例与浏览器版一致", () => {
  assert.equal(M.data.CREATURES.length, B.data.CREATURES.length);
  assert.equal(M.data.CREATURES.length, 21);
  assert.deepEqual(plain(M.data.CREATURES), plain(B.data.CREATURES));
  assert.deepEqual(plain(M.data.RARITY_SPAWN_WEIGHT), plain(B.data.RARITY_SPAWN_WEIGHT));
  assert.deepEqual(plain(M.data.CATCH_ZONE_RATIO), plain(B.data.CATCH_ZONE_RATIO));
  assert.deepEqual(plain(M.data.SCENE_LABEL), plain(B.data.SCENE_LABEL));
  assert.deepEqual(plain(M.data.SERIES_ORDER), plain(B.data.SERIES_ORDER));
  for (const r of ["N", "R", "SR", "SSR"]) {
    assert.equal(M.spawn.catchZoneRatio(r), B.spawn.catchZoneRatio(r));
  }
  for (const c of B.data.CREATURES) {
    assert.deepEqual(plain(M.data.getCreature(c.id)), plain(B.data.getCreature(c.id)));
  }
  assert.equal(M.data.getCreature("nope"), B.data.getCreature("nope"));
  for (const s of B.data.SERIES_ORDER) {
    assert.deepEqual(plain(M.data.creaturesBySeries(s)), plain(B.data.creaturesBySeries(s)));
  }
});

test("涂鸦素材：两端使用相同原画和剪影，每只宝贝都有独立剪影", () => {
  const { IMAGES } = require(path.join(MINIGAME, "src/data/images.js"));
  const masks = new Set();
  for (const c of M.data.CREATURES) {
    const mask = `doodle/locked/${c.id}.png`;
    assert.equal(c.image, `doodle/${c.id}.jpg`);
    for (const [file, type] of [[c.image, "jpeg"], [mask, "png"]]) {
      const source = fs.readFileSync(path.join(GAME, "public", file));
      assert.ok(IMAGES[file] === `data:image/${type};base64,${source.toString("base64")}`, file + " 未同步");
    }
    masks.add(IMAGES[mask]);
  }
  assert.equal(masks.size, M.data.CREATURES.length);
});

test("捕捉判定：成功区居中，边界与浏览器版 main.ts 的公式一致", () => {
  const mainSrc = fs.readFileSync(path.join(GAME, "src/main.ts"), "utf8");
  assert.match(mainSrc, /const zoneStart = \(1 - ratio\) \/ 2;/);
  assert.match(mainSrc, /const hit = pos >= zoneStart && pos <= zoneStart \+ ratio;/);
  for (const r of ["N", "R", "SR", "SSR"]) {
    const ratio = B.spawn.catchZoneRatio(r);
    const zoneStart = (1 - ratio) / 2;
    for (let i = 0; i <= 1000; i++) {
      const pos = i / 1000;
      const expected = pos >= zoneStart && pos <= zoneStart + ratio;
      assert.equal(M.spawn.isCatchHit(pos, r), expected, r + " pos=" + pos);
    }
    assert.equal(M.spawn.isCatchHit(zoneStart, r), true);
    assert.equal(M.spawn.isCatchHit(zoneStart + ratio, r), true);
  }
});

// ---------- 2. 固定随机序列抽怪对比 ----------
const SCANS = [];
for (const scene of ["subway", "office", "home", "street", "unknown"]) {
  for (const objects of [[], ["delivery_rider"], ["cat", "delivery_rider"], ["desk"]]) {
    SCANS.push({ scene, confidence: 0.9, objects });
  }
}

test("抽怪：固定随机序列下，浏览器版与小游戏版结果相同（含随机数调用次数）", () => {
  const sequences = [];
  // 覆盖各稀有度区间边界：N<0.6, R<0.87, SR<0.97, SSR
  const edges = [0, 0.5999, 0.6, 0.6001, 0.8699, 0.87, 0.8701, 0.9699, 0.97, 0.9701, 0.999999];
  for (const a of edges) for (const b of [0, 0.2, 0.34, 0.5, 0.67, 0.8, 0.9999]) for (const c of [0, 0.5, 0.999999]) sequences.push([a, b, c]);
  for (let seed = 1; seed <= 300; seed++) {
    const g = mulberry32(seed);
    sequences.push([g(), g(), g()]);
  }
  let compared = 0;
  const restore = fixedClock(1797000000000);
  try {
    for (const scan of SCANS) {
      for (const seq of sequences) {
        const rb = seqRng(seq);
        const rm = seqRng(seq);
        const eb = B.spawn.spawnCreature(scan, rb);
        const em = M.spawn.spawnCreature(scan, rm);
        assert.deepEqual(plain(em), plain(eb), "scan=" + JSON.stringify(scan) + " seq=" + seq);
        assert.equal(rm.calls(), rb.calls(), "随机数调用次数不同");
        compared++;
      }
    }
  } finally {
    restore();
  }
  console.log("    对比了 " + compared + " 组（" + SCANS.length + " 种识别结果 × " + sequences.length + " 个固定序列）");
});

test("抽怪：默认随机源 Math.random 下，用同一固定序列两边结果相同", () => {
  const orig = Math.random;
  try {
    for (const scan of SCANS) {
      for (let seed = 1; seed <= 200; seed++) {
        Math.random = mulberry32(seed);
        const eb = B.spawn.spawnCreature(scan);
        Math.random = mulberry32(seed);
        const em = M.spawn.spawnCreature(scan);
        assert.equal(em && em.creature.id, eb && eb.creature.id);
        assert.equal(em && em.scene, eb && eb.scene);
        assert.equal(em === null, eb === null);
      }
    }
  } finally {
    Math.random = orig;
  }
});

// ---------- 3. 外卖员规则 ----------
test("外卖员：看到 delivery_rider 时铁胆机车虾只加入候选池，不保证出现；没看到时不进池", () => {
  const XIA = "tiedan-jiche-xia";
  for (const scene of ["subway", "office", "home", "street"]) {
    const withRider = { scene, confidence: 0.9, objects: ["delivery_rider"] };
    const noRider = { scene, confidence: 0.9, objects: [] };
    const poolR = M.spawn.buildPool(withRider).map((c) => c.id);
    const poolN = M.spawn.buildPool(noRider).map((c) => c.id);
    assert.ok(poolR.includes(XIA), scene + " 看到外卖员时候选池应包含铁胆机车虾");
    assert.ok(!poolN.includes(XIA), scene + " 没看到外卖员时候选池不应包含铁胆机车虾");
    assert.deepEqual(poolR.filter((id) => id !== XIA), poolN, "除铁胆机车虾外候选池不变");

    let xiaR = 0, otherR = 0, xiaN = 0, n = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      for (const [scan, isRider] of [[withRider, true], [noRider, false]]) {
        const eb = B.spawn.spawnCreature(scan, mulberry32(seed));
        const em = M.spawn.spawnCreature(scan, mulberry32(seed));
        assert.equal(em.creature.id, eb.creature.id);
        if (isRider) em.creature.id === XIA ? xiaR++ : otherR++;
        else if (em.creature.id === XIA) xiaN++;
      }
      n++;
    }
    assert.ok(xiaR > 0, scene + " 看到外卖员时铁胆机车虾应当可能出现");
    assert.ok(otherR > 0, scene + " 看到外卖员时不应保证出现铁胆机车虾");
    assert.equal(xiaN, 0);
    console.log("    " + scene + ": 看到外卖员 " + n + " 次 → 铁胆机车虾 " + xiaR + " 次，其他 " + otherR + " 次；没看到 → 铁胆机车虾 " + xiaN + " 次");
  }
  for (const scan of SCANS) assert.ok(!M.spawn.buildPool(scan).some((c) => c.isLimited));
  assert.equal(M.spawn.spawnCreature({ scene: "unknown", confidence: 0, objects: ["delivery_rider"] }), null);
});

// ---------- 4. 每日次数 ----------
function freshMiniDaily(nowMs) {
  const storage = M.storage.createMemoryStorage();
  return { storage, daily: M.daily.createDaily({ storage, now: () => nowMs }) };
}

test("每日次数：上限常量与浏览器版一致", () => {
  assert.deepEqual(plain(M.daily.DAILY_LIMITS), plain(B.daily.DAILY_LIMITS));
});

test("每日次数：同一操作序列下，浏览器版与小游戏版状态和存储内容一致", () => {
  const ops = [
    "remaining", "consume", "consume", "consume", "consume", "consume", "consume",
    "ad", "remaining", "consume", "ad", "ad", "ad", "ad", "ad",
    "retry?", "retryFree", "retry?", "retryAd", "retryAd", "retryAd", "retry?", "retryAd",
    "load",
  ];
  const run = (d, dump) => {
    const out = [];
    for (const op of ops) {
      if (op === "remaining") out.push(d.remainingScans());
      else if (op === "consume") out.push(d.consumeScan());
      else if (op === "ad") out.push(d.grantAdScan());
      else if (op === "retry?") out.push(d.canRetry());
      else if (op === "retryFree") out.push(d.consumeRetry("free"));
      else if (op === "retryAd") out.push(d.consumeRetry("ad"));
      else if (op === "load") out.push(d.loadDaily());
    }
    return { out: plain(out), store: dump() };
  };
  memLS.clear();
  const b = run(B.daily, () => memLS._dump());
  const mini = freshMiniDaily(Date.now());
  const m = run(mini.daily, () => mini.storage._dump());
  assert.deepEqual(m.out, b.out);
  assert.deepEqual(m.store, b.store);
  assert.deepEqual(m.out.slice(0, 7), [5, true, true, true, true, true, false]);
});

test("每日次数：日期按北京时间；跨北京时间零点重置；与浏览器版一致", () => {
  const cases = [
    ["2026-12-11T15:59:59.999Z", "2026-12-11"], // 北京 23:59:59
    ["2026-12-11T16:00:00.000Z", "2026-12-12"], // 北京 00:00:00
    ["2026-12-11T00:30:00.000Z", "2026-12-11"], // 北京 08:30
    ["2026-12-31T16:00:00.000Z", "2027-01-01"], // 跨年
    ["2026-02-28T16:00:00.000Z", "2026-03-01"],
  ];
  for (const [iso, expected] of cases) {
    const ms = Date.parse(iso);
    assert.equal(M.daily.shanghaiDate(ms), expected, iso);
    const restore = fixedClock(ms);
    try {
      memLS.clear();
      assert.equal(B.daily.loadDaily().date, expected, "浏览器版 " + iso);
      const { daily } = freshMiniDaily(ms);
      assert.equal(daily.loadDaily().date, expected, "小游戏版 " + iso);
    } finally {
      restore();
    }
  }
  // 跨日重置：北京 12-11 23:00 用掉 3 次；12-12 00:30 应恢复 5 次
  const storage = M.storage.createMemoryStorage();
  let now = Date.parse("2026-12-11T15:00:00Z");
  const d = M.daily.createDaily({ storage, now: () => now });
  d.consumeScan(); d.consumeScan(); d.consumeScan();
  assert.equal(d.remainingScans(), 2);
  now = Date.parse("2026-12-11T15:59:00Z");
  assert.equal(d.remainingScans(), 2);
  now = Date.parse("2026-12-11T16:30:00Z");
  assert.equal(d.remainingScans(), 5);
  let restore = fixedClock(Date.parse("2026-12-11T15:00:00Z"));
  memLS.clear();
  B.daily.consumeScan();
  restore();
  restore = fixedClock(Date.parse("2026-12-11T16:30:00Z"));
  assert.equal(B.daily.remainingScans(), 5);
  restore();
  console.log("    设备时区 TZ=" + (process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone));
});

test("每日次数：损坏的存储内容按浏览器版方式忽略并重建", () => {
  memLS.clear();
  memLS.setItem("baos_daily_v1", "{bad json");
  const b = plain(B.daily.loadDaily());
  const storage = M.storage.createMemoryStorage({ baos_daily_v1: "{bad json" });
  const m = plain(M.daily.createDaily({ storage }).loadDaily());
  assert.deepEqual(m, b);
});

// ---------- 5. 百宝册 ----------
test("百宝册：收录、重复计数、进度文字与存储内容同浏览器版一致", () => {
  const steps = [
    ["niu-ma", "office"],
    ["niu-ma", "office"],
    ["diaohuan-hou", "subway"],
    ["niu-ma", "home"],
    ["tiedan-jiche-xia", "street"],
  ];
  const restore = fixedClock(1797000000000);
  try {
    memLS.clear();
    const bOut = steps.map(([id, sc]) => plain(B.album.addCatch(id, sc)));
    const bProg = B.album.progressText();
    const bOwned = B.album.ownedCount();
    const bStore = memLS._dump();

    const storage = M.storage.createMemoryStorage();
    const album = M.album.createAlbum({ storage });
    const mOut = steps.map(([id, sc]) => plain(album.addCatch(id, sc)));
    assert.deepEqual(mOut, bOut);
    assert.equal(album.progressText(), bProg);
    assert.equal(album.progressText(), "3 / 21");
    assert.equal(album.ownedCount(), bOwned);
    assert.deepEqual(storage._dump(), bStore);
    assert.deepEqual(plain(album.loadAlbum()), plain(B.album.loadAlbum()));

    const again = M.album.createAlbum({ storage });
    assert.equal(again.progressText(), "3 / 21");

    memLS.setItem("baos_album_v1", "xxx");
    const bBad = plain(B.album.loadAlbum());
    storage.setItem("baos_album_v1", "xxx");
    assert.deepEqual(plain(album.loadAlbum()), bBad);
  } finally {
    restore();
  }
});

// ---------- 6. 存储适配层 ----------
test("存储适配层：wx 适配器调用 wx.getStorageSync / wx.setStorageSync，语义同 localStorage", () => {
  const data = {};
  const calls = [];
  const fakeWx = {
    getStorageSync(k) { calls.push(["get", k]); return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : ""; },
    setStorageSync(k, v) { calls.push(["set", k]); data[k] = v; },
  };
  const s = M.storage.createWxStorage(fakeWx);
  assert.equal(s.getItem("missing"), null);
  s.setItem("baos_daily_v1", "{\"a\":1}");
  assert.equal(s.getItem("baos_daily_v1"), "{\"a\":1}");
  assert.ok(calls.some((c) => c[0] === "set" && c[1] === "baos_daily_v1"));
  assert.ok(calls.some((c) => c[0] === "get"));
  assert.equal(M.storage.createDefaultStorage(fakeWx).kind, "wx");
  assert.equal(M.storage.createDefaultStorage(null).kind, "memory");
  assert.equal(M.storage.createDefaultStorage({}).kind, "memory");
  const svc1 = M.services.createServices(fakeWx);
  svc1.daily.consumeScan();
  svc1.album.addCatch("niu-ma", "office");
  const svc2 = M.services.createServices(fakeWx);
  assert.equal(svc2.remainingScans(), 4);
  assert.equal(svc2.album.ownedCount(), 1);
  const badWx = { getStorageSync() { throw new Error("x"); }, setStorageSync() { throw new Error("x"); } };
  const svc3 = M.services.createServices(badWx);
  assert.equal(svc3.remainingScans(), 5);
});

// ---------- 7. 依赖检查 ----------
test("逻辑模块不依赖 DOM、document、localStorage、window", () => {
  const files = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".js")) files.push(p);
    }
  };
  walk(path.join(MINIGAME, "src"));
  assert.ok(files.length >= 6);
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const bad of [/\bdocument\b/, /\blocalStorage\b/, /\bwindow\b/, /\bHTMLElement\b/, /\bnavigator\b/]) {
      assert.doesNotMatch(src, bad, path.relative(MINIGAME, f) + " 含 " + bad);
    }
  }
  assert.equal(typeof globalThis.document, "undefined");
});

// ---------- 8. 扣次数规则：对照浏览器版界面 ----------
let server, browser, baseUrl;
const chrome = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => fs.existsSync(p));

async function waitFor(url, ms = 20000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    try { const r = await fetch(url); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("浏览器版预览服务未启动: " + url);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function browserScan(mock, initialDaily) {
  const page = await browser.newPage();
  try {
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      if (!req.url().includes("/api/scan")) return req.continue();
      if (mock === "network") return req.abort("failed");
      return req.respond({ status: mock.status, contentType: "application/json", body: JSON.stringify(mock.body) });
    });
    await page.goto(baseUrl, { waitUntil: "networkidle0" });
    await page.evaluate((d) => {
      localStorage.setItem("baos_privacy_ok_v2", "1");
      if (d) localStorage.setItem("baos_daily_v1", JSON.stringify(d));
      else localStorage.removeItem("baos_daily_v1");
    }, initialDaily || null);
    await page.goto(baseUrl, { waitUntil: "networkidle0" });
    const beforeLeft = await page.evaluate(() => window.__baos.remainingScans());
    await page.click("#btn-scan");
    await page.waitForSelector("#file-album");
    // 用牛马原画当照片；/api/scan 被拦截，返回的是模拟识别结果
    const input = await page.$("#file-album");
    await input.uploadFile(path.join(GAME, "public", M.data.getCreature("niu-ma").image));
    await page.waitForFunction(
      () => document.querySelector("#catch") || document.querySelector("#retry"),
      { timeout: 20000 },
    ).catch(() => {});
    await sleep(300);
    const afterState = await page.evaluate(() => ({
      daily: JSON.parse(localStorage.getItem("baos_daily_v1") || "null"),
      left: window.__baos.remainingScans(),
      encounter: !!document.querySelector("#catch"),
      retry: !!document.querySelector("#retry"),
      heading: document.querySelector("h2")?.textContent || "",
    }));
    if (mock.body?.scene === "unknown") {
      await page.click("#retry");
      await page.waitForSelector("#file-album", { timeout: 2000 });
      await page.evaluate(() => window.__baos.go({ id: "unknown" }));
      await page.click("#home");
      await page.waitForSelector("#btn-scan", { timeout: 2000 });
    }
    return { beforeLeft, afterState };
  } finally {
    await page.close();
  }
}

const office = { environment: "办公室", tags: ["办公室"], confidence: 0.9, objects: [] };
const withKeyboard = { ...office, anchors: [{ kind: "keyboard", box: [0.18, 0.55, 0.82, 0.78], confidence: 0.91 }] };
const OUTCOMES = {
  office_plain: { mock: { status: 200, body: office }, outcome: { ok: true, result: office } },
  office_located: { mock: { status: 200, body: withKeyboard }, outcome: { ok: true, result: withKeyboard } },
  success_subway: { mock: { status: 200, body: { scene: "subway", confidence: 0.9, objects: [] } }, outcome: { ok: true, result: { scene: "subway", confidence: 0.9, objects: [] } } },
  success_rider: { mock: { status: 200, body: { scene: "street", confidence: 0.8, objects: ["delivery_rider"] } }, outcome: { ok: true, result: { scene: "street", confidence: 0.8, objects: ["delivery_rider"] } } },
  unknown: { mock: { status: 200, body: { scene: "unknown", confidence: 0.2, objects: [] } }, outcome: { ok: true, result: { scene: "unknown", confidence: 0.2, objects: [] } } },
  server_error: { mock: { status: 500, body: { error: "server" } }, outcome: { ok: false, reason: "server", message: "识别服务暂时不可用" } },
  model_busy: { mock: { status: 503, body: { error: "model_busy" } }, outcome: { ok: false, reason: "server", message: "识别服务有点忙" } },
  model_timeout: { mock: { status: 504, body: { error: "model_timeout" } }, outcome: { ok: false, reason: "timeout", message: "识别超时了" } },
  bad_image: { mock: { status: 400, body: { error: "bad_image" } }, outcome: { ok: false, reason: "bad_image", message: "这张照片无法识别，请换一张" } },
  bad_result: { mock: { status: 200, body: { scene: "mars" } }, outcome: { ok: false, reason: "server", message: "识别结果异常" } },
  network: { mock: "network", outcome: { ok: false, reason: "network", message: "网络连接失败" } },
};

before(async () => {
  const port = 5190 + Math.floor(Math.random() * 200);
  baseUrl = "http://127.0.0.1:" + port + "/";
  server = spawnProc(path.join(GAME, "node_modules/.bin/vite"), ["preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { cwd: GAME, stdio: "ignore" });
  await waitFor(baseUrl);
  const puppeteer = require("puppeteer-core");
  browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
});
after(async () => {
  if (browser) await browser.close();
  if (server) server.kill();
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("浏览器百宝册：未收录仅显示剪影，已有存档恢复彩色图并允许查看详情", async () => {
  const page = await browser.newPage();
  try {
    await page.goto(baseUrl);
    await page.click("#privacy-ok");
    await page.click("#btn-album");
    for (const series of B.data.SERIES_ORDER) {
      await page.evaluate(series => window.__baos.go({ id: "album", series }), series);
      const locked = await page.$$eval(".album-cell", async cells => Promise.all(cells.map(async cell => {
        const img = cell.querySelector("img");
        await img.decode();
        return [cell.disabled, img.getAttribute("src")];
      })));
      assert.deepEqual(locked, B.data.creaturesBySeries(series).map(c => [true, `/doodle/locked/${c.id}.png`]));
    }
    const c = B.data.getCreature("niu-ma");
    await page.evaluate(({ id, series }) => {
      localStorage.setItem("baos_album_v1", JSON.stringify({
        [id]: { creatureId: id, count: 2, firstCaughtAt: 1, firstCaughtScene: "office" },
      }));
      window.__baos.go({ id: "album", series });
    }, c);
    const owned = await page.$$eval(".album-cell:enabled img", imgs => imgs.map(img => img.getAttribute("src")));
    assert.deepEqual(owned, ["/" + c.image]);
    await page.click(".album-cell:enabled");
    assert.match(await page.$eval("#screen", el => el.textContent), /拥有 ×2/);
  } finally {
    await page.close();
  }
});

test("扣次数规则：浏览器版界面实际行为 与 小游戏版逻辑一致（成功和 unknown 扣，失败不扣）", async () => {
  const today = M.daily.shanghaiDate();
  for (const [name, { mock, outcome }] of Object.entries(OUTCOMES)) {
    const init = { date: today, scansUsed: 1, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 };
    const b = await browserScan(mock, init);
    const bUsed = (b.afterState.daily?.scansUsed ?? 0) - init.scansUsed;

    const storage = M.storage.createMemoryStorage({ baos_daily_v1: JSON.stringify(init) });
    const svc = M.services.createServices(null, { storage });
    const m = svc.handleRecognizeOutcome(outcome);
    const mUsed = JSON.parse(storage.getItem("baos_daily_v1")).scansUsed - init.scansUsed;

    assert.equal(mUsed, bUsed, name + ": 小游戏扣 " + mUsed + "，浏览器扣 " + bUsed);
    const expectUsed = outcome.ok ? 1 : 0;
    assert.equal(bUsed, expectUsed, name + ": 浏览器版扣次数与预期不符");
    if (outcome.ok && outcome.result.scene !== "unknown") {
      assert.equal(m.next, "encounter");
      assert.equal(b.afterState.encounter, true, name);
    } else if (outcome.ok) {
      assert.equal(m.next, "unknown");
      assert.equal(b.afterState.heading, "看不太清", name);
    } else {
      assert.equal(m.next, "error");
      assert.equal(b.afterState.heading, "识别失败", name);
    }
    console.log("    " + name + ": 浏览器扣 " + bUsed + "，小游戏扣 " + mUsed + "，小游戏下一步 " + m.next + "，浏览器页面「" + (b.afterState.heading || (b.afterState.encounter ? "相遇" : "")) + "」");
  }
});

test("扣次数规则：识别中离开页面不处理；剩余 0 次时不发起识别（与浏览器版一致）", async () => {
  const today = M.daily.shanghaiDate();
  const init = { date: today, scansUsed: 2, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 };
  const storage = M.storage.createMemoryStorage({ baos_daily_v1: JSON.stringify(init) });
  const svc = M.services.createServices(null, { storage });
  const r = svc.handleRecognizeOutcome(OUTCOMES.success_subway.outcome, { stillRecognizing: false });
  assert.equal(r.next, "ignored");
  assert.equal(svc.remainingScans(), 3);

  const zero = { date: today, scansUsed: 5, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 };
  const st2 = M.storage.createMemoryStorage({ baos_daily_v1: JSON.stringify(zero) });
  const svc2 = M.services.createServices(null, { storage: st2 });
  const c = svc2.canStartRecognize();
  assert.equal(c.ok, false);
  assert.equal(c.message, "今日扫描次数不足");

  const mainSrc = fs.readFileSync(path.join(GAME, "src/main.ts"), "utf8");
  assert.match(mainSrc, /if \(screen\.id !== "recognizing"\) return;/);
  assert.match(mainSrc, /showNote\("今日扫描", "今日扫描次数不足"\)/);
  const okIdx = mainSrc.indexOf("if (!outcome.ok)");
  const consumeIdx = mainSrc.indexOf("consumeScan();", okIdx);
  assert.ok(okIdx > 0 && consumeIdx > okIdx, "浏览器版应在 outcome.ok 检查之后才 consumeScan");
});

// ---------- 9. 首页剩余次数 ----------
async function bundleGame() {
  const r = await esbuild.build({ entryPoints: [path.join(MINIGAME, "game.js")], bundle: true, write: false, format: "iife", platform: "neutral", logLevel: "silent" });
  return r.outputFiles[0].text;
}

function miniAdapterHtml(gameSrc, stored) {
  return "<!doctype html><html><body><canvas id=\"main\"></canvas><script>\n(function () {\n  var main = document.getElementById(\"main\");\n  var store = " + JSON.stringify(stored) + ";\n  window.wx = {\n    createCanvas: function () { return main; },\n    getSystemInfoSync: function () { return { windowWidth: 390, windowHeight: 844, pixelRatio: 2, safeArea: { top: 47, bottom: 810 } }; },\n    getStorageSync: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : \"\"; },\n    setStorageSync: function (k, v) { store[k] = v; },\n    onTouchStart: function () {},\n    onWindowResize: function () {}\n  };\n  var origFill = CanvasRenderingContext2D.prototype.fillText;\n  window.__texts = [];\n  CanvasRenderingContext2D.prototype.fillText = function (t) { window.__texts.push(String(t)); return origFill.apply(this, arguments); };\n})();\n<\/script><script>" + gameSrc.replace(/<\/script/gi, "<\\/script") + "<\/script></body></html>";
}

test("首页「今日剩余扫描」读取每日次数（wx 存储），不再写死", async () => {
  const gameSrc = await bundleGame();
  const today = M.daily.shanghaiDate();
  const yesterday = M.daily.shanghaiDate(Date.now() - 86400000 * 2);
  const cases = [
    { name: "无记录", stored: {}, expect: 5 },
    { name: "今日已用 3 次", stored: { baos_daily_v1: JSON.stringify({ date: today, scansUsed: 3, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 }) }, expect: 2 },
    { name: "今日已用 5 次 + 广告 2 次，又用 1 次", stored: { baos_daily_v1: JSON.stringify({ date: today, scansUsed: 6, adGranted: 2, freeRetryUsed: 0, adRetryUsed: 0 }) }, expect: 1 },
    { name: "昨天用完，今天应重置", stored: { baos_daily_v1: JSON.stringify({ date: yesterday, scansUsed: 5, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 }) }, expect: 5 },
  ];
  for (const c of cases) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setContent(miniAdapterHtml(gameSrc, c.stored), { waitUntil: "load" });
    const info = await page.evaluate(() => ({ texts: window.__texts, remaining: window.__BAOS_GAME__ && window.__BAOS_GAME__.remainingScans, kind: window.__BAOS_GAME__ && window.__BAOS_GAME__.services.storage.kind }));
    assert.deepEqual(errors, []);
    assert.equal(info.kind, "wx");
    const line = info.texts.find((t) => t.startsWith("今日剩余扫描"));
    assert.equal(info.remaining, c.expect, c.name);
    assert.equal(line, "今日剩余扫描 " + c.expect + " / 5+广告", c.name);
    console.log("    " + c.name + ": 首页显示「" + line + "」");
    if (c.name === "今日已用 3 次") {
      const output = process.env.BAOS_PREVIEW_DIR || tmpDir;
      fs.mkdirSync(output, { recursive: true });
      const el = await page.$("#main");
      await el.screenshot({ path: path.join(output, "phase2-home-remaining.png") });
    }
    await page.close();
  }
});

test("仓库中的小游戏代码不含 API Key", () => {
  const files = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(MINIGAME);
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    assert.doesNotMatch(src, /(api[_-]?key|apikey|secret)\s*[:=]\s*["'][A-Za-z0-9._-]{8,}/i, f);
    assert.doesNotMatch(src, /Bearer\s+[A-Za-z0-9._-]{16,}/, f);
    assert.doesNotMatch(src, /\b[0-9a-f]{32}\.[A-Za-z0-9]{16}\b/, f);
  }
});
