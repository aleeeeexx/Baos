#!/usr/bin/env node
/**
 * 本周限定（F10）本地验证：在无头浏览器里用模拟微信小游戏环境（wx、canvas）启动 minigame/game.js，注入可控时间，检查
 * - 首页「本周限定」入口显示本周限定宝贝和到下周一 0 点（北京时间）的倒计时
 * - 点击入口进入「本周限定」页，显示本周限定宝贝、本周日期范围、倒计时；可去百宝册「每周限定」分区；返回首页
 * - 北京时间周日 23:59 与周一 0 点前后切换周，倒计时重置
 * - 停在首页时不操作，跨过周一 0 点后入口自动刷新
 * - 小屏（iPhone SE 尺寸）首页入口
 * 并导出预览 weekly-*.png。
 *
 * 用法：node minigame/tools/verify-weekly.mjs [输出目录]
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
      var defaults = { subway: "diaohuan-hou", office: "niu-ma", home: "shafa-tudou-mao", street: "lukou-ge" };
      var creatureId = plan.scene === "unknown" ? null : window.__nextCreatureId || defaults[plan.scene];
      window.__nextCreatureId = undefined;
      return new Promise(function (resolve) {
        setTimeout(function () {
          if (plan.kind === "fail") { resolve({ ok: false, reason: plan.reason || "network", message: plan.message || "网络连接失败" }); return; }
          var result = { scene: plan.scene, creatureId: creatureId, reason: "模拟选角", confidence: 0.9, objects: plan.objects || [] };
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
  console.log("[" + (ok ? "PASS" : "FAIL") + "] " + name + (detail !== undefined ? "  " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
let pageErrors = [];
let curSize = SIZE;
const htmlPath = path.join(outDir, ".adapter-weekly.html");

async function newPage() {
  if (page) await page.close();
  page = await browser.newPage();
  pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("console", (m) => { if (m.type() === "error") pageErrors.push("console: " + m.text()); });
  await page.setViewport({ width: curSize.width, height: curSize.height, deviceScaleFactor: 1 });
}

async function freshBoot(nowMs, size = SIZE) {
  curSize = size;
  await newPage();
  fs.writeFileSync(htmlPath, adapterHtml(size));
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  await page.evaluate((nowMs) => {
    localStorage.clear();
    localStorage.setItem("wxstore:baos_privacy_ok_v2", "1");
    localStorage.setItem("__nowMs", String(nowMs));
  }, nowMs);
  await page.reload({ waitUntil: "load" });
  await sleep(400);
}

const state = () =>
  page.evaluate(() => {
    const g = window.__BAOS_GAME__;
    const lb = g.buttons.find((b) => b.id === "limited");
    return {
      screen: g.screen.id,
      series: g.screen.series || null,
      buttons: g.buttons.map((b) => ({ id: b.id, label: b.label })),
      limitedLabel: lb ? lb.label : null,
      texts: g.texts.slice(),
      fills: (window.__fills || []).slice(),
      dialog: g.dialog ? g.dialog.message : null,
      weeklyEntry: g.weeklyEntry || null,
      weeklyPage: g.weeklyPage || null,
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


const setNow = (ms) => page.evaluate((ms) => { localStorage.setItem("__nowMs", String(ms)); }, ms);
const bj = (y, m, d, hh = 0, mm = 0, ss = 0, ms = 0) => Date.UTC(y, m - 1, d, hh - 8, mm, ss, ms);

try {
  // 1. 周六下午
  await freshBoot(bj(2026, 12, 12, 15, 0));
  let s = await state();
  check("首页入口显示本周限定宝贝和倒计时", s.limitedLabel === "本周限定 · 圣诞牛马 / 还剩 1 天 9 小时", s.limitedLabel);
  check("首页入口不再标注占位", !!s.limitedLabel && !/占位/.test(s.limitedLabel), s.limitedLabel);
  await shot("weekly-01-home-saturday");

  await tap("limited");
  s = await state();
  check("点击入口进入本周限定页，不再弹占位说明", s.screen === "limited" && !s.dialog, { screen: s.screen, dialog: s.dialog });
  check("本周限定页显示宝贝、本周日期范围和倒计时", ["圣诞牛马", "本周 12 月 7 日 – 12 月 13 日", "距下次更新还剩 1 天 9 小时"].every((t) => s.texts.includes(t)), s.texts);
  check("本周限定页不声称已接通云端配置", !s.texts.some((t) => /云端已|云配置已/.test(t)), s.texts);
  await shot("weekly-02-limited-page");

  await tap("limited-album");
  s = await state();
  check("本周限定页可进入百宝册「每周限定」分区", s.screen === "album" && s.series === "每周限定", { screen: s.screen, series: s.series });
  await shot("weekly-03-album-limited-series");
  await tap("back");
  s = await state();
  check("百宝册返回首页", s.screen === "home");
  await tap("limited");
  await tap("back");
  s = await state();
  check("本周限定页「← 首页」返回首页", s.screen === "home");

  // 2. 周日 23:59:59 与周一 0 点
  await freshBoot(bj(2026, 12, 13, 23, 59, 59));
  s = await state();
  check("周日 23:59:59：仍是 12 月 7 日那一周，倒计时不到 1 分钟", s.weeklyEntry && s.weeklyEntry.weekKey === "2026-12-07" && s.limitedLabel === "本周限定 · 圣诞牛马 / 还剩 不到 1 分钟", s.limitedLabel);
  await shot("weekly-04-home-sunday-2359");
  await setNow(bj(2026, 12, 14));
  await page.evaluate(() => window.__BAOS_GAME__.render());
  s = await state();
  check("周一 0 点：切换到 12 月 14 日那一周，倒计时重置为 7 天", s.weeklyEntry && s.weeklyEntry.weekKey === "2026-12-14" && s.limitedLabel === "本周限定 · 圣诞牛马 / 还剩 7 天 0 小时", { entry: s.weeklyEntry, label: s.limitedLabel });
  await shot("weekly-05-home-monday-0000");
  await tap("limited");
  s = await state();
  check("周一 0 点：本周限定页显示新一周 12 月 14 日 – 12 月 20 日", s.weeklyPage && s.weeklyPage.weekKey === "2026-12-14" && s.texts.includes("本周 12 月 14 日 – 12 月 20 日"), s.texts);
  await shot("weekly-06-limited-page-monday");

  // 3. 停在首页不操作，跨过周一 0 点后自动刷新
  await freshBoot(bj(2026, 12, 13, 23, 59, 50));
  s = await state();
  const before = s.weeklyEntry && s.weeklyEntry.weekKey;
  await setNow(bj(2026, 12, 14, 0, 0, 5));
  await sleep(31000);
  s = await state();
  check("停在首页不操作：跨过周一 0 点后入口自动切换到新一周", before === "2026-12-07" && s.weeklyEntry && s.weeklyEntry.weekKey === "2026-12-14" && /7 天 0 小时|6 天 23 小时/.test(s.limitedLabel), { before, after: s.weeklyEntry, label: s.limitedLabel });

  // 4. 小屏
  await freshBoot(bj(2026, 12, 12, 15, 0), { width: 375, height: 667, dpr: 2, safeTop: 20, safeBottom: 0 });
  s = await state();
  check("小屏首页入口显示本周限定宝贝和倒计时", s.limitedLabel === "本周限定 · 圣诞牛马 / 还剩 1 天 9 小时", s.limitedLabel);
  await shot("weekly-07-home-small");
  await tap("limited");
  s = await state();
  check("小屏本周限定页显示宝贝和倒计时", s.screen === "limited" && s.texts.includes("圣诞牛马"), s.texts);
  await shot("weekly-08-limited-page-small");

  check("验证期间无页面异常", pageErrors.length === 0, pageErrors);
} catch (e) {
  check("验证脚本执行", false, String((e && e.stack) || e));
} finally {
  try { fs.unlinkSync(htmlPath); } catch {}
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(outDir, "weekly-results.json"), JSON.stringify({ results, shots }, null, 2));
console.log("\n本周限定验证：" + (results.length - failed.length) + " 项通过，" + failed.length + " 项失败");
process.exit(failed.length ? 1 : 0);
