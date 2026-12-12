#!/usr/bin/env node
/**
 * 「晒一下」分享图本地验证：在无头浏览器里用模拟微信小游戏环境（wx、canvas）启动 minigame/game.js，检查
 * - 结算页 / 详情页「晒一下」进入晒一下页，生成分享图（形象、捕捉环境、文案、小游戏码占位）
 * - 识别出的环境名（如「办公室工位」）用于分享文案；旧场景键仍显示地铁/办公室/家/马路
 * - 「发给好友/群」调用 wx.shareAppMessage 并带上分享图 imageUrl；分享图导出失败时明确提示只带了文字
 * - 「保存图片到相册」成功、失败、拒绝权限、接口不存在时的提示
 * - 返回按钮回到来源页面
 * 并导出分享图预览 share-card-*.png。
 *
 * 用法：node minigame/tools/verify-share-card.mjs [输出目录]
 * 默认输出：/workspace/baos-minigame-preview/
 * 未在微信开发者工具或真机中实测。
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
  var mainCanvasRef = main;
  var P = "wxstore:";
  window.canvas = main;
  window.wx = {
    createCanvas: function () {
      created++;
      if (created === 1) return main;
      var c = document.createElement("canvas");
      // 模拟导出方式：__exportMode = "temp"（默认，模拟 canvas.toTempFilePath）| "fail" | "none"（没有临时文件接口，退回 toDataURL）
      if ((window.__exportMode || "temp") !== "none") {
        c.toTempFilePath = function (opts) {
          var mode = window.__exportMode || "temp";
          setTimeout(function () {
            if (mode === "fail") { if (opts.fail) opts.fail({ errMsg: "toTempFilePath:fail" }); return; }
            window.__tempSeq = (window.__tempSeq || 0) + 1;
            var p = "wxfile://tmp/baos-share-" + window.__tempSeq + ".png";
            window.__tempFiles = window.__tempFiles || {};
            window.__tempFiles[p] = c.toDataURL("image/png");
            if (opts.success) opts.success({ tempFilePath: p });
          }, 10);
        };
      }
      return c;
    },
    // 保存相册：__saveMode = "ok" | "fail" | "deny"
    saveImageToPhotosAlbum: function (opts) {
      var mode = window.__saveMode || "ok";
      window.__saveCalls = window.__saveCalls || [];
      window.__saveCalls.push(opts.filePath);
      setTimeout(function () {
        if (mode === "ok") opts.success && opts.success({ errMsg: "saveImageToPhotosAlbum:ok" });
        else if (mode === "deny") opts.fail && opts.fail({ errMsg: "saveImageToPhotosAlbum:fail auth deny" });
        else opts.fail && opts.fail({ errMsg: "saveImageToPhotosAlbum:fail system error" });
      }, 10);
    },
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
          var result = { scene: plan.scene, confidence: 0.9, objects: plan.objects || [] };
          if (plan.environment) { result.environment = plan.environment; result.tags = plan.tags || []; }
          resolve({ ok: true, result: result });
        }, plan.delay == null ? 200 : plan.delay);
      });
    },
    picker: function (source, done) { done({ mock: true, source: source }); }
  };
  var proto = CanvasRenderingContext2D.prototype;
  var origFill = proto.fillText;
  window.__fills = [];
  proto.fillText = function (t) {
    window.__fills.push(String(t));
    if (this.canvas !== mainCanvasRef) { window.__cardTexts = window.__cardTexts || []; window.__cardTexts.push(String(t)); }
    return origFill.apply(this, arguments);
  };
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
const htmlPath = path.join(outDir, ".adapter-share-card.html");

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
      saveCalls: window.__saveCalls ? window.__saveCalls.slice() : [],
      cardTexts: window.__cardTexts ? window.__cardTexts.slice() : [],
      tempFiles: window.__tempFiles || {},
      from: g.screen.from ? g.screen.from.id : null,
      card: g.shareCard ? { status: g.shareCard.status, path: g.shareCard.path || null, dataUrl: !!g.shareCard.dataUrl, content: g.shareCard.content || null, reason: g.shareCard.reason || null, size: g.shareCard.canvas ? [g.shareCard.canvas.width, g.shareCard.canvas.height] : null } : null,
      timeline: typeof window.__onShareTimeline === "function" ? window.__onShareTimeline() : null,
      menuShare: typeof window.__onShareAppMessage === "function" ? window.__onShareAppMessage() : null,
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
  const p = path.join(outDir, `${name}.png`);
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


async function waitCard(timeout = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await state();
    if (s.screen === "share" && s.card && s.card.status !== "pending") return s;
    await sleep(40);
  }
  return state();
}

async function saveCardPng(name) {
  const dataUrl = await page.evaluate(() => {
    const c = window.__BAOS_GAME__.shareCard;
    return c && c.canvas ? c.canvas.toDataURL("image/png") : null;
  });
  if (!dataUrl) return null;
  const p = path.join(outDir, name + ".png");
  fs.writeFileSync(p, Buffer.from(dataUrl.split(",")[1], "base64"));
  shots.push(p);
  return p;
}

async function bootShare(opts = {}) {
  await freshBoot({ baos_privacy_ok_v1: "1" });
  await page.evaluate((opts) => {
    window.__exportMode = opts.exportMode || "temp";
    window.__saveMode = "ok";
    window.__shareCalls = [];
    window.__saveCalls = [];
    window.__cardTexts = [];
    if (opts.saveMissing) delete window.wx.saveImageToPhotosAlbum;
  }, opts);
}

try {
  // ===== 1. 结算页 → 晒一下（旧场景 subway → 地铁） =====
  await bootShare({});
  let s = await scanAndCatch("subway");
  const caught = { ...s.encounter, rarity: require(path.join(MINIGAME, "src/data/creatures.js")).getCreature(s.encounter.id).rarity };
  check("结算页有「晒一下」", s.buttons.some((b) => b.id === "share" && b.label === "晒一下"), s.buttons.map((b) => b.label));
  await tap("share");
  s = await waitCard();
  check("点「晒一下」进入晒一下页，来源为结算页，此时不直接调起转发", s.screen === "share" && s.from === "success" && s.shareCalls.length === 0, { screen: s.screen, from: s.from, shareCalls: s.shareCalls });
  check("分享图生成并导出成功，尺寸 750×1200", s.card && s.card.status === "ready" && JSON.stringify(s.card.size) === "[750,1200]" && !!s.card.path && !s.card.dataUrl, s.card);
  const expectCaption = "我在地铁抓到了 " + caught.rarity + " " + caught.name + "！";
  check("分享图文案为「" + expectCaption + "」", s.card && s.card.content && s.card.content.caption === expectCaption, s.card && s.card.content);
  check("分享图画了捕捉环境、稀有度、名字", ["捕捉环境：地铁", caught.rarity, caught.name].every((t) => s.cardTexts.includes(t)), s.cardTexts);
  check("分享图小游戏码位置是明确标注的占位（正式小游戏码尚未生成）", s.cardTexts.includes("小游戏码占位") && s.cardTexts.includes("正式小游戏码尚未生成") && s.card.content.qrDrawn === "placeholder", s.cardTexts);
  check("晒一下页有「发给好友/群」「保存图片到相册」和返回", ["share-send", "share-save", "back"].every((id) => s.buttons.some((b) => b.id === id && !b.disabled)), s.buttons);
  check("晒一下页提示朋友圈需保存图片后自己发", s.texts.join("").includes("朋友圈"), s.texts);
  await shot("share-page-subway");
  const cardPng = await saveCardPng("share-card-subway");
  check("导出分享图预览", !!cardPng && fs.statSync(cardPng).size > 5000, cardPng);

  await tap("share-send");
  s = await state();
  const last = s.shareCalls[s.shareCalls.length - 1];
  check("「发给好友/群」调用 wx.shareAppMessage，title 为分享文案，imageUrl 为导出的分享图", !s.dialog && s.shareCalls.length === 1 && last.title === expectCaption && last.imageUrl === s.card.path && !!s.tempFiles[last.imageUrl], { shareCalls: s.shareCalls, dialog: s.dialog });
  check("晒一下页右上角朋友圈菜单也带上分享图", s.timeline && s.timeline.imageUrl === s.card.path && s.timeline.title === expectCaption, s.timeline);

  await page.evaluate(() => { window.__saveMode = "ok"; });
  await tap("share-save");
  await sleep(150);
  s = await state();
  check("保存到相册成功：调用 wx.saveImageToPhotosAlbum（传入分享图文件），提示已保存", s.saveCalls.length === 1 && s.saveCalls[0] === s.card.path && !!s.dialog && /^已保存到相册/.test(s.dialog), { saveCalls: s.saveCalls, dialog: s.dialog });
  await shot("share-page-save-ok");
  await closeDialog();

  await page.evaluate(() => { window.__saveMode = "fail"; });
  await tap("share-save");
  await sleep(150);
  s = await state();
  check("保存到相册失败：提示保存失败且未保存，不说已保存", !!s.dialog && /保存到相册失败/.test(s.dialog) && /未保存/.test(s.dialog) && !/^已保存/.test(s.dialog), s.dialog);
  await closeDialog();

  await page.evaluate(() => { window.__saveMode = "deny"; });
  await tap("share-save");
  await sleep(150);
  s = await state();
  check("拒绝相册权限：提示没有相册权限且未保存", !!s.dialog && /没有相册权限/.test(s.dialog) && /未保存/.test(s.dialog), s.dialog);
  await closeDialog();

  await tap("back");
  s = await state();
  check("晒一下页返回 → 结算页", s.screen === "success", s.screen);

  // ===== 2. 详情页 → 晒一下 =====
  await tap("album");
  await waitScreen("album");
  let opened = false;
  for (const sr of ["地铁", "办公室", "居家", "马路", "每周限定"]) {
    await tap("tab:" + sr);
    if ((await state()).buttons.some((b) => b.id === "cell:" + caught.id)) { await tap("cell:" + caught.id); opened = true; break; }
  }
  s = await waitScreen("detail");
  check("详情页（已获得）有「晒一下」", opened && s.buttons.some((b) => b.id === "share"), s.buttons.map((b) => b.label));
  await tap("share");
  s = await waitCard();
  check("详情页「晒一下」进入晒一下页，分享图用首次获得环境，文案一致", s.screen === "share" && s.from === "detail" && s.card.status === "ready" && s.card.content.caption === expectCaption, { from: s.from, content: s.card && s.card.content });
  await shot("share-page-detail");
  await tap("back");
  s = await state();
  check("晒一下页返回 → 宝贝详情", s.screen === "detail", s.screen);

  // ===== 3. 识别出的环境名「办公室工位」 =====
  await bootShare({});
  await tap("scan");
  await setPlan({ kind: "scene", scene: "office", environment: "办公室工位", tags: ["办公室", "工位", "电脑"], delay: 100 });
  await tap("pick-album");
  await waitScreen("encounter");
  await tap("catch");
  await stopCatchWhen(true);
  s = await waitScreen("success");
  const envScene = await page.evaluate(() => window.__BAOS_GAME__.screen.encounter.scene);
  await tap("share");
  s = await waitCard();
  check("识别出的环境名用于分享文案", envScene === "办公室工位" && s.card && s.card.content.caption === "我在办公室工位抓到了 " + s.card.content.rarity + " " + s.card.content.name + "！" && s.cardTexts.includes("捕捉环境：办公室工位"), { envScene, content: s.card && s.card.content });
  await saveCardPng("share-card-office-desk");
  await shot("share-page-office-desk");

  // ===== 4. 保存接口不存在；旧场景 home → 家 =====
  await bootShare({ saveMissing: true });
  await scanAndCatch("home");
  await tap("share");
  s = await waitCard();
  check("旧场景 home 显示为「家」", s.card.content.caption.startsWith("我在家抓到了 "), s.card.content.caption);
  await saveCardPng("share-card-home");
  await tap("share-save");
  await sleep(150);
  s = await state();
  check("保存接口不存在：明确提示不支持保存到相册、图片未保存", !!s.dialog && /不支持保存到相册/.test(s.dialog) && /未保存/.test(s.dialog), s.dialog);
  await closeDialog();

  // ===== 5. 分享图导出失败 =====
  await bootShare({ exportMode: "fail" });
  await scanAndCatch("street");
  await tap("share");
  s = await waitCard();
  check("导出失败：分享图状态为失败，页面提示并可重新生成", s.card.status === "failed" && s.texts.join("").includes("分享图导出失败") && s.buttons.some((b) => b.id === "share-retry"), { card: s.card, texts: s.texts, buttons: s.buttons.map((b) => b.id) });
  check("导出失败：保存按钮不可用", s.buttons.some((b) => b.id === "share-save" && b.disabled), s.buttons);
  await shot("share-page-export-failed");
  await tap("share-send");
  s = await state();
  check("导出失败仍可转发文字，但明确提示本次转发没有带分享图，且不引导去点不可用的保存按钮", s.shareCalls.length === 1 && !s.shareCalls[0].imageUrl && !!s.dialog && /未能生成或导出/.test(s.dialog) && !/保存图片到相册/.test(s.dialog), { shareCalls: s.shareCalls, dialog: s.dialog });
  await closeDialog();

  // ===== 6. 没有临时文件接口（浏览器 toDataURL 回退）=====
  await bootShare({ exportMode: "none" });
  await scanAndCatch("subway");
  await tap("share");
  s = await waitCard();
  check("无临时文件接口时退回 data URL 预览", s.card.status === "ready" && s.card.dataUrl, s.card && { status: s.card.status, dataUrl: s.card.dataUrl });
  await tap("share-save");
  await sleep(150);
  s = await state();
  check("只有 data URL 时保存到相册明确提示未保存", !!s.dialog && /未保存/.test(s.dialog) && !/^已保存/.test(s.dialog) && s.saveCalls.length === 0, { dialog: s.dialog, saveCalls: s.saveCalls });
  await closeDialog();

  await tap("share-send");
  await sleep(150);
  s = await state();
  const lastShare = s.shareCalls[s.shareCalls.length - 1];
  check("只有 data URL 时「发给好友/群」不把 data URL 当 imageUrl，只带文字并提示本次转发没有带分享图", s.shareCalls.length === 1 && !!lastShare && !lastShare.imageUrl && !!s.dialog && /只带了文字/.test(s.dialog) && !/保存图片到相册/.test(s.dialog), { shareCalls: s.shareCalls, dialog: s.dialog });
  check("只有 data URL 时右上角转发 / 朋友圈菜单也不带 data URL", !!s.menuShare && !s.menuShare.imageUrl && !!s.timeline && !s.timeline.imageUrl, { menuShare: s.menuShare, timeline: s.timeline });
  await closeDialog();


  // 首次打开时原画仍在加载，返回结算页后才收到图片加载回调。
  await bootShare({});
  const delayed = (await scanAndCatch("subway")).encounter.id;
  await page.evaluate(id => { window.__BAOS_GAME__.images[id].__loaded = false; }, delayed);
  await tap("share");
  s = await state();
  check("原画未加载时等待生成，避免导出问号占位图", s.card?.status === "pending", s.card);
  await tap("back");
  await page.evaluate(id => { window.__BAOS_GAME__.images[id].onload(); }, delayed);
  await tap("share");
  s = await waitCard();
  check("等待原画期间离开，重新进入可以生成完整分享图",
    s.card?.status === "ready" && s.card.content?.artSource === "image", s.card);

  check("验证期间无页面异常", pageErrors.length === 0, pageErrors);
} catch (e) {
  check("验证脚本执行", false, String((e && e.stack) || e));
} finally {
  try { fs.unlinkSync(htmlPath); } catch {}
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(outDir, "share-card-results.json"), JSON.stringify({ results, shots }, null, 2));
console.log("\n晒一下分享图验证：" + (results.length - failed.length) + " 项通过，" + failed.length + " 项失败");
process.exit(failed.length ? 1 : 0);
