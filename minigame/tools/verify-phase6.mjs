#!/usr/bin/env node
/**
 * Phase 6 本地验证（整体回归：主流程与失败路径，外加 Phase 5 遗留问题）：在模拟微信小游戏环境（wx、canvas）中启动 minigame/game.js，检查
 * - 重新进入游戏后百宝册和当日次数仍在（模拟 wx 存储放在浏览器 localStorage，刷新页面 = 重新进入游戏）
 * - 跨北京时间日期后每日次数重置（注入可控时间），百宝册保留；回到前台（wx.onShow）后首页刷新次数
 * - 次数上限与浏览器版 game/src/logic/daily.ts 一致
 * - wx 存储写入失败：本次运行扣次 / 收录不丢，界面顶部显示提示条（不静默）
 * - 本周限定仍是占位；分享与激励视频走模拟的微信接口
 * - 主包体积 < 4MB
 *
 * 用法：node minigame/tools/verify-phase6.mjs [截图输出目录]
 * 默认输出：/workspace/baos-minigame-preview/phase6-*.png
 *
 * 识别结果通过可注入的模拟识别器控制。未在微信开发者工具或真机中实测。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
const REPO = path.resolve(MINIGAME, "..");
const require = createRequire(path.join(REPO, "game", "package.json"));
const puppeteer = require("puppeteer-core");
const esbuild = require("esbuild");

const outDir = path.resolve(process.argv[2] || "/workspace/baos-minigame-preview");
fs.mkdirSync(outDir, { recursive: true });

const bundled = await esbuild.build({
  entryPoints: [path.join(MINIGAME, "game.js")],
  bundle: true,
  write: false,
  format: "iife",
  platform: "neutral",
  target: "es2017",
  logLevel: "silent",
});
const gameSrc = bundled.outputFiles[0].text;

const SIZE = { width: 390, height: 844, dpr: 3, safeTop: 47, safeBottom: 34 };

function adapterHtml(size) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#000}canvas{display:block}
</style></head><body>
<canvas id="main"></canvas>
<script>
window.__errors = [];
window.addEventListener("error", function (e) { window.__errors.push(String(e.message || e.error)); });
window.addEventListener("unhandledrejection", function (e) { window.__errors.push("rejection: " + String(e.reason)); });
(function () {
  var main = document.getElementById("main");
  var created = 0;
  var handlers = { start: [], move: [], end: [], show: [], resize: [] };
  var P = "wxstore:";
  window.canvas = main;
  window.wx = {
    createCanvas: function () { created++; if (created === 1) return main; return document.createElement("canvas"); },
    createImage: function () { return new Image(); },
    getSystemInfoSync: function () {
      return {
        windowWidth: ${size.width}, windowHeight: ${size.height},
        screenWidth: ${size.width}, screenHeight: ${size.height},
        pixelRatio: ${size.dpr}, statusBarHeight: ${size.safeTop},
        safeArea: { top: ${size.safeTop}, bottom: ${size.height - size.safeBottom}, left: 0, right: ${size.width}, width: ${size.width}, height: ${size.height - size.safeTop - size.safeBottom} }
      };
    },
    getWindowInfo: function () { return this.getSystemInfoSync(); },
    onTouchStart: function (cb) { handlers.start.push(cb); },
    onTouchMove: function (cb) { handlers.move.push(cb); },
    onTouchEnd: function (cb) { handlers.end.push(cb); },
    onWindowResize: function (cb) { handlers.resize.push(cb); },
    onShow: function (cb) { handlers.show.push(cb); },

    shareAppMessage: function (opts) {
      window.__shareCalls = window.__shareCalls || [];
      window.__shareCalls.push(opts || {});
    },
    showShareMenu: function (opts) {
      window.__shareMenuCalls = window.__shareMenuCalls || [];
      window.__shareMenuCalls.push(opts || {});
    },
    onShareAppMessage: function (cb) { window.__onShareAppMessage = cb; },
    onShareTimeline: function (cb) { window.__onShareTimeline = cb; },
    createRewardedVideoAd: function (opts) {
      window.__adCreates = window.__adCreates || [];
      window.__adCreates.push(opts || {});
      if (window.__rewardedAdSingleton) return window.__rewardedAdSingleton;
      var closeHandlers = [];
      var errorHandlers = [];
      var ad = {
        onClose: function (cb) { if (typeof cb === "function") closeHandlers.push(cb); },
        offClose: function (cb) { closeHandlers = closeHandlers.filter(function (x) { return x !== cb; }); },
        onError: function (cb) { if (typeof cb === "function") errorHandlers.push(cb); },
        offError: function (cb) { errorHandlers = errorHandlers.filter(function (x) { return x !== cb; }); },
        onLoad: function () {},
        load: function () { return Promise.resolve(); },
        show: function () {
          var behavior = window.__adBehavior || { kind: "ended" };
          if (behavior.kind === "failShow") {
            return Promise.reject({ errMsg: "show:fail", errCode: 1004 });
          }
          if (behavior.kind === "failLoad") {
            setTimeout(function () {
              errorHandlers.slice().forEach(function (cb) { cb({ errMsg: "load:fail" }); });
            }, 0);
            return Promise.reject({ errMsg: "load:fail" });
          }
          return new Promise(function (resolve) {
            resolve();
            setTimeout(function () {
              var res;
              if (behavior.kind === "old") res = undefined;
              else if (behavior.kind === "close") res = { isEnded: false };
              else res = { isEnded: true };
              closeHandlers.slice().forEach(function (cb) { cb(res); });
            }, behavior.delay == null ? 30 : behavior.delay);
          });
        }
      };
      window.__rewardedAdSingleton = ad;
      return ad;
    },

    // 模拟微信本地存储：持久化在浏览器 localStorage 中，刷新页面后仍在
    getStorageSync: function (k) {
      if (localStorage.getItem("__failReads") === "1") throw new Error("getStorageSync:fail");
      var v = localStorage.getItem(P + k); return v === null ? "" : v;
    },
    setStorageSync: function (k, v) {
      if (localStorage.getItem("__failWrites") === "1") throw new Error("setStorageSync:fail exceed storage max size");
      localStorage.setItem(P + k, String(v));
    },
    removeStorageSync: function (k) { localStorage.removeItem(P + k); },
    __dump: function () {
      var o = {};
      for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k.indexOf(P) === 0) o[k.slice(P.length)] = localStorage.getItem(k); }
      return o;
    },
    __show: function () { handlers.show.forEach(function (cb) { cb({}); }); },
    __down: function (x, y) { handlers.start.forEach(function (cb) { cb({ touches: [{ clientX: x, clientY: y }] }); }); },
    __up: function (x, y) { handlers.end.forEach(function (cb) { cb({ changedTouches: [{ clientX: x, clientY: y }], touches: [] }); }); }
  };
  window.__mockPlan = { kind: "scene", scene: "subway", delay: 200 };
  window.__BAOS_OPTIONS__ = {
    ads: { adUnitId: "test-rewarded-ad-unit" },
    now: function () { var v = localStorage.getItem("__nowMs"); return v ? Number(v) : Date.now(); },
    recognizer: function () {
      var plan = Object.assign({}, window.__mockPlan);
      return new Promise(function (resolve) {
        setTimeout(function () {
          if (plan.kind === "fail") { resolve({ ok: false, reason: plan.reason || "network", message: plan.message || "网络连接失败" }); return; }
          resolve({ ok: true, result: { scene: plan.scene, confidence: 0.9, objects: plan.objects || [] } });
        }, plan.delay == null ? 200 : plan.delay);
      });
    },
    picker: function (source, done) { done({ mock: true, source: source }); }
  };
  var proto = CanvasRenderingContext2D.prototype;
  var origFill = proto.fillText;
  window.__fills = [];
  proto.fillText = function (t) { window.__fills.push(String(t)); return origFill.apply(this, arguments); };
  main.style.width = "${size.width}px";
  main.style.height = "${size.height}px";
})();
</script>
<script>
${gameSrc.replace(/<\/script/gi, "<\\/script")}
</script>
<script>
(function () {
  var g = window.__BAOS_GAME__;
  if (!g) return;
  var orig = g.render;
  g.render = function () { window.__fills = []; return orig.apply(this, arguments); };
})();
</script>
</body></html>`;
}

const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"] });

const results = [];
const shots = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail !== undefined ? "  " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let page;
let pageErrors = [];
const htmlPath = path.join(outDir, ".adapter-phase6.html");

async function newPage() {
  if (page) await page.close();
  page = await browser.newPage();
  pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("console", (m) => { if (m.type() === "error") pageErrors.push("console: " + m.text()); });
  await page.setViewport({ width: SIZE.width, height: SIZE.height, deviceScaleFactor: 1 });
}

/** 首次进入：清空持久存储并写入初始值 */
async function freshBoot(initialStore = {}, opts = {}) {
  await newPage();
  fs.writeFileSync(htmlPath, adapterHtml(SIZE));
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  await page.evaluate((init, opts) => {
    localStorage.clear();
    Object.keys(init).forEach((k) => localStorage.setItem("wxstore:" + k, init[k]));
    if (opts.nowMs) localStorage.setItem("__nowMs", String(opts.nowMs));
    if (opts.failWrites) localStorage.setItem("__failWrites", "1");
  }, initialStore, opts);
  await page.reload({ waitUntil: "load" });
  await sleep(400);
}

