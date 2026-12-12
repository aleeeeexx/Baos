#!/usr/bin/env node
/**
 * Phase 5 本地验证：在模拟微信小游戏环境（wx、canvas）中启动 minigame/game.js，检查
 * - 重新进入游戏后百宝册和当日次数仍在（模拟 wx 存储放在浏览器 localStorage，刷新页面 = 重新进入游戏）
 * - 跨北京时间日期后每日次数重置（注入可控时间），百宝册保留；回到前台（wx.onShow）后首页刷新次数
 * - 次数上限与浏览器版 game/src/logic/daily.ts 一致
 * - wx 存储写入失败：本次运行扣次 / 收录不丢，界面顶部显示提示条（不静默）
 * - 本周限定入口显示本周限定宝贝和倒计时（本地排期）；分享与激励视频走模拟的微信接口（完整看完才发奖励）
 * - 主包体积 < 4MB
 *
 * 用法：node minigame/tools/verify-phase5.mjs [截图输出目录]
 * 默认输出：/workspace/baos-minigame-preview/phase5-*.png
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
    createCanvas: function () { created++; if (created === 1) return main; var off = document.createElement("canvas"); off.toTempFilePath = function (opts) { setTimeout(function () { if (opts.success) opts.success({ tempFilePath: "wxfile://tmp/baos-share.png" }); }, 10); }; return off; },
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
    getStorageSync: function (k) { var v = localStorage.getItem(P + k); return v === null ? "" : v; },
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
  main.style.width = "${size.width}px";
  main.style.height = "${size.height}px";
})();
</script>
<script>
${gameSrc.replace(/<\/script/gi, "<\\/script")}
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
const htmlPath = path.join(outDir, ".adapter-phase5.html");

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
  const p = path.join(outDir, `phase5-${name}.png`);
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

try {
  // ================= 1. 重新进入游戏 =================
  await freshBoot({});
  let s = await state();
  check("首次进入显示隐私提示", s.privacy);
  await tap("privacy-ok", true);
  s = await scanAndCatch("subway");
  const caught = s.encounter;
  await forceSameCreature(caught.id, "subway");
  s = await scanAndCatch("subway");
  check("同一只收录两次，count = 2", s.encounter.id === caught.id && s.album[caught.id].count === 2, { id: s.encounter.id, album: s.album });
  await tap("home");
  await tap("scan");
  await setPlan({ kind: "fail", delay: 100 });
  await tap("camera");
  await waitScreen("error");
  await tap("retry");
  await setPlan({ kind: "scene", scene: "unknown", delay: 100 });
  await tap("camera");
  await waitScreen("unknown");
  await tap("home");
  s = await state();
  const beforeAlbum = s.album;
  check("进入前：已用 3 次（2 次成功 + 1 次 unknown），剩余 2", s.daily.scansUsed === 3 && s.remaining === 2, { daily: s.daily, remaining: s.remaining });
  check("进入前：数据已写入模拟 wx 存储", !!s.store.baos_album_v1 && !!s.store.baos_daily_v1, s.store);
  check("存储正常时没有存储异常提示条", !s.storageStatus.degraded && !s.texts.some((t) => /存储/.test(t)), s.storageStatus);
  await shot("01-before-reenter-home");

  await reenter();
  s = await state();
  check("重新进入游戏：停在首页，不再显示隐私提示", s.screen === "home" && !s.privacy, { screen: s.screen, privacy: s.privacy });
  check("重新进入游戏：当日次数仍在（剩余 2）", s.remaining === 2 && s.daily.scansUsed === 3 && s.texts.some((t) => t === "今日剩余扫描 2 / 5+广告"), { remaining: s.remaining, daily: s.daily, texts: s.texts.filter((t) => /剩余/.test(t)) });
  check("重新进入游戏：首页百宝册进度仍为 1 / 21", s.buttons.some((b) => b.id === "album" && /1 \/ 21/.test(b.label)), s.buttons.map((b) => b.label));
  await shot("02-after-reenter-home");
  await tap("album");
  s = await state();
  check("重新进入游戏：百宝册内容仍在（同一只 count 2）", JSON.stringify(s.album) === JSON.stringify(beforeAlbum) && s.album[caught.id].count === 2, s.album);
  await shot("03-after-reenter-album");
  await reenter();
  s = await state();
  check("再次重新进入：次数和百宝册仍在", s.remaining === 2 && s.album[caught.id] && s.album[caught.id].count === 2, { remaining: s.remaining, album: s.album });

  // ================= 2. 跨北京时间日期 =================
  const bj = (y, m, d, hh, mm) => Date.UTC(y, m - 1, d, hh - 8, mm);
  await freshBoot({ baos_privacy_ok_v1: "1" }, { nowMs: bj(2026, 12, 11, 23, 30) });
  await scanAndCatch("office");
  await tap("home");
  s = await state();
  check("北京时间 12-11 23:30：扫描一次后剩余 4", s.remaining === 4 && s.daily.date === "2026-12-11", { remaining: s.remaining, daily: s.daily });
  await reenter();
  s = await state();
  check("北京时间 12-11 当天重新进入：次数仍为剩余 4", s.remaining === 4 && s.daily.date === "2026-12-11", { remaining: s.remaining, daily: s.daily });

  await setNow(bj(2026, 12, 12, 0, 5));
  await page.evaluate(() => window.wx.__show());
  await sleep(100);
  s = await state();
  check("跨北京时间 0 点后回到前台（wx.onShow）：首页次数重置为 5", s.remaining === 5 && s.daily.date === "2026-12-12" && s.texts.some((t) => t === "今日剩余扫描 5 / 5+广告"), { remaining: s.remaining, daily: s.daily });
  await shot("04-after-date-change-onshow");

  await freshBoot({ baos_privacy_ok_v1: "1" }, { nowMs: bj(2026, 12, 11, 22, 0) });
  await scanAndCatch("office");
  await tap("home");
  s = await state();
  const albumBefore = s.album;
  await setNow(bj(2026, 12, 12, 8, 0));
  await reenter();
  s = await state();
  check("跨北京时间日期后重新进入：每日次数重置为 5", s.remaining === 5 && s.daily.date === "2026-12-12" && s.daily.scansUsed === 0, { remaining: s.remaining, daily: s.daily });
  check("跨北京时间日期后重新进入：百宝册保留", Object.keys(albumBefore).length === 1 && JSON.stringify(s.album) === JSON.stringify(albumBefore), { before: albumBefore, after: s.album });
  await shot("05-next-day-reenter");

  // 北京时间 12-12 07:00（UTC 12-11 23:00）→ 北京时间 12-12 09:00：UTC 已跨日但北京时间同一天
  await freshBoot({ baos_privacy_ok_v1: "1" }, { nowMs: bj(2026, 12, 12, 7, 0) });
  await scanAndCatch("street");
  await tap("home");
  await setNow(bj(2026, 12, 12, 9, 0));
  await reenter();
  s = await state();
  check("同一北京日期内重新进入（即使 UTC 已跨日）不重置", s.remaining === 4 && s.daily.date === "2026-12-12", { remaining: s.remaining, daily: s.daily });

  // ================= 3. 次数上限与浏览器版一致 =================
  const browserSrc = fs.readFileSync(path.join(REPO, "game/src/logic/daily.ts"), "utf8");
  const bc = {};
  for (const n of ["FREE_SCANS", "AD_SCANS_CAP", "FREE_RETRY", "AD_RETRY_CAP"]) bc[n] = Number(new RegExp("const\\s+" + n + "\\s*=\\s*(\\d+)").exec(browserSrc)[1]);
  const mc = require(path.join(MINIGAME, "src/logic/daily.js")).DAILY_LIMITS;
  check("免费扫描次数、广告加次上限、免费再试、广告再试上限与浏览器版一致", mc.FREE_SCANS === bc.FREE_SCANS && mc.AD_SCANS_CAP === bc.AD_SCANS_CAP && mc.FREE_RETRY === bc.FREE_RETRY && mc.AD_RETRY_CAP === bc.AD_RETRY_CAP, { browser: bc, minigame: mc });

  await freshBoot({ baos_privacy_ok_v1: "1" });
  for (let i = 0; i < bc.FREE_SCANS; i++) {
    await tap("scan");
    await setPlan({ kind: "scene", scene: "unknown", delay: 80 });
    await tap("camera");
    await waitScreen("unknown");
    await tap("home");
  }
  s = await state();
  check(`免费 ${bc.FREE_SCANS} 次用完后剩余 0，首页按钮变为「看视频 +1 次」`, s.remaining === 0 && s.buttons.some((b) => b.id === "scan" && b.label === "看视频 +1 次"), { remaining: s.remaining, buttons: s.buttons.map((b) => b.label) });
  let granted = 0;
  let grantOk = true;
  for (let i = 0; i < bc.AD_SCANS_CAP; i++) {
    await tap("scan");
    await sleep(120);
    s = await state();
    if (s.dialog && /已获得 \+1 次扫描/.test(s.dialog)) granted++;
    await closeDialog();
    if (s.remaining !== 1) grantOk = false;
    await tap("scan");
    await setPlan({ kind: "scene", scene: "unknown", delay: 80 });
    await tap("camera");
    await waitScreen("unknown");
    await tap("home");
  }
  check(`广告加次每次 +1，共可加 ${bc.AD_SCANS_CAP} 次（完整看完才发放）`, granted === bc.AD_SCANS_CAP && grantOk, { granted });
  await tap("scan");
  s = await state();
  check(`广告加次达到上限 ${bc.AD_SCANS_CAP} 次后再点提示已达上限`, !!s.dialog && /已达上限/.test(s.dialog) && s.remaining === 0, { dialog: s.dialog });
  await closeDialog();

  await freshBoot({ baos_privacy_ok_v1: "1" });
  await tap("scan");
  await setPlan({ kind: "scene", scene: "home", delay: 100 });
  await tap("pick-album");
  await waitScreen("encounter");
  await tap("catch");
  await stopCatchWhen(false);
  await waitScreen("flee");
  const retryLabels = [];
  for (let i = 0; i < bc.FREE_RETRY + bc.AD_RETRY_CAP + 1; i++) {
    s = await state();
    const b = s.buttons.find((x) => x.id === "retry");
    retryLabels.push(b.label + (b.disabled ? "（不可点）" : ""));
    if (b.disabled) break;
    await tap("retry");
    await sleep(120);
    if ((await state()).dialog) await closeDialog();
    if ((await state()).screen !== "catch") break;
    await stopCatchWhen(false);
    await waitScreen("flee");
  }
  const freeCount = retryLabels.filter((l) => l === "再试一次（今日免费）").length;
  const adCount = retryLabels.filter((l) => l === "看视频再试").length;
  check(`逃走后再试：免费 ${bc.FREE_RETRY} 次、看视频再试 ${bc.AD_RETRY_CAP} 次，之后「今日再试已用完」`, freeCount === bc.FREE_RETRY && adCount === bc.AD_RETRY_CAP && /今日再试已用完/.test(retryLabels[retryLabels.length - 1]), retryLabels);
  await reenter();
  await tap("scan");
  await setPlan({ kind: "scene", scene: "home", delay: 100 });
  await tap("pick-album");
  await waitScreen("encounter");
  await tap("catch");
  await stopCatchWhen(false);
  s = await waitScreen("flee");
  check("重新进入后，当日再试用完的状态仍在", s.buttons.some((b) => b.id === "retry" && /今日再试已用完/.test(b.label) && b.disabled), s.buttons.map((b) => b.label));

  // ================= 4. 写入失败 =================
  await freshBoot({ baos_privacy_ok_v1: "1" });
  await page.evaluate(() => localStorage.setItem("__failWrites", "1"));
  s = await scanAndCatch("subway");
  const caught3 = s.encounter;
  check("写入失败时：收录仍写入本次运行的百宝册", s.album[caught3.id] && s.album[caught3.id].count === 1, s.album);
  check("写入失败时：界面显示存储异常提示条（不静默）", s.storageStatus.degraded && s.texts.some((t) => /存储写入失败/.test(t)), { status: s.storageStatus, texts: s.texts });
  check("写入失败时：模拟 wx 存储中确实没有写入百宝册", !s.store.baos_album_v1, s.store);
  await shot("06-storage-write-failed-success");
  await tap("home");
  s = await state();
  check("写入失败时：首页剩余次数为扣次后的 4，不读回旧值", s.remaining === 4 && s.texts.some((t) => t === "今日剩余扫描 4 / 5+广告"), { remaining: s.remaining });
  check("写入失败时：首页百宝册进度 1 / 21", s.buttons.some((b) => b.id === "album" && /1 \/ 21/.test(b.label)), s.buttons.map((b) => b.label));
  await shot("07-storage-write-failed-home");
  await forceSameCreature(caught3.id, "subway");
  s = await scanAndCatch("subway");
  check("写入失败时：重复收录计数继续累加（count 2），剩余次数 3", s.encounter.id === caught3.id && s.album[caught3.id].count === 2 && s.remaining === 3, { album: s.album, remaining: s.remaining });

  await page.evaluate(() => localStorage.removeItem("__failWrites"));
  await tap("again");
  await setPlan({ kind: "scene", scene: "unknown", delay: 80 });
  await tap("camera");
  await waitScreen("unknown");
  await tap("home");
  s = await state();
  check("存储恢复后再次写入成功：提示条消失，之前失败的百宝册补写回 wx 存储", !s.storageStatus.degraded && !s.texts.some((t) => /存储写入失败/.test(t)) && !!s.store.baos_album_v1 && JSON.parse(s.store.baos_album_v1)[caught3.id].count === 2, { status: s.storageStatus, store: s.store });
  await reenter();
  s = await state();
  check("存储恢复并补写后重新进入：百宝册和次数仍在（剩余 2）", s.album[caught3.id] && s.album[caught3.id].count === 2 && s.remaining === 2, { album: s.album, remaining: s.remaining });

  // ================= 5. 分享 / 广告 / 本周限定 =================
  await freshBoot({ baos_privacy_ok_v1: "1" });
  s = await state();
  check("首页「本周限定」入口显示本周限定宝贝和倒计时，不再标注占位", s.buttons.some((b) => b.id === "limited" && /本周限定 · /.test(b.label) && /还剩 /.test(b.label) && !/占位/.test(b.label)), s.buttons.map((b) => b.label));
  check("首页底部注明云开发占位与广告位提示", s.texts.some((t) => /云开发仍为占位/.test(t) && /广告/.test(t)), s.texts);
  check("启动时启用分享菜单", s.shareMenuCalls.length >= 1, s.shareMenuCalls);
  await tap("limited");
  s = await state();
  check("点击本周限定进入本周限定页，显示倒计时（不再是占位弹窗）", !s.dialog && s.screen === "limited" && s.texts.some((t) => /^距下次更新还剩 /.test(t)), { screen: s.screen, dialog: s.dialog, texts: s.texts });
  await shot("08-limited");
  await tap("back");
  s = await scanAndCatch("subway");
  check("收录成功页「晒一下」不再标注占位", s.buttons.some((b) => b.id === "share" && b.label === "晒一下"), s.buttons.map((b) => b.label));
  await tap("share");
  s = await state();
  check("晒一下进入晒一下页", s.screen === "share" && s.shareCalls.length === 0);
  await tap("share-send");
  s = await state();
  check("晒一下调用 wx.shareAppMessage，文案含场景稀有度角色名", !s.dialog && s.shareCalls.length >= 1 && /抓到了/.test(s.shareCalls[0].title), { shareCalls: s.shareCalls, dialog: s.dialog });
  await shot("09-share-real");
  await tap("back");
  await tap("album");
  for (const sr of creatureData.SERIES_ORDER) {
    await tap("tab:" + sr);
    if ((await state()).buttons.some((b) => b.id.startsWith("cell:"))) break;
  }
  const cellId = (await state()).buttons.find((b) => b.id.startsWith("cell:")).id;
  await tap(cellId);
  s = await state();
  check("详情页「晒一下」不再标注占位", s.screen === "detail" && s.buttons.some((b) => b.id === "share" && b.label === "晒一下"), { screen: s.screen, buttons: s.buttons.map((b) => b.label) });

  const runtimeJs = [];
  const walkRt = (d) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) { if (!/\/(tests|tools)$/.test(p)) walkRt(p); } else if (/\.js$/.test(p) && !/\/(tests|tools)\//.test(p)) runtimeJs.push(p); } };
  walkRt(MINIGAME);
  const claims = [];
  for (const f of runtimeJs) {
    const txt = fs.readFileSync(f, "utf8");
    for (const kw of ["shareAppMessage", "createRewardedVideoAd", "onShareAppMessage", "showShareMenu"]) if (txt.includes(kw)) claims.push([path.relative(MINIGAME, f), kw]);
  }
  check("小游戏运行时代码已接入微信分享 / 激励视频接口", claims.length >= 4, claims);

  // ================= 6. 主包体积 =================
  const all = dirSize(MINIGAME);
  const runtime = dirSize(MINIGAME, (p) => !/\/(tests|tools)\//.test(p));
  const LIMIT = 4 * 1024 * 1024;
  check("主包体积（minigame/ 全部文件）< 4MB", all.total < LIMIT, { bytes: all.total, KB: (all.total / 1024).toFixed(1), files: all.files.length });
  check("主包体积（不含 tests/ 与 tools/ 的运行文件）< 4MB", runtime.total < LIMIT, { bytes: runtime.total, KB: (runtime.total / 1024).toFixed(1), files: runtime.files.length });
  console.log("体积明细：");
  for (const [f, n] of all.files.sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(8)}  ${f}`);

  check("验证期间无页面异常", pageErrors.length === 0, pageErrors);
} catch (e) {
  check("验证脚本执行", false, String((e && e.stack) || e));
} finally {
  try { fs.unlinkSync(htmlPath); } catch {}
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(outDir, "phase5-results.json"), JSON.stringify({ results, shots }, null, 2));
console.log(`\nPhase 5 验证：${results.length - failed.length} 项通过，${failed.length} 项失败`);
process.exit(failed.length ? 1 : 0);
