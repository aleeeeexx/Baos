#!/usr/bin/env node
/**
 * Phase 3 本地验证：模拟微信小游戏全局对象（wx、canvas），启动 minigame/game.js，
 * 用触摸事件走通主流程和失败路径，并导出关键页面截图（phase3-*.png）。
 *
 * 用法：node minigame/tools/verify-phase3.mjs [截图输出目录]
 * 默认输出：/workspace/baos-minigame-preview/
 *
 * 识别结果通过可注入的模拟识别器控制（__BAOS_OPTIONS__.recognizer）。
 * 依赖：game/node_modules 的 puppeteer-core、esbuild + 本机 google-chrome（无头）。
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
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
const dailyJson = (o) => JSON.stringify(Object.assign({ date: TODAY, scansUsed: 0, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 }, o));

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
  var handlers = { start: [], move: [], end: [], resize: [] };
  var store = Object.assign({}, window.__preset || {});
  window.__store = store;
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

    getStorageSync: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : ""; },
    setStorageSync: function (k, v) { store[k] = String(v); },
    __down: function (x, y) { handlers.start.forEach(function (cb) { cb({ touches: [{ clientX: x, clientY: y }] }); }); },
    __move: function (x, y) { handlers.move.forEach(function (cb) { cb({ touches: [{ clientX: x, clientY: y }] }); }); },
    __up: function (x, y) { handlers.end.forEach(function (cb) { cb({ changedTouches: [{ clientX: x, clientY: y }], touches: [] }); }); }
  };
  // 可注入的模拟识别器：由脚本设置 window.__mockPlan 决定下一次结果
  window.__mockPlan = { kind: "scene", scene: "subway", delay: 400 };
  window.__recognizeCalls = [];
  window.__pickCalls = [];
  window.__BAOS_OPTIONS__ = {
    ads: { adUnitId: "test-rewarded-ad-unit" },
    recognizer: function (photo, source) {
      var plan = Object.assign({}, window.__mockPlan);
      window.__recognizeCalls.push({ source: source, plan: plan });
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          if (plan.kind === "throw") { reject(new Error("mock reject")); return; }
          if (plan.kind === "fail") { resolve({ ok: false, reason: plan.reason || "network", message: plan.message || "网络连接失败" }); return; }
          resolve({ ok: true, result: { scene: plan.scene, confidence: 0.9, objects: plan.objects || [] } });
        }, plan.delay == null ? 400 : plan.delay);
      });
    },
    picker: function (source, done) {
      window.__pickCalls.push(source);
      if (window.__pickCancel) { done(null); return; }
      done({ mock: true, source: source });
    }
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
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"],
});

const results = [];
const shots = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail !== undefined ? "  " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let page;
let pageErrors = [];
async function boot(size = SIZE, initialStore) {
  if (page) await page.close();
  page = await browser.newPage();
  pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("console", (m) => { if (m.type() === "error") pageErrors.push("console: " + m.text()); });
  await page.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 1 });
  const htmlPath = path.join(outDir, ".adapter-phase3.html");
  fs.writeFileSync(htmlPath, adapterHtml(size));
  await page.evaluateOnNewDocument((s) => { window.__preset = s; }, initialStore || {});
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  fs.unlinkSync(htmlPath);
  await sleep(400);
}

const state = () =>
  page.evaluate(() => {
    const g = window.__BAOS_GAME__;
    return {
      screen: g.screen.id,
      series: g.screen.series,
      creatureId: g.screen.creatureId,
      encounter: g.screen.encounter ? { id: g.screen.encounter.creature.id, name: g.screen.encounter.creature.name, rarity: g.screen.encounter.creature.rarity, scene: g.screen.encounter.scene } : null,
      isNew: g.screen.isNew,
      buttons: g.buttons.map((b) => ({ id: b.id, label: b.label, disabled: b.disabled, x: b.x, y: b.y, w: b.w, h: b.h })),
      overlay: g.overlayButtons.map((b) => b.id),
      texts: g.texts.slice(),
      remaining: g.services.remainingScans(),
      album: g.services.album.loadAlbum(),
      daily: g.services.daily.loadDaily(),
      dialog: g.dialog ? g.dialog.message : null,
      privacy: g.privacyVisible(),
      catch: g.catch ? { pos: g.catch.pos, ratio: g.catch.ratio, zoneStart: g.catch.zoneStart, stopped: g.catch.stopped } : null,
      recognizeCalls: window.__recognizeCalls.length,
      pickCalls: window.__pickCalls ? window.__pickCalls.slice() : [],
      shareCalls: window.__shareCalls ? window.__shareCalls.slice() : [],
      shareMenuCalls: window.__shareMenuCalls ? window.__shareMenuCalls.slice() : [],
      adCreates: window.__adCreates ? window.__adCreates.slice() : [],
      errors: window.__errors.slice(),
      scale: g.scale,
      designHeight: g.designHeight,
    };
  });

async function buttonCenter(id, overlay) {
  return page.evaluate((id, overlay) => {
    const g = window.__BAOS_GAME__;
    const list = overlay ? g.overlayButtons : g.buttons;
    const b = list.find((x) => x.id === id);
    if (!b) return null;
    return { x: (b.x + b.w / 2) * g.scale, y: (b.y + b.h / 2) * g.scale };
  }, id, !!overlay);
}

async function tap(id, overlay) {
  const c = await buttonCenter(id, overlay);
  if (!c) throw new Error("找不到按钮 " + id + "，当前页面 " + (await state()).screen);
  await page.evaluate((x, y) => { window.wx.__down(x, y); window.wx.__up(x, y); }, c.x, c.y);
  await sleep(60);
}

async function tapAt(x, y) {
  await page.evaluate((x, y) => { window.wx.__down(x, y); window.wx.__up(x, y); }, x, y);
  await sleep(60);
}

async function shot(name) {
  const p = path.join(outDir, `phase3-${name}.png`);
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

const creatureData = createRequire(path.join(MINIGAME, "package.json"))(path.join(MINIGAME, "src/data/creatures.js"));
const spawnMod = createRequire(path.join(MINIGAME, "package.json"))(path.join(MINIGAME, "src/logic/spawn.js"));

/**
 * 固定随机源，使 spawnCreature 抽到指定角色（不改变抽怪规则，只决定随机数）。
 * spawnCreature 依次取：稀有度（按权重）、该稀有度中的下标（或池中下标）、encounterId。
 */