/** 重新进入游戏：刷新页面，持久存储保留 */
async function reenter() {
  await page.reload({ waitUntil: "load" });
  await sleep(400);
}

const state = () =>
  page.evaluate(() => {
    const g = window.__BAOS_GAME__;
    return {
      screen: g.screen.id,
      encounter: g.screen.encounter ? { id: g.screen.encounter.creature.id, name: g.screen.encounter.creature.name, series: g.screen.encounter.creature.series } : null,
      buttons: g.buttons.map((b) => ({ id: b.id, label: b.label, disabled: b.disabled })),
      texts: g.texts.slice(),
      remaining: g.services.remainingScans(),
      album: g.services.album.loadAlbum(),
      daily: g.services.daily.loadDaily(),
      dialog: g.dialog ? g.dialog.message : null,
      privacy: g.privacyVisible(),
      notice: g.storageNoticeRect ? g.storageNoticeRect.lines.join("") : null,
      fills: (window.__fills || []).slice(),
      storageStatus: g.storageStatus(),
      store: window.wx.__dump(),
      shareCalls: window.__shareCalls ? window.__shareCalls.slice() : [],
      shareMenuCalls: window.__shareMenuCalls ? window.__shareMenuCalls.slice() : [],
      adCreates: window.__adCreates ? window.__adCreates.slice() : [],
      errors: window.__errors.slice(),
    };
  });

