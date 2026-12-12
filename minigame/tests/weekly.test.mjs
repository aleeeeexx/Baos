/**
 * 本周限定（F10）测试：北京时间周一 0 点前后的周切换、倒计时、本周限定宝贝，以及首页入口 / 本周限定页展示。
 *
 * 用法：
 *   node --test minigame/tests/weekly.test.mjs
 *   TZ=UTC node --test minigame/tests/weekly.test.mjs          # 换设备时区，确认仍按北京时间
 *   TZ=America/New_York node --test minigame/tests/weekly.test.mjs
 *
 * 首页展示部分在模拟微信环境（wx + canvas）中启动 minigame/game.js，读取首页画出的文字和按钮。
 * 不调用真实识别服务，不需要 API Key。
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
const require = createRequire(path.join(MINIGAME, "game.js"));
const weekly = require(path.join(MINIGAME, "src/logic/weekly.js"));
const data = require(path.join(MINIGAME, "src/data/creatures.js"));
const spawn = require(path.join(MINIGAME, "src/logic/spawn.js"));

/** 北京时间 → 毫秒时间戳 */
const bj = (y, m, d, hh = 0, mm = 0, ss = 0, ms = 0) => Date.UTC(y, m - 1, d, hh - 8, mm, ss, ms);

// 2026-12-07 周一、2026-12-13 周日、2026-12-14 周一
test("周起点：北京时间周一 0 点前后", () => {
  const mon = bj(2026, 12, 7);
  assert.equal(weekly.weekStartMs(mon), mon, "周一 0 点整属于新的一周");
  assert.equal(weekly.weekStartMs(mon - 1), bj(2026, 11, 30), "周日 23:59:59.999 仍属于上一周");
  assert.equal(weekly.weekStartMs(bj(2026, 12, 13, 23, 59, 59, 999)), mon);
  assert.equal(weekly.weekStartMs(bj(2026, 12, 14)), bj(2026, 12, 14));
  assert.equal(weekly.weekStartMs(bj(2026, 12, 12, 15, 37)), mon, "周六属于 12 月 7 日那一周");
  assert.equal(weekly.weekStartMs(bj(2026, 12, 6, 0, 0)), bj(2026, 11, 30), "周日属于上一周");
  assert.equal(weekly.nextWeekStartMs(bj(2026, 12, 12)), bj(2026, 12, 14));
});

test("周切换按北京时间，而不是 UTC 或设备时区", () => {
  // 北京时间周一 0 点 = UTC 周日 16:00
  assert.equal(weekly.beijingDateKey(weekly.weekStartMs(bj(2026, 12, 14) - 1)), "2026-12-07");
  assert.equal(weekly.beijingDateKey(weekly.weekStartMs(bj(2026, 12, 14))), "2026-12-14");
  // UTC 周一 0 点（北京时间周一 8 点）不切换：仍是同一周
  const utcMonday = Date.UTC(2026, 11, 14);
  assert.equal(weekly.beijingDateKey(weekly.weekStartMs(utcMonday - 1)), "2026-12-14");
  assert.equal(weekly.beijingDateKey(weekly.weekStartMs(utcMonday)), "2026-12-14");
  // 跨年：2027-01-01 周五，所在周从 2026-12-28 周一开始
  assert.equal(weekly.beijingDateKey(weekly.weekStartMs(bj(2027, 1, 1, 12))), "2026-12-28");
});

test("倒计时到下周一 0 点（北京时间）", () => {
  const HOUR = 3600 * 1000;
  assert.equal(weekly.remainingMs(bj(2026, 12, 7)), 7 * 24 * HOUR, "周一 0 点整：还剩整整 7 天");
  assert.equal(weekly.getWeeklyLimited(bj(2026, 12, 7)).countdownText, "7 天 0 小时");
  assert.equal(weekly.getWeeklyLimited(bj(2026, 12, 13, 23, 59, 59, 999)).countdownText, "不到 1 分钟");
  assert.equal(weekly.getWeeklyLimited(bj(2026, 12, 12, 15, 0)).countdownText, "1 天 9 小时");
  assert.equal(weekly.getWeeklyLimited(bj(2026, 12, 13, 20, 55)).countdownText, "3 小时 5 分");
  assert.equal(weekly.getWeeklyLimited(bj(2026, 12, 13, 23, 48)).countdownText, "12 分");
  assert.equal(weekly.getWeeklyLimited(bj(2026, 12, 14)).countdownText, "7 天 0 小时", "跨周后重新从 7 天开始");
  // 倒计时单调递减，跨周时跳回
  let prev = Infinity;
  for (let t = bj(2026, 12, 7); t < bj(2026, 12, 14); t += 37 * 60 * 1000) {
    const r = weekly.remainingMs(t);
    assert.ok(r < prev && r > 0);
    prev = r;
  }
});