function rngSequenceFor(creatureId, scene, hasRider) {
  const weights = creatureData.RARITY_SPAWN_WEIGHT;
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const pool = spawnMod.buildPool({ scene, objects: hasRider ? ["delivery_rider"] : [] });
  const c = pool.find((x) => x.id === creatureId);
  if (!c) throw new Error("角色不在场景池中：" + creatureId);
  let before = 0;
  let found = null;
  for (const [k, v] of Object.entries(weights)) {
    if (k === c.rarity) found = before;
    before += v;
  }
  const byR = pool.filter((x) => x.rarity === c.rarity);
  const r1 = found !== null ? (found + weights[c.rarity] / 2) / total : 0.5;
  const r2 = found !== null ? (byR.indexOf(c) + 0.5) / byR.length : (pool.indexOf(c) + 0.5) / pool.length;
  return [r1, r2, 0.5];
}

async function forceSameCreature(creatureId, scene, hasRider) {
  const seq = rngSequenceFor(creatureId, scene, hasRider);
  await page.evaluate((seq) => {
    let i = 0;
    window.__BAOS_GAME__.rng = () => seq[i++ % seq.length];
  }, seq);
}

const setPlan = (plan) => page.evaluate((p) => { window.__mockPlan = p; }, plan);

/** 在捕捉页等到指针进入 / 离开成功区后，点屏幕任意处停住指针 */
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
        return { pos: c.pos, ratio: c.ratio };
      }
      return null;
    }, inside);
    if (r === "noscreen") throw new Error("不在捕捉页");
    if (r) {
      await page.evaluate(() => window.wx.__up(5, 5));
      await sleep(80);
      if ((await state()).screen === "lasso") await tap("skip-lasso");
      return r;
    }
    await sleep(8);
  }
  throw new Error("等待指针位置超时");
}