async function tap(id, overlay) {
  const c = await page.evaluate((id, overlay) => {
    const g = window.__BAOS_GAME__;
    const list = overlay ? g.overlayButtons : g.buttons;
    const b = list.find((x) => x.id === id);
    if (!b) return null;
    return { x: (b.x + b.w / 2) * g.scale, y: (b.y + b.h / 2) * g.scale };
  }, id, !!overlay);
  if (!c) throw new Error("找不到按钮 " + id + "，当前页面 " + (await state()).screen);
  await page.evaluate((x, y) => { window.wx.__down(x, y); window.wx.__up(x, y); }, c.x, c.y);
  await sleep(60);
}

async function shot(name) {
  const p = path.join(outDir, `phase6-${name}.png`);
  const el = await page.$("#main");
  await el.screenshot({ path: p });
  shots.push(p);
  return p;
}

async function waitScreen(id, timeout = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await state();
    if (s.screen === id) return s;
    await sleep(40);
  }
  throw new Error("等待页面 " + id + " 超时，当前 " + (await state()).screen);
}

const setPlan = (plan) => page.evaluate((p) => { window.__mockPlan = p; }, plan);
const setNow = (ms) => page.evaluate((ms) => { if (ms == null) localStorage.removeItem("__nowMs"); else localStorage.setItem("__nowMs", String(ms)); }, ms);