test("本周限定宝贝：本地排期与轮换，只用本地已有的限定宝贝", () => {
  const limitedIds = data.CREATURES.filter((c) => c.isLimited).map((c) => c.id);
  assert.ok(limitedIds.includes("shengdan-niuma"));
  const thisWeek = weekly.getWeeklyLimited(bj(2026, 12, 12, 15, 0));
  assert.equal(thisWeek.weekKey, "2026-12-07");
  assert.equal(thisWeek.source, "local-schedule");
  assert.deepEqual(thisWeek.names, ["圣诞牛马"]);
  assert.equal(thisWeek.weekRangeText, "12 月 7 日 – 12 月 13 日");
  assert.equal(thisWeek.nextUpdateText, "12 月 14 日（周一）0 点");

  for (let w = -60; w < 60; w++) {
    const info = weekly.getWeeklyLimited(bj(2026, 1, 5) + w * weekly.WEEK_MS + 12345);
    assert.ok(info.creatures.length >= 1 && info.creatures.length <= 3, "每周 1–3 只");
    for (const c of info.creatures) assert.ok(c.isLimited, "只展示限定宝贝");
  }
});

test("排期可按周指定 1–3 只；无效或非限定 id 被忽略", () => {
  const creatures = [
    { id: "a", name: "甲", isLimited: true },
    { id: "b", name: "乙", isLimited: true },
    { id: "c", name: "丙", isLimited: true },
    { id: "d", name: "丁", isLimited: true },
    { id: "n", name: "普通", },
  ];
  const schedule = {
    "2026-12-07": ["a", "b", "c", "d"],
    "2026-12-14": ["n", "missing", "b"],
    "2026-12-21": ["n"],
  };
  const opts = { schedule, creatures };
  const w1 = weekly.getWeeklyLimited(bj(2026, 12, 9), opts);
  assert.deepEqual(w1.names, ["甲", "乙", "丙"], "最多 3 只");
  assert.equal(w1.source, "local-schedule");
  const beforeSwitch = weekly.getWeeklyLimited(bj(2026, 12, 14) - 1, opts);
  const afterSwitch = weekly.getWeeklyLimited(bj(2026, 12, 14), opts);
  assert.deepEqual(beforeSwitch.names, ["甲", "乙", "丙"]);
  assert.deepEqual(afterSwitch.names, ["乙"], "周一 0 点切换到下一周的排期");
  const w3 = weekly.getWeeklyLimited(bj(2026, 12, 22), opts);
  assert.equal(w3.source, "rotation", "排期里没有有效限定宝贝时按轮换");
  assert.ok(w3.creatures[0].isLimited);
  // 轮换覆盖所有限定宝贝，且同一周内不变
  const seen = new Set();
  for (let w = 0; w < 4; w++) seen.add(weekly.weeklyCreatures(bj(2026, 12, 28) + w * weekly.WEEK_MS, { schedule: {}, creatures }).creatures[0].id);
  assert.deepEqual([...seen].sort(), ["a", "b", "c", "d"]);
  assert.equal(weekly.weeklyCreatures(bj(2026, 12, 9), { creatures: [creatures[4]] }).source, "none");
});

test("每周限定仍不进入普通扫描候选", () => {
  const scans = [
    { environment: "办公室工位", tags: ["办公室", "工位", "文件"] },
    { environment: "地铁车厢", tags: ["地铁", "吊环"] },
    { environment: "咖啡馆", tags: ["咖啡"] },
    { scene: "office" },
  ];
  for (const scan of scans) assert.ok(!spawn.buildPool(scan).some((c) => c.isLimited));
  for (let i = 0; i < 500; i++) {
    const e = spawn.spawnCreature(scans[i % scans.length], Math.random);
    if (e) assert.ok(!e.creature.isLimited);
  }
});

// ---------------- 首页入口 / 本周限定页（模拟微信环境） ----------------

function makeCtx(canvas) {
  const noop = () => {};
  const ctx = {
    canvas,
    fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "", textBaseline: "", globalAlpha: 1,
    save: noop, restore: noop, beginPath: noop, closePath: noop, clip: noop, rect: noop,
    moveTo: noop, lineTo: noop, arc: noop, ellipse: noop, arcTo: noop, quadraticCurveTo: noop, fill: noop, stroke: noop,
    fillRect: noop, strokeRect: noop, clearRect: noop, drawImage: noop, setTransform: noop, translate: noop,
    scale: noop, rotate: noop, setLineDash: noop, fillText: noop, strokeText: noop,
    measureText: (t) => ({ width: String(t).length * 12 }),
    createLinearGradient: () => ({ addColorStop: noop }),
  };
  return ctx;
}

