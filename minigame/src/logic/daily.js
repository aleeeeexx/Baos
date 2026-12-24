/**
 * 每日次数 —— 移植自浏览器版 game/src/logic/daily.ts。
 * 本地占位。正式版应由云函数按 openid + 北京时间日期记账。
 *
 * 与浏览器版的差别只在依赖注入：
 * - 存储通过 storage 适配层（wx 或内存），不直接用 localStorage。
 * - 日期按北京时间计算；默认优先用 Intl + Asia/Shanghai（与浏览器版相同），
 *   运行环境没有 Intl 时区支持时，退回固定 UTC+8（北京时间无夏令时，结果相同）。
 * - 当前时间可注入（now），便于测试跨日。
 * - 存储读取失败且不知道原来的记录时，不写入新记录，本次运行用内存里的临时记录；
 *   读取恢复后把临时记录里的增量合并到存储里的记录上（Phase 5 第一次审核后修复）。
 */
"use strict";

var FREE_SCANS = 5;
var AD_SCANS_CAP = 5;
var FREE_RETRY = 1;
var AD_RETRY_CAP = 3;

var KEY = "baos_daily_v1";

function pad2(n) {
  return (n < 10 ? "0" : "") + n;
}

var intlFormatter = null;
var intlChecked = false;
function getIntlFormatter() {
  if (intlChecked) return intlFormatter;
  intlChecked = true;
  try {
    if (typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function") {
      var f = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
      // 确认时区真的生效（部分环境会忽略 timeZone）
      if (f.resolvedOptions().timeZone === "Asia/Shanghai") intlFormatter = f;
    }
  } catch (e) {
    intlFormatter = null;
  }
  return intlFormatter;
}

/** 北京时间日期 YYYY-MM-DD。nowMs 为毫秒时间戳，默认 Date.now() */
function shanghaiDate(nowMs) {
  var d = new Date(nowMs === undefined ? Date.now() : nowMs);
  var f = getIntlFormatter();
  if (f) {
    var formatted = f.format(d);
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) return formatted;
  }
  var bj = new Date(d.getTime() + 8 * 3600 * 1000);
  return bj.getUTCFullYear() + "-" + pad2(bj.getUTCMonth() + 1) + "-" + pad2(bj.getUTCDate());
}

/**
 * 创建每日次数逻辑。
 * options: { storage, now?: () => number, freeScans?: number }
 */