async function stopCatchWhen(inside) {
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) {
    const r = await page.evaluate((inside) => {
      const g = window.__BAOS_GAME__;
      const c = g.catch;
      if (!c || g.screen.id !== "catch") return "noscreen";
      const margin = 0.03;
      const safeIn = c.pos >= c.zoneStart + margin && c.pos <= c.zoneStart + c.ratio - margin;
      const safeOut = c.pos < c.zoneStart - margin || c.pos > c.zoneStart + c.ratio + margin;
      if ((inside && safeIn) || (!inside && safeOut)) {
        window.wx.__down(5, 5);
        return { pos: c.pos };
      }
      return null;
    }, inside);
    if (r === "noscreen") throw new Error("不在捕捉页");
    if (r) {
      await page.evaluate(() => window.wx.__up(5, 5));
      await sleep(80);
      return r;
    }
    await sleep(8);
  }
  throw new Error("等待指针位置超时");
}

async function closeDialog() {
  if ((await state()).dialog) await tap("dialog-ok", true);
}

/** 扫描一次并捕捉成功（从首页 / 收录成功 / 其它结束页出发），返回收录成功页状态 */
async function scanAndCatch(scene) {
  let s = await state();
  if (s.screen === "success") await tap("again");
  else if (s.screen !== "home" && s.screen !== "scan") await tap("home");
  if ((await state()).screen === "home") await tap("scan");
  await setPlan({ kind: "scene", scene, delay: 150 });
  await tap("pick-album");
  await waitScreen("encounter");
  await tap("catch");
  await stopCatchWhen(true);
  return waitScreen("success");
}

const creatureData = require(path.join(MINIGAME, "src/data/creatures.js"));
const spawnMod = require(path.join(MINIGAME, "src/logic/spawn.js"));
function rngSequenceFor(creatureId, scene) {
  const weights = creatureData.RARITY_SPAWN_WEIGHT;
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const pool = spawnMod.buildPool({ scene, objects: [] });
  const c = pool.find((x) => x.id === creatureId);
  let before = 0;
  let found = null;
  for (const [k, v] of Object.entries(weights)) {
    if (k === c.rarity) found = before;
    before += v;
  }
  const byR = pool.filter((x) => x.rarity === c.rarity);
  return [(found + weights[c.rarity] / 2) / total, (byR.indexOf(c) + 0.5) / byR.length, 0.5];
}
async function forceSameCreature(creatureId, scene) {
  const seq = rngSequenceFor(creatureId, scene);
  await page.evaluate((seq) => { let i = 0; window.__BAOS_GAME__.rng = () => seq[i++ % seq.length]; }, seq);
}

function dirSize(dir, filter) {
  let total = 0;
  const files = [];
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      const sub = dirSize(p, filter);
      total += sub.total;
      files.push(...sub.files);
    } else if (!filter || filter(p)) {
      total += st.size;
      files.push([path.relative(MINIGAME, p), st.size]);
    }
  }
  return { total, files };
}

const countFill = (s, t) => s.fills.filter((x) => x === t).length;
const setFailReads = (on) => page.evaluate((on) => { if (on) localStorage.setItem("__failReads", "1"); else localStorage.removeItem("__failReads"); }, on);
const bj = (y, m, d, hh, mm) => Date.UTC(y, m - 1, d, hh - 8, mm);