function bootGame(nowRef) {
  const store = new Map([["baos_privacy_ok_v1", "1"]]);
  const handlers = { start: [], end: [] };
  const main = { width: 375, height: 667 };
  main.getContext = () => makeCtx(main);
  let created = 0;
  const wx = {
    createCanvas: () => {
      created++;
      if (created === 1) return main;
      const c = { width: 0, height: 0 };
      c.getContext = () => makeCtx(c);
      return c;
    },
    createImage: () => ({ set src(v) {}, get src() { return ""; } }),
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2 }),
    onTouchStart: (cb) => handlers.start.push(cb),
    onTouchMove: () => {},
    onTouchEnd: (cb) => handlers.end.push(cb),
    getStorageSync: (k) => (store.has(k) ? store.get(k) : ""),
    setStorageSync: (k, v) => store.set(k, String(v)),
    removeStorageSync: (k) => store.delete(k),
  };
  const sandbox = {
    wx,
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Date,
    Intl,
    __BAOS_OPTIONS__: { now: () => nowRef.t },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const files = new Map();
  const load = (file) => {
    file = path.resolve(file);
    if (!fs.existsSync(file) && fs.existsSync(file + ".js")) file += ".js";
    if (files.has(file)) return files.get(file).exports;
    const module = { exports: {} };
    files.set(file, module);
    const src = fs.readFileSync(file, "utf8");
    const fn = vm.runInContext("(function (require, module, exports) {\n" + src + "\n})", sandbox, { filename: file });
    fn((req) => load(path.resolve(path.dirname(file), req)), module, module.exports);
    return module.exports;
  };
  load(path.join(MINIGAME, "game.js"));
  const g = sandbox.__BAOS_GAME__;
  const tap = (id) => {
    const b = g.buttons.find((x) => x.id === id);
    assert.ok(b, "找不到按钮 " + id + "，当前页面 " + g.screen.id);
    const x = (b.x + b.w / 2) * g.scale;
    const y = (b.y + b.h / 2) * g.scale;
    handlers.start.forEach((cb) => cb({ touches: [{ clientX: x, clientY: y }] }));
    handlers.end.forEach((cb) => cb({ changedTouches: [{ clientX: x, clientY: y }], touches: [] }));
  };
  return { g, tap };
}

test("首页入口显示本周限定宝贝和倒计时；点击进入本周限定页", () => {
  const nowRef = { t: bj(2026, 12, 12, 15, 0) };
  const { g, tap } = bootGame(nowRef);
  assert.equal(g.screen.id, "home");
  const entry = g.buttons.find((b) => b.id === "limited");
  assert.ok(entry);
  assert.equal(entry.label, "本周限定 · 圣诞牛马 / 还剩 1 天 9 小时");
  assert.ok(!/占位/.test(entry.label));
  assert.ok(g.texts.includes("本周限定 · 圣诞牛马"));
  assert.ok(g.texts.includes("还剩 1 天 9 小时"));

  tap("limited");
  assert.equal(g.screen.id, "limited");
  assert.equal(g.dialog, null);
  for (const t of ["本周限定", "圣诞牛马", "本周 12 月 7 日 – 12 月 13 日", "距下次更新还剩 1 天 9 小时", "尚未收录"]) {
    assert.ok(g.texts.includes(t), "本周限定页缺少：" + t + "，实际：" + JSON.stringify(g.texts));
  }
  assert.ok(!g.texts.some((t) => /占位：|未接通/.test(t)));
  tap("limited-album");
  assert.equal(g.screen.id, "album");
  assert.equal(g.screen.series, "每周限定");
  tap("back");
  assert.equal(g.screen.id, "home");
  tap("limited");
  tap("back");
  assert.equal(g.screen.id, "home");
});

test("首页入口随北京时间周一 0 点切换周，倒计时随之重置", () => {
  const nowRef = { t: bj(2026, 12, 13, 23, 59, 59, 999) };
  const { g } = bootGame(nowRef);
  const label = () => g.buttons.find((b) => b.id === "limited").label;
  assert.equal(g.weeklyEntry.weekKey, "2026-12-07");
  assert.equal(label(), "本周限定 · 圣诞牛马 / 还剩 不到 1 分钟");
  nowRef.t = bj(2026, 12, 14);
  g.render();
  assert.equal(g.weeklyEntry.weekKey, "2026-12-14");
  assert.equal(label(), "本周限定 · 圣诞牛马 / 还剩 7 天 0 小时");
  // 注入的多只排期下，切换周会换宝贝（逻辑层）
  g.go({ id: "limited" });
  assert.equal(g.weeklyPage.weekKey, "2026-12-14");
  assert.equal(g.weeklyPage.countdownText, "7 天 0 小时");
});
