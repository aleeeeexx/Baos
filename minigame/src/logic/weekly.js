/**
 * 本周限定 —— F10：首页入口显示本周限定宝贝和倒计时，每周一 0 点（北京时间）更新。
 * 依据 docs/04 F10、docs/01 第 7 节「每周上新」、docs/02「每周限定（示例）」。
 *
 * - 一周从北京时间周一 0 点开始，到下周一 0 点结束。北京时间固定 UTC+8（无夏令时），
 *   这里直接按 UTC+8 计算，不依赖设备时区，也不依赖 Intl 时区数据。
 * - 没有云端配置：使用本地已有的限定宝贝（creatures.js 里 isLimited 的角色）和下面的本地排期。
 *   本地排期只列出部分周；未列出的周，按周序号在已有限定宝贝中轮换（每周 1 只）。
 *   以后接入云端配置时，把云端排期作为 schedule 传入即可。
 * - 只负责展示：不改变抽怪规则，每周限定仍不进入普通扫描的候选（spawn.js）。
 */
"use strict";

var CREATURES = require("../data/creatures").CREATURES;

var BJ_OFFSET_MS = 8 * 3600 * 1000;
var DAY_MS = 24 * 3600 * 1000;
var WEEK_MS = 7 * DAY_MS;
var MAX_PER_WEEK = 3; // 每周上新 1–3 只

/** 轮换起点：北京时间 2026-01-05（周一）0 点 */
var ROTATION_ANCHOR_MS = Date.UTC(2026, 0, 4, 16, 0, 0);

/**
 * 本地排期：键为该周周一的北京时间日期 YYYY-MM-DD，值为本周限定宝贝 id（1–3 只）。
 * 2026-12-07 起的这一周按本地已有的限定宝贝圣诞牛马排期；其余周走轮换。
 */
var LOCAL_SCHEDULE = {
  "2026-12-07": ["shengdan-niuma"],
};

function pad2(n) {
  return (n < 10 ? "0" : "") + n;
}

function toMs(now) {
  if (now === undefined || now === null) return Date.now();
  if (typeof now === "function") return Number(now());
  if (now instanceof Date) return now.getTime();
  return Number(now);
}

/** 本周周一 0 点（北京时间）对应的毫秒时间戳 */
function weekStartMs(now) {
  var bj = new Date(toMs(now) + BJ_OFFSET_MS);
  var dow = bj.getUTCDay(); // 0 周日 … 6 周六
  var sinceMonday = (dow + 6) % 7;
  var bjMidnight = Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate());
  return bjMidnight - sinceMonday * DAY_MS - BJ_OFFSET_MS;
}

/** 下次更新：下周一 0 点（北京时间） */
function nextWeekStartMs(now) {
  return weekStartMs(now) + WEEK_MS;
}

/** 北京时间日期 YYYY-MM-DD */
function beijingDateKey(ms) {
  var bj = new Date(ms + BJ_OFFSET_MS);
  return bj.getUTCFullYear() + "-" + pad2(bj.getUTCMonth() + 1) + "-" + pad2(bj.getUTCDate());
}

/** 北京时间「M 月 D 日」 */
function beijingMonthDay(ms) {
  var bj = new Date(ms + BJ_OFFSET_MS);
  return bj.getUTCMonth() + 1 + " 月 " + bj.getUTCDate() + " 日";
}

function limitedCreatures(creatures) {
  return (creatures || CREATURES).filter(function (c) {
    return c && c.isLimited;
  });
}

function findById(list, id) {
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

/**
 * 本周限定宝贝列表。
 * options: { schedule?, creatures? }
 * 返回 { creatures, source: "local-schedule" | "rotation" | "none" }
 */
function weeklyCreatures(now, options) {
  options = options || {};
  var limited = limitedCreatures(options.creatures);
  var schedule = options.schedule || LOCAL_SCHEDULE;
  var start = weekStartMs(now);
  var key = beijingDateKey(start);
  var ids = schedule && Object.prototype.hasOwnProperty.call(schedule, key) ? schedule[key] : null;
  if (Array.isArray(ids)) {
    var picked = [];
    ids.forEach(function (id) {
      var c = findById(limited, id);
      if (c && picked.indexOf(c) === -1 && picked.length < MAX_PER_WEEK) picked.push(c);
    });
    if (picked.length > 0) return { creatures: picked, source: "local-schedule" };
  }
  if (limited.length === 0) return { creatures: [], source: "none" };
  var idx = Math.floor((start - ROTATION_ANCHOR_MS) / WEEK_MS);
  var n = limited.length;
  return { creatures: [limited[((idx % n) + n) % n]], source: "rotation" };
}

/** 距下次更新的毫秒数（周一 0 点整为整整 7 天） */
function remainingMs(now) {
  var t = toMs(now);
  return Math.max(0, nextWeekStartMs(t) - t);
}

/**
 * 倒计时文案：
 *   ≥ 1 天：「6 天 3 小时」；不足 1 天：「3 小时 5 分」；不足 1 小时：「12 分」；不到 1 分钟：「不到 1 分钟」。
 * 按剩余时间向下取整。
 */
function formatCountdown(ms) {
  ms = Math.max(0, Number(ms) || 0);
  var totalMin = Math.floor(ms / 60000);
  var days = Math.floor(totalMin / (24 * 60));
  var hours = Math.floor((totalMin % (24 * 60)) / 60);
  var mins = totalMin % 60;
  if (days > 0) return days + " 天 " + hours + " 小时";
  if (hours > 0) return hours + " 小时 " + mins + " 分";
  if (mins > 0) return mins + " 分";
  return "不到 1 分钟";
}

/** 首页入口与本周限定页使用的完整信息 */
function getWeeklyLimited(now, options) {
  var t = toMs(now);
  var start = weekStartMs(t);
  var next = start + WEEK_MS;
  var picked = weeklyCreatures(t, options);
  var names = picked.creatures.map(function (c) {
    return c.name;
  });
  var rem = Math.max(0, next - t);
  return {
    weekStartMs: start,
    nextUpdateMs: next,
    weekKey: beijingDateKey(start),
    weekRangeText: beijingMonthDay(start) + " – " + beijingMonthDay(next - DAY_MS),
    nextUpdateText: beijingMonthDay(next) + "（周一）0 点",
    creatures: picked.creatures,
    names: names,
    namesText: names.join("、"),
    source: picked.source,
    remainingMs: rem,
    countdownText: formatCountdown(rem),
  };
}

module.exports = {
  getWeeklyLimited: getWeeklyLimited,
  weeklyCreatures: weeklyCreatures,
  weekStartMs: weekStartMs,
  nextWeekStartMs: nextWeekStartMs,
  remainingMs: remainingMs,
  formatCountdown: formatCountdown,
  beijingDateKey: beijingDateKey,
  LOCAL_SCHEDULE: LOCAL_SCHEDULE,
  ROTATION_ANCHOR_MS: ROTATION_ANCHOR_MS,
  WEEK_MS: WEEK_MS,
};