try {
  // ================= 1. 主流程 =================
  await freshBoot({});
  let s = await state();
  check("主流程：首次进入首页显示隐私说明", s.screen === "home" && s.privacy, { screen: s.screen, privacy: s.privacy });
  await shot("01-privacy");
  await tap("privacy-ok", true);
  s = await state();
  check("主流程：首页有标题「宝的梦」、扫描、百宝册、今日剩余 5", s.screen === "home" && !s.privacy && s.texts.some((t) => t.replace(/\s/g, "") === "宝的梦") && s.buttons.some((b) => b.id === "scan") && s.buttons.some((b) => b.id === "album") && s.texts.some((t) => t === "今日剩余扫描 5 / 5+广告"), { texts: s.texts.slice(0, 8), buttons: s.buttons.map((b) => b.label) });
  await shot("02-home");
  await tap("scan");
  s = await state();
  const scanLabels = s.buttons.map((b) => b.label);
  check("主流程：扫描页只有拍照和从相册选择，没有场景按钮", s.screen === "scan" && s.buttons.some((b) => b.id === "camera") && s.buttons.some((b) => b.id === "pick-album") && !scanLabels.some((l) => /地铁|办公室|家|马路|场景/.test(l)), { screen: s.screen, scanLabels });
  await shot("03-scan");
  await setPlan({ kind: "scene", scene: "subway", delay: 700 });
  await tap("camera");
  s = await state();
  check("主流程：进入识别中", s.screen === "recognizing", s.screen);
  await shot("04-recognizing");
  s = await waitScreen("encounter");
  check("主流程：识别成功进入相遇", s.screen === "encounter" && !!s.encounter, s.encounter);
  const mainCreature = s.encounter;
  await shot("05-encounter");
  await tap("catch");
  s = await state();
  check("主流程：进入时机捕捉", s.screen === "catch", s.screen);
  await shot("06-catch");
  await stopCatchWhen(true);
  s = await waitScreen("success");
  check("主流程：停在成功区 → 收录成功", s.screen === "success" && s.encounter.id === mainCreature.id, s.encounter);
  check("主流程：收录写入百宝册", s.album[mainCreature.id] && s.album[mainCreature.id].count === 1, s.album);
  check("主流程：识别成功扣 1 次，剩余 4", s.remaining === 4, s.remaining);
  const successImg = await page.evaluate((id) => { const im = window.__BAOS_GAME__.images[id]; return !!(im && im.__loaded && im.width > 0); }, mainCreature.id);
  const successLabels = countFill(s, "占位美术 · 后续替换");
  check("收录成功页加载了涂鸦图且没有占位标签", successImg && successLabels === 0, { creature: mainCreature.id, hasImage: successImg, count: successLabels });
  const missingArt = await page.evaluate((ids) => ids.filter((id) => {
    const img = window.__BAOS_GAME__.images[id];
    return !img || !img.__loaded || !img.width;
  }), creatureData.CREATURES.map(c => c.id));
  check("全图鉴角色插图均已加载", missingArt.length === 0, missingArt);
  const missingMasks = await page.evaluate((ids) => ids.filter((id) => {
    const img = window.__BAOS_GAME__.images["locked/" + id];
    return !img || !img.__loaded || !img.width;
  }), creatureData.CREATURES.map(c => c.id));
  check("全图鉴未收录剪影均已加载", missingMasks.length === 0, missingMasks);
  await shot("07-success");
  await tap("album");
  s = await state();
  check("主流程：收录成功 → 百宝册", s.screen === "album", s.screen);
  await shot("08-album");
  let cell = s.buttons.find((b) => b.id === "cell:" + mainCreature.id);
  if (!cell) {
    for (const sr of creatureData.SERIES_ORDER) {
      await tap("tab:" + sr);
      cell = (await state()).buttons.find((b) => b.id === "cell:" + mainCreature.id);
      if (cell) break;
    }
  }
  check("主流程：百宝册里能找到刚收录的角色", !!cell, { id: mainCreature.id, series: mainCreature.series });
  await tap("cell:" + mainCreature.id);
  s = await state();
  check("主流程：百宝册 → 详情，显示角色名", s.screen === "detail" && s.texts.includes(mainCreature.name), { screen: s.screen, name: mainCreature.name });
  const cardLike = s.texts.filter((t) => /卡片|卡牌|卡框/.test(t));
  check("收集形式：界面文字不出现卡片 / 卡牌", cardLike.length === 0, cardLike);
  await shot("09-detail");

  // 再次捕获后也不应显示旧美术标签
  for (const c of creatureData.CREATURES.filter((c) => c.image)) {
    await tap("back");
    await tap("back");
    await tap("scan");
    const scene = (c.scenes && c.scenes[0]) || "office";
    await forceSameCreature(c.id, scene);
    await setPlan({ kind: "scene", scene, delay: 120 });
    await tap("pick-album");
    s = await waitScreen("encounter");
    if (s.encounter.id !== c.id) continue;
    await tap("catch");
    await stopCatchWhen(true);
    s = await waitScreen("success");
    const n = countFill(s, "占位美术 · 后续替换");
    check(`收录成功页（有图角色 ${c.name}）：没有旧美术标签`, s.encounter.id === c.id && n === 0, { id: s.encounter.id, count: n });
    await shot("07b-success-with-image");
    break;
  }

  // ================= 2. 失败路径 =================
  await freshBoot({ baos_privacy_ok_v1: "1" });
  await tap("scan");
  await setPlan({ kind: "fail", reason: "network", message: "网络连接失败", delay: 100 });
  await tap("camera");
  s = await waitScreen("error");
  check("失败路径：识别失败 → 识别失败页，不扣次数（剩余 5）", s.screen === "error" && s.remaining === 5 && s.texts.some((t) => /本次不扣扫描次数/.test(t)), { screen: s.screen, remaining: s.remaining });
  await shot("10-error-no-deduct");
  await tap("retry");
  s = await state();
  check("失败路径：识别失败页「重新拍一张」→ 扫描", s.screen === "scan", s.screen);
  await setPlan({ kind: "scene", scene: "unknown", delay: 100 });
  await tap("pick-album");
  s = await waitScreen("unknown");
  check("失败路径：unknown → 看不清请重拍，扣 1 次（剩余 4）", s.screen === "unknown" && s.remaining === 4, { screen: s.screen, remaining: s.remaining });
  await shot("11-unknown-retake");
  await tap("retry");
  s = await state();
  check("失败路径：unknown 页「重新拍一张」→ 扫描", s.screen === "scan", s.screen);
  await setPlan({ kind: "scene", scene: "home", delay: 100 });
  await tap("camera");
  await waitScreen("encounter");
  await tap("catch");
  await stopCatchWhen(false);
  s = await waitScreen("flee");
  const fled = s.encounter;
  check("失败路径：停在成功区外 → 逃走，未写入百宝册", s.screen === "flee" && !(fled.id in s.album), { screen: s.screen, album: Object.keys(s.album) });
  await shot("12-flee");
  await tap("retry");
  s = await state();
  check("失败路径：逃走页免费再试 → 回到捕捉（同一只）", s.screen === "catch" && s.encounter.id === fled.id, s.screen);
  await stopCatchWhen(false);
  await waitScreen("flee");
  await tap("retry");
  s = await state();
  await sleep(120);
  s = await state();
  check("逃走页「看视频再试」：完整看完后回到捕捉，广告再试计 1 次", !s.dialog && s.screen === "catch" && s.encounter.id === fled.id && s.daily.adRetryUsed === 1, { screen: s.screen, daily: s.daily, dialog: s.dialog });
  await shot("13-flee-ad-retry");
  await shot("14-after-ad-retry-catch");
  await stopCatchWhen(false);
  await waitScreen("flee");
  await tap("home");
  s = await state();
  check("失败路径：逃走页「返回首页」→ 首页", s.screen === "home", s.screen);

  // ================= 3. Phase 5 遗留：隐私同意与读取失败提示条 =================
  const savedStore = {
    baos_daily_v1: JSON.stringify({ date: dailyDate(), scansUsed: 2, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 }),
    baos_album_v1: JSON.stringify({ "niu-ma": { creatureId: "niu-ma", count: 2, firstCaughtAt: 1, firstCaughtScene: "office" } }),
  };
  function dailyDate() {
    return require(path.join(MINIGAME, "src/logic/daily.js")).shanghaiDate(Date.now());
  }
  await freshBoot(savedStore);
  await setFailReads(true);
  await reenter();
  s = await state();
  check("启动读取失败：显示隐私说明，顶部提示「存储读取失败」", s.privacy && /读取失败/.test(s.notice || ""), { privacy: s.privacy, notice: s.notice });
  await shot("15-read-fail-privacy");
  await tap("privacy-ok", true);
  s = await state();
  check("读取失败期间同意隐私：本次运行不再显示，存储里还没有写入同意", !s.privacy && !s.store.baos_privacy_ok_v1, { privacy: s.privacy, store: s.store });
  await setFailReads(false);
  await sleep(1200); // 等动画 / 重绘触发恢复后的补写
  await page.evaluate(() => window.__BAOS_GAME__.render());
  s = await state();
  check("读取恢复后：隐私同意补写回存储", s.store.baos_privacy_ok_v1 === "1", s.store);
  check("读取恢复后：原来的当日次数和百宝册载入（剩余 3，牛马 ×2）", s.remaining === 3 && s.album["niu-ma"] && s.album["niu-ma"].count === 2, { remaining: s.remaining, album: s.album });
  check("读取恢复后：提示条「存储读取失败」消失", !s.storageStatus.degraded && !s.notice, { status: s.storageStatus, notice: s.notice });
  check("读取恢复后：不再显示隐私说明", !s.privacy);
  await shot("16-read-recovered-home");
  await reenter();
  s = await state();
  check("恢复后重新进入：不再显示隐私说明，次数和百宝册仍在", !s.privacy && s.remaining === 3 && s.album["niu-ma"].count === 2, { privacy: s.privacy, remaining: s.remaining });

  // ================= 4. 已读到过数据后读取再次失败 =================
  await freshBoot({ ...savedStore, baos_privacy_ok_v1: "1" });
  await setFailReads(true);
  await scanAndCatch("subway");
  await tap("home");
  s = await state();
  check("已读到过数据后读取再次失败并写入：提示「存储读取失败」，不说成写入失败", /读取失败/.test(s.notice || "") && !/写入失败/.test(s.notice || ""), { notice: s.notice, status: s.storageStatus });
  check("读取再次失败期间：本次运行的扣次和收录仍生效（剩余 2）", s.remaining === 2, s.remaining);
  await shot("17-read-fail-again-notice");
  await setFailReads(false);

  // ================= 5. 读取失败期间多用次数，恢复后 =================
  await freshBoot({ ...savedStore, baos_daily_v1: JSON.stringify({ date: dailyDate(), scansUsed: 4, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 }), baos_privacy_ok_v1: "1" });
  await setFailReads(true);
  await reenter();
  if ((await state()).privacy) await tap("privacy-ok", true);
  for (let i = 0; i < 5; i++) {
    if ((await state()).screen !== "scan") {
      if ((await state()).screen !== "home") await tap("home");
      await tap("scan");
    }
    if ((await state()).screen !== "scan") break;
    await setPlan({ kind: "scene", scene: "unknown", delay: 60 });
    await tap("camera");
    await waitScreen("unknown");
    if ((await state()).screen === "unknown") await tap("home");
  }
  await setFailReads(false);
  await page.evaluate(() => window.__BAOS_GAME__.render());
  await sleep(200);
  s = await state();
  const mergedUsed = JSON.parse(s.store.baos_daily_v1).scansUsed;
  check("读取失败期间多用次数：恢复合并后已用次数超过上限（记录实际值）", mergedUsed > 5, { mergedUsed });
  check("恢复合并后：首页剩余显示 0，不为负数", s.remaining === 0 && s.texts.some((t) => t === "今日剩余扫描 0 / 5+广告"), { remaining: s.remaining, texts: s.texts.filter((t) => /剩余/.test(t)) });
  await shot("18-merged-over-limit-home");
  await tap("scan");
  s = await state();
  check("恢复合并后：再点扫描不会进入扫描页，提示广告结果或上限", s.screen === "home" && !!s.dialog, { screen: s.screen, dialog: s.dialog });
  await closeDialog();

  // ================= 6. 读取恢复后提示条 / 隐私说明自动消失（不替用户点击或重绘） =================
  // 观察画布上最后一次绘制的文字（__fills 在每次 render 开始时清空），以及最后一次绘制的提示条矩形。
  const drawn = () =>
    page.evaluate(() => {
      const g = window.__BAOS_GAME__;
      const fills = (window.__fills || []).slice();
      return {
        fills,
        noticeDrawn: !!g.storageNoticeRect,
        notice: g.storageNoticeRect ? g.storageNoticeRect.lines.join("") : null,
        privacyDrawn: fills.includes("隐私说明"),
        readFailDrawn: fills.some((t) => /存储读取失败/.test(t)),
        store: window.wx.__dump(),
        screen: g.screen.id,
      };
    });
  const waitUntil = async (fn, timeout = 4000) => {
    const t0 = Date.now();
    let d = await fn();
    while (Date.now() - t0 < timeout) {
      if (d.ok) return d;
      await sleep(100);
      d = await fn();
    }
    return d;
  };

  // 6a. 启动时读取失败：隐私说明和提示条都在；恢复后不操作，二者应自动消失
  await freshBoot({ ...savedStore, baos_privacy_ok_v1: "1" });
  await setFailReads(true);
  await reenter();
  let d = await drawn();
  check("自动消失 1：启动读取失败时，画布上显示隐私说明和「存储读取失败」提示条", d.privacyDrawn && d.readFailDrawn && d.noticeDrawn, d);
  await shot("19-auto-startup-read-fail");
  await setFailReads(false);
  d = await waitUntil(async () => { const x = await drawn(); x.ok = !x.noticeDrawn && !x.readFailDrawn && !x.privacyDrawn; return x; });
  check("自动消失 1：读取恢复后不点击、不主动重绘，提示条自动从画布上消失", !d.noticeDrawn && !d.readFailDrawn, d);
  check("自动消失 1：读取恢复后不点击、不主动重绘，已同意过的隐私说明自动消失", !d.privacyDrawn, d);
  check("自动消失 1：恢复后原来保存的次数和百宝册没有被覆盖", JSON.parse(d.store.baos_daily_v1).scansUsed === 2 && JSON.parse(d.store.baos_album_v1)["niu-ma"].count === 2 && d.store.baos_privacy_ok_v1 === "1", d.store);
  await shot("20-auto-startup-recovered");

  // 6b. 已读到过数据，之后读取失败，写入没抛错但回读失败；恢复后提示条应自动消失
  await freshBoot({ ...savedStore, baos_privacy_ok_v1: "1" });
  await setFailReads(true);
  await tap("scan");
  await setPlan({ kind: "scene", scene: "unknown", delay: 80 });
  await tap("pick-album");
  await waitScreen("unknown");
  await tap("home");
  d = await drawn();
  const stB = await page.evaluate(() => window.__BAOS_GAME__.services.storage.getStatus());
  check("自动消失 2：已读到过数据后读取失败并写入（回读失败），画布上提示「存储读取失败」，有待确认的 key", d.readFailDrawn && /读取失败/.test(d.notice || "") && stB.pendingKeys.length > 0 && !stB.writeFailed, { notice: d.notice, status: stB });
  await shot("21-auto-readback-fail-notice");
  await setFailReads(false);
  d = await waitUntil(async () => { const x = await drawn(); x.ok = !x.noticeDrawn && !x.readFailDrawn; return x; });
  const stB2 = await page.evaluate(() => window.__BAOS_GAME__.services.storage.getStatus());
  check("自动消失 2：读取恢复后不点击、不主动重绘，提示条自动从画布上消失", !d.noticeDrawn && !d.readFailDrawn, { ...d, status: stB2 });
  check("自动消失 2：读取恢复后待确认的 key 已重新确认", stB2.pendingKeys.length === 0 && !stB2.degraded, stB2);
  check("自动消失 2：读取失败期间的扣次已保存（已用 3）", JSON.parse(d.store.baos_daily_v1).scansUsed === 3 && JSON.parse(d.store.baos_album_v1)["niu-ma"].count === 2, d.store);
  await shot("22-auto-readback-recovered");

  check("验证期间无页面异常", pageErrors.length === 0, pageErrors);
} catch (e) {
  check("验证脚本执行", false, String((e && e.stack) || e));
} finally {
  try { fs.unlinkSync(htmlPath); } catch {}
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(outDir, "phase6-results.json"), JSON.stringify({ results, shots }, null, 2));
console.log(`\nPhase 6 验证：${results.length - failed.length} 项通过，${failed.length} 项失败`);
process.exit(failed.length ? 1 : 0);