async function closeDialog() {
  if ((await state()).dialog) await tap("dialog-ok", true);
}

function buttonsInBounds(s) {
  const W = 375;
  return s.buttons.every((b) => b.x >= -0.5 && b.y >= -0.5 && b.x + b.w <= W + 0.5 && b.y + b.h <= s.designHeight + 0.5);
}

try {
  // ================= 主流程 =================
  await boot(SIZE, {});
  let s = await state();
  check("启动进入首页", s.screen === "home", s.screen);
  check("首次进入显示隐私提示", s.privacy && s.overlay.includes("privacy-ok"));
  await shot("01-privacy");
  {
    // 点在弹窗上方的遮罩处（不点到「同意并继续」）
    await tapAt(195 * SIZE.dpr / 3, 120);
    s = await state();
    check("隐私提示未同意前，点击被遮挡的按钮不跳转", s.screen === "home" && s.privacy, { screen: s.screen, privacy: s.privacy });
  }
  await tap("privacy-ok", true);
  s = await state();
  check("同意隐私后关闭提示，停在首页", s.screen === "home" && !s.privacy);
  check("首页有扫描、百宝册、本周限定入口", ["scan", "album", "limited"].every((id) => s.buttons.some((b) => b.id === id)), s.buttons.map((b) => b.label));
  check("首页百宝册显示进度 0 / 21", s.buttons.some((b) => b.id === "album" && /0 \/ 21/.test(b.label)), s.buttons.find((b) => b.id === "album"));
  await shot("02-home");

  await tap("limited");
  s = await state();
  check("首页「本周限定」点击进入本周限定页，不崩溃", !s.dialog && s.screen === "limited", { screen: s.screen, dialog: s.dialog });
  check("本周限定页显示本周限定宝贝和倒计时", s.texts.includes("本周限定") && s.texts.includes("圣诞牛马") && s.texts.some((t) => /^距下次更新还剩 /.test(t)), s.texts);
  await shot("03-home-limited");
  await tap("back");
  s = await state();
  check("本周限定页返回后回到首页", !s.dialog && s.screen === "home");

  await tap("scan");
  s = await state();
  check("首页 → 扫描", s.screen === "scan");
  const scanIds = s.buttons.map((b) => b.id).sort();
  check("扫描页只有返回、拍照、从相册选择", JSON.stringify(scanIds) === JSON.stringify(["back", "camera", "pick-album"]), s.buttons.map((b) => b.label));
  check("扫描页没有场景按钮 / 手动选场景", !s.buttons.some((b) => /tab:|scene/.test(b.id) || /^(地铁|办公室|家|马路)$/.test(b.label)));
  await shot("04-scan");
  await tap("back");
  s = await state();
  check("扫描页返回 → 首页", s.screen === "home");
  await tap("scan");

  await page.evaluate(() => { window.__pickCancel = true; });
  await tap("pick-album");
  s = await state();
  check("取消选图时留在扫描页，不识别", s.screen === "scan" && s.recognizeCalls === 0);
  await page.evaluate(() => { window.__pickCancel = false; });

  const before = (await state()).remaining;
  await setPlan({ kind: "scene", scene: "subway", delay: 700 });
  await tap("camera");
  s = await state();
  check("拍照 → 识别中", s.screen === "recognizing", s.screen);
  check("识别中不提前扣次数", s.remaining === before, { before, now: s.remaining });
  await shot("05-recognizing");
  s = await waitScreen("encounter");
  check("识别中 → 相遇（无需玩家确认识别结果）", s.screen === "encounter", s.encounter);
  check("识别成功扣 1 次", s.remaining === before - 1, { before, now: s.remaining });
  check("相遇页只有「开始捕捉」，没有确认识别结果的按钮", s.buttons.length === 1 && s.buttons[0].id === "catch", s.buttons.map((b) => b.label));
  check("拍照来源传给了识别器", s.pickCalls[s.pickCalls.length - 1] === "camera", s.pickCalls);
  await shot("06-encounter");

  await tap("catch");
  s = await state();
  check("相遇 → 时机捕捉", s.screen === "catch");
  const p1 = s.catch.pos;
  await sleep(250);
  const p2 = (await state()).catch.pos;
  check("捕捉页指针在移动", p1 !== p2, { p1, p2 });
  const ratios = await page.evaluate(() => {
    const g = window.__BAOS_GAME__;
    return ["N", "R", "SR", "SSR"].map((r) => [r, g.services.catchZoneRatio(r)]);
  });
  check("成功区比例随稀有度变化 N 50% / R 35% / SR 22% / SSR 12%", JSON.stringify(ratios) === JSON.stringify([["N", 0.5], ["R", 0.35], ["SR", 0.22], ["SSR", 0.12]]), ratios);
  check("本次捕捉成功区比例 = 该角色稀有度的比例", s.catch.ratio === Object.fromEntries(ratios)[s.encounter.rarity], { rarity: s.encounter.rarity, ratio: s.catch.ratio });
  await shot("07-catch");

  const hitInfo = await stopCatchWhen(true);
  s = await state();
  check("点屏幕停在目标区 → 收录成功", s.screen === "success", { hitInfo, screen: s.screen });
  const caught = s.encounter;
  check("收录后写入百宝册", !!s.album[caught.id] && s.album[caught.id].count === 1 && s.album[caught.id].firstCaughtScene === "地铁", s.album);
  check("首次收录显示 NEW", s.isNew === true);
  check("收录成功页有晒一下、再扫一次、去百宝册、回首页", ["share", "again", "album", "home"].every((id) => s.buttons.some((b) => b.id === id)), s.buttons.map((b) => b.label));
  await shot("08-success");

  await tap("share");
  s = await state();
  check("收录成功页「晒一下」进入晒一下页，点「发给好友/群」调用 wx.shareAppMessage，文案含场景/稀有度/角色名", s.screen === "share" && s.shareCalls.length === 0);
  await tap("share-send");
  s = await state();
  check("晒一下页「发给好友/群」调用 wx.shareAppMessage，文案含场景/稀有度/角色名", !s.dialog && s.screen === "share" && s.shareCalls.length >= 1 && /抓到了/.test(s.shareCalls[s.shareCalls.length - 1].title) && s.shareCalls[s.shareCalls.length - 1].title.indexOf(caught.rarity) >= 0 && s.shareCalls[s.shareCalls.length - 1].title.indexOf(caught.name) >= 0, { shareCalls: s.shareCalls, dialog: s.dialog });
  await shot("09-success-share");

  await tap("back");
  await tap("album");
  s = await state();
  check("收录成功 → 去百宝册（打开该角色所在系列）", s.screen === "album", { screen: s.screen, series: s.series });
  check("百宝册总进度 1 / 21", s.texts.some((t) => t === "百宝册 1 / 21"), s.texts.filter((t) => /百宝册/.test(t)));
  check("百宝册引导查看已收录角色的相遇地点", s.texts.includes("点开已收录的宝贝，看看第一次相遇的地方。"));
  const tabs = s.buttons.filter((b) => b.id.startsWith("tab:")).map((b) => b.label);
  check("百宝册按系列分页：地铁、办公室、居家、马路、每周限定", JSON.stringify(tabs) === JSON.stringify(["地铁", "办公室", "居家", "马路", "每周限定"]), tabs);
  await shot("10-album");

  let lockedSeen = 0;
  let hintSeen = 0;
  for (const sr of tabs) {
    await tap("tab:" + sr);
    const st = await state();
    lockedSeen += st.texts.filter((t) => t === "？？？").length;
    hintSeen += st.texts.filter((t) => /^据说在/.test(t)).length;
  }
  check("未获得的宝贝显示 ？？？ 并提示出没场景", lockedSeen === 20 && hintSeen === 20, { lockedSeen, hintSeen });

  await tap("tab:办公室");
  await shot("11-album-silhouette");

  let opened = false;
  for (const sr of tabs) {
    await tap("tab:" + sr);
    const st = await state();
    if (st.buttons.some((b) => b.id === "cell:" + caught.id)) {
      await tap("cell:" + caught.id);
      opened = true;
      break;
    }
  }
  s = await state();
  check("百宝册 → 宝贝详情", opened && s.screen === "detail" && s.creatureId === caught.id, { screen: s.screen, id: s.creatureId });
  check("详情显示拥有数量、首次时间、场景", s.texts.some((t) => /拥有 ×1/.test(t)) && s.texts.some((t) => /^首次：/.test(t)) && s.texts.some((t) => t === "场景：地铁"), s.texts);
  await shot("12-detail");
  await tap("share");
  s = await state();
  check("详情页「晒一下」进入晒一下页", s.screen === "share");
  await tap("share-send");
  s = await state();
  check("详情页「晒一下」调用分享，文案含场景/稀有度/角色名", !s.dialog && s.screen === "share" && s.shareCalls.length >= 2 && /抓到了/.test(s.shareCalls[s.shareCalls.length - 1].title) && s.shareCalls[s.shareCalls.length - 1].title.indexOf(caught.rarity) >= 0 && s.shareCalls[s.shareCalls.length - 1].title.indexOf(caught.name) >= 0, { shareCalls: s.shareCalls.slice(-1), dialog: s.dialog });
  await tap("back");
  await tap("back");
  s = await state();
  check("详情返回 → 百宝册", s.screen === "album");
  await tap("back");
  s = await state();
  check("百宝册返回 → 首页", s.screen === "home");
  check("首页百宝册进度更新为 1 / 21", s.buttons.some((b) => b.id === "album" && /1 \/ 21/.test(b.label)));

  // 重复收录：反复扫描直到再次收录同一只
  // Phase 5：抽怪仍走真实的 spawnCreature 和界面流程，只把随机源换成按首次收录的角色反推的固定序列，
  // 让之后的扫描必定再次抽到同一只，避免随机抽怪导致这项检查偶发失败。检查内容不变。
  await forceSameCreature(caught.id, "subway", false);
  let dupOk = false;
  await setPlan({ kind: "scene", scene: "subway", delay: 150 });
  for (let i = 0; i < 40 && !dupOk; i++) {
    s = await state();
    if (s.screen === "home") await tap("scan");
    if ((await state()).remaining <= 0) break;
    await tap("pick-album");
    const e = await waitScreen("encounter");
    await tap("catch");
    await stopCatchWhen(true);
    s = await state();
    if (s.screen === "success" && s.encounter.id === caught.id) {
      dupOk = true;
      check("重复收录显示「重复 ×2」且百宝册计数 +1", s.isNew === false && s.album[caught.id].count === 2 && s.texts.some((t) => /重复 ×2/.test(t)), { isNew: s.isNew, count: s.album[caught.id].count });
      await shot("13-success-duplicate");
    }
    void e;
    if (s.screen === "success") await tap("again");
  }
  if (!dupOk) check("重复收录显示「重复 ×2」且百宝册计数 +1", false, "多次扫描内没有再次抽到同一只（或次数用完）");
  check("主流程期间无页面异常", pageErrors.length === 0 && (await state()).errors.length === 0, { pageErrors, errors: (await state()).errors });

  // ================= 失败路径 1：识别失败不扣次数 =================
  await boot(SIZE, { baos_privacy_ok_v2: "1" });
  s = await state();
  check("已同意隐私后再次进入不显示隐私提示", s.screen === "home" && !s.privacy);
  await tap("scan");
  let rem = (await state()).remaining;
  await setPlan({ kind: "fail", reason: "network", message: "网络连接失败", delay: 300 });
  await tap("pick-album");
  s = await waitScreen("error");
  check("识别失败 → 识别失败页", s.screen === "error");
  check("识别失败不扣次数", s.remaining === rem, { before: rem, now: s.remaining });
  check("识别失败页提示原因和「本次不扣扫描次数」", s.texts.some((t) => /网络连接失败/.test(t)) && s.texts.some((t) => /本次不扣扫描次数/.test(t)), s.texts);
  check("从相册选择的来源传给了识别器", s.pickCalls[s.pickCalls.length - 1] === "album", s.pickCalls);
  await shot("14-error");
  await tap("retry");
  s = await state();
  check("识别失败页「重新拍一张」→ 扫描", s.screen === "scan");
  await setPlan({ kind: "throw", delay: 200 });
  await tap("camera");
  s = await waitScreen("error");
  check("识别器异常（reject）也进入识别失败页且不扣次数", s.screen === "error" && s.remaining === rem, { remaining: s.remaining });
  await tap("home");
  s = await state();
  check("识别失败页「回首页」→ 首页", s.screen === "home");

  // ================= 失败路径 2：unknown 重拍 =================
  await tap("scan");
  rem = (await state()).remaining;
  await setPlan({ kind: "scene", scene: "unknown", delay: 200 });
  await tap("camera");
  s = await waitScreen("unknown");
  check("unknown → 看不清请重拍", s.screen === "unknown");
  check("unknown 页提示重新拍一张", s.texts.some((t) => /无法判断场景，请重新拍一张/.test(t)), s.texts);
  check("unknown 与浏览器版一致：识别成功，扣 1 次", s.remaining === rem - 1, { before: rem, now: s.remaining });
  check("unknown 页没有场景按钮，也没有确认识别结果的按钮", JSON.stringify(s.buttons.map((b) => b.id).sort()) === JSON.stringify(["home", "retry"]), s.buttons.map((b) => b.label));
  await shot("15-unknown");
  await tap("retry");
  s = await state();
  check("unknown「重新拍一张」→ 扫描", s.screen === "scan");
  await tap("back");
  await tap("scan");
  await setPlan({ kind: "scene", scene: "unknown", delay: 200 });
  await tap("camera");
  await waitScreen("unknown");
  await tap("home");
  s = await state();
  check("unknown「回首页」→ 首页", s.screen === "home");

  // ================= 失败路径 3：捕捉失败逃走 =================
  await tap("scan");
  await setPlan({ kind: "scene", scene: "office", delay: 200 });
  await tap("camera");
  await waitScreen("encounter");
  await tap("catch");
  const missInfo = await stopCatchWhen(false);
  s = await state();
  check("指针停在目标区外 → 逃走", s.screen === "flee", { missInfo, screen: s.screen });
  const fled = s.encounter;
  check("逃走不写入百宝册", !(fled.id in s.album), { fled: fled.id, album: Object.keys(s.album) });
  check("逃走页第一次可「再试一次（今日免费）」", s.buttons.some((b) => b.id === "retry" && b.label === "再试一次（今日免费）" && !b.disabled), s.buttons.map((b) => b.label));
  await shot("16-flee");
  await tap("retry");
  s = await state();
  check("逃走页再试 → 回到时机捕捉（同一只）", s.screen === "catch" && s.encounter.id === fled.id, { screen: s.screen });
  check("免费再试用掉 1 次", s.daily.freeRetryUsed === 1, s.daily);
  await stopCatchWhen(false);
  s = await state();
  check("再次失败 → 逃走，下一次为「看视频再试」", s.screen === "flee" && s.buttons.some((b) => b.id === "retry" && b.label === "看视频再试"), s.buttons.map((b) => b.label));
  await tap("retry");
  await sleep(120);
  s = await state();
  check("「看视频再试」完整看完后回到捕捉（同一只），并创建激励视频广告", !s.dialog && s.screen === "catch" && s.encounter.id === fled.id && s.adCreates.length >= 1, { dialog: s.dialog, screen: s.screen, adCreates: s.adCreates });
  await shot("17-flee-ad-retry");
  await stopCatchWhen(false);
  await tap("home");
  s = await state();
  check("逃走页「返回首页」→ 首页", s.screen === "home");
  check("失败路径期间无页面异常", pageErrors.length === 0 && s.errors.length === 0, { pageErrors, errors: s.errors });

  // ================= 次数用完：激励视频占位 =================
  await boot(SIZE, { baos_privacy_ok_v2: "1", baos_daily_v1: dailyJson({ scansUsed: 5 }) });
  s = await state();
  check("次数用完时首页扫描按钮变为「看视频 +1 次」", s.remaining === 0 && s.buttons.some((b) => b.id === "scan" && b.label === "看视频 +1 次"), s.buttons.map((b) => b.label));
  await tap("scan");
  await sleep(120);
  s = await state();
  check("看完激励视频后 +1 次，停在首页", s.screen === "home" && s.remaining === 1 && !!s.dialog && /已获得 \+1 次扫描/.test(s.dialog), { remaining: s.remaining, dialog: s.dialog });
  await shot("18-home-ad-grant");
  await closeDialog();
  await tap("scan");
  s = await state();
  check("广告加次后可进入扫描页", s.screen === "scan");

  await boot(SIZE, { baos_privacy_ok_v2: "1", baos_daily_v1: dailyJson({ scansUsed: 10, adGranted: 5 }) });
  await tap("scan");
  s = await state();
  check("广告加次到上限时提示上限，不崩溃", s.screen === "home" && !!s.dialog && /上限/.test(s.dialog), s.dialog);
  check("占位检查期间无页面异常", pageErrors.length === 0 && s.errors.length === 0, { pageErrors, errors: s.errors });

  // ================= 小屏尺寸：各页面按钮不越界 =================
  const small = { width: 320, height: 568, dpr: 2, safeTop: 24, safeBottom: 0 };
  await boot(small, { baos_privacy_ok_v2: "1" });
  const bounds = [];
  const record = async (name) => { const st = await state(); bounds.push({ name, ok: buttonsInBounds(st), screen: st.screen }); };
  await record("home");
  await shot("small-home");
  await tap("album");
  await tap("tab:办公室");
  await record("album");
  await shot("small-album");
  await tap("back");
  await tap("scan");
  await record("scan");
  await shot("small-scan");
  await setPlan({ kind: "scene", scene: "street", delay: 150 });
  await tap("camera");
  await waitScreen("encounter");
  await record("encounter");
  await shot("small-encounter");
  await tap("catch");
  await record("catch");
  await shot("small-catch");
  await stopCatchWhen(true);
  await record("success");
  await shot("small-success");
  check("小屏 320×568 各页面按钮都在屏幕内", bounds.every((b) => b.ok), bounds);
  check("小屏期间无页面异常", pageErrors.length === 0 && (await state()).errors.length === 0, { pageErrors });
} catch (e) {
  check("脚本执行", false, String((e && e.stack) || e));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`);
console.log("截图：\n" + shots.join("\n"));
fs.writeFileSync(path.join(outDir, "phase3-results.json"), JSON.stringify({ results, shots }, null, 2));
process.exit(failed.length ? 1 : 0);