function createDaily(options) {
  var storage = options.storage;
  var freeScans = options.freeScans === undefined ? FREE_SCANS : options.freeScans;
  var now = options.now || function () {
    return Date.now();
  };
  if (!storage) throw new Error("createDaily 需要 storage");

  /**
   * 读取存储，区分读取失败。存储没有 readItem 时（普通内存存储 / 测试注入）按 getItem 处理。
   * 返回 { ok, value, unsynced? }
   */
  function readStored() {
    if (typeof storage.readItem === "function") return storage.readItem(KEY);
    return { ok: true, value: storage.getItem(KEY) };
  }

  function commit(s) {
    if (typeof storage.commitMerged === "function") storage.commitMerged(KEY, JSON.stringify(s));
    else storage.setItem(KEY, JSON.stringify(s));
  }

  function freshDaily(today) {
    return {
      date: today,
      scansUsed: 0,
      adGranted: 0,
      freeRetryUsed: 0,
      adRetryUsed: 0,
    };
  }

  function parseDaily(raw) {
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function num(v) {
    v = Number(v);
    return isFinite(v) && v > 0 ? v : 0;
  }

  /**
   * 读取失败期间的记录从全 0 开始，只累计本次运行的增量。
   * 恢复后：存储里是今天的记录 → 存储值 + 本次增量；存储里没有记录或是别的日期 → 用本次运行的记录。
   */
  function mergeDaily(stored, session, today) {
    if (!session || session.date !== today) {
      return stored && stored.date === today ? stored : freshDaily(today);
    }
    if (!stored || stored.date !== today) return session;
    return {
      date: today,
      scansUsed: num(stored.scansUsed) + num(session.scansUsed),
      adGranted: Math.min(AD_SCANS_CAP, num(stored.adGranted) + num(session.adGranted)),
      freeRetryUsed: Math.min(FREE_RETRY, num(stored.freeRetryUsed) + num(session.freeRetryUsed)),
      adRetryUsed: Math.min(AD_RETRY_CAP, num(stored.adRetryUsed) + num(session.adRetryUsed)),
    };
  }

  // 读取失败、还不知道存储里原来的记录时，本次运行使用的内存记录（从全 0 开始，只含本次运行的增量）。
  // heldMerged：内存记录已经与存储合并过，只是合并后写回前读取又失败。
  var unsyncedDaily = null;
  var heldMerged = false;

  function saveDaily(s) {
    if (unsyncedDaily) {
      var r = readStored();
      if (!r.ok) {
        unsyncedDaily = s;
        heldMerged = heldMerged || !!r.merged;
        storage.setItem(KEY, JSON.stringify(s)); // 存储层在未读到原值前不会写 wx
        return;
      }
      // 读取已恢复：先与存储里的记录合并，再保存调用方的修改
      var merged;
      if (heldMerged || r.merged) merged = s;
      else merged = mergeDaily(parseDaily(r.value), s, s.date);
      unsyncedDaily = null;
      heldMerged = false;
      Object.keys(s).forEach(function (k) {
        if (!(k in merged)) delete s[k];
      });
      Object.keys(merged).forEach(function (k) {
        s[k] = merged[k];
      });
      commit(merged);
      return;
    }
    storage.setItem(KEY, JSON.stringify(s));
  }

  function loadDaily() {
    var today = shanghaiDate(now());
    var r = readStored();
    if (!r.ok) {
      // 读取失败且不知道存储里原来是什么：不能当成没有记录，也不能写入新记录
      if (unsyncedDaily) {
        heldMerged = heldMerged || !!r.merged;
      } else if (r.value) {
        unsyncedDaily = parseDaily(r.value);
        heldMerged = !!r.merged;
      }
      if (!unsyncedDaily || unsyncedDaily.date !== today) {
        // 跨日后临时记录重新从全 0 开始；若之前已合并过，存储里是旧日期的记录，直接用新的一天即可
        unsyncedDaily = freshDaily(today);
      }
      return unsyncedDaily;
    }
    if (unsyncedDaily || r.unsynced !== undefined) {
      var session = unsyncedDaily || parseDaily(r.unsynced);
      var merged;
      if (r.merged || (unsyncedDaily && heldMerged)) merged = session && session.date === today ? session : mergeDaily(parseDaily(r.value), null, today);
      else merged = mergeDaily(parseDaily(r.value), session, today);
      unsyncedDaily = null;
      heldMerged = false;
      commit(merged);
      return merged;
    }
    var parsed = parseDaily(r.value);
    if (parsed && parsed.date === today) return parsed;
    var fresh = freshDaily(today);
    saveDaily(fresh);
    return fresh;
  }

  // 好友奖励按云端的北京日期缓存，跨日后即使离线也不再计入余额。
  var balanceDate = "";
  var balance = 0;
  var balanceVersion = 0;

  function regularScans(s) {
    if (s === undefined) s = loadDaily();
    return Math.max(0, freeScans + s.adGranted - s.scansUsed);
  }

  function today() {
    return shanghaiDate(now());
  }

  function friendBalance() {
    return balance && balanceDate === today() ? balance : 0;
  }

  function remainingScans(s) {
    return regularScans(s) + friendBalance();
  }

  function setFriendBalance(value, date) {
    if (!Number.isSafeInteger(value) || value < 0) return;
    balanceDate = date || today();
    balance = value;
    balanceVersion++;
  }

  function consumeScan(friendSpent, date, balanceAfter) {
    if (date && date !== today()) return false;
    if (friendSpent === true) {
      // 多设备以云端扣次后的余额为准。回包丢失时先在本机减一次，稍后核对。
      setFriendBalance(Number.isSafeInteger(balanceAfter) && balanceAfter >= 0
        ? balanceAfter : Math.max(0, friendBalance() - 1), date);
      return true;
    }
    var s = loadDaily();
    if (regularScans(s) <= 0) return false;
    s.scansUsed += 1;
    saveDaily(s);
    return true;
  }

  /** 完整观看激励视频后 +1 扫描（由广告模块在看完后调用） */
  function grantAdScan() {
    var s = loadDaily();
    if (s.adGranted >= AD_SCANS_CAP) {
      return { ok: false, reason: "今日广告加次已达上限" };
    }
    s.adGranted += 1;
    saveDaily(s);
    return { ok: true };
  }

  function canRetry() {
    var s = loadDaily();
    if (s.freeRetryUsed < FREE_RETRY) return { ok: true, kind: "free" };
    if (s.adRetryUsed < AD_RETRY_CAP) return { ok: true, kind: "ad" };
    return { ok: false, kind: "none", reason: "今日再试次数已用完" };
  }

  function consumeRetry(kind) {
    var s = loadDaily();
    if (kind === "free") s.freeRetryUsed += 1;
    else s.adRetryUsed += 1;
    saveDaily(s);
  }

  return {
    loadDaily: loadDaily,
    saveDaily: saveDaily,
    remainingScans: remainingScans,
    consumeScan: consumeScan,
    grantAdScan: grantAdScan,
    regularScans: regularScans,
    today: today,
    friendBalance: friendBalance,
    balanceVersion: function () { return balanceVersion; },
    setFriendBalance: setFriendBalance,
    canRetry: canRetry,
    consumeRetry: consumeRetry,
  };
}

module.exports = {
  createDaily: createDaily,
  shanghaiDate: shanghaiDate,
  DAILY_KEY: KEY,
  DAILY_LIMITS: { FREE_SCANS: FREE_SCANS, AD_SCANS_CAP: AD_SCANS_CAP, FREE_RETRY: FREE_RETRY, AD_RETRY_CAP: AD_RETRY_CAP },
};
