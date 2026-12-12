/**
 * 存储适配层（Phase 2 引入，Phase 5 修复写入失败问题）。
 *
 * 逻辑模块只依赖这里的接口：{ getItem(key) -> string|null, setItem(key, value) }，
 * 语义与浏览器 localStorage 一致（不存在时返回 null，值是字符串）。
 * 不引用 document / localStorage / DOM。
 *
 * - 微信小游戏：createWxStorage(wx)，内部用 wx.getStorageSync / wx.setStorageSync
 * - 测试 / 无 wx 环境：createMemoryStorage()
 *
 * 注意：微信的 getStorageSync 在 key 不存在时返回 ""；这里统一转成 null。
 * 浏览器版存的是 JSON 字符串；为兼容以后可能直接存对象的情况，读到对象时转回 JSON 字符串。
 *
 * Phase 5 修复（Phase 2 记录的问题）：
 * 1. 写入失败后读到旧值：旧实现写入失败时把新值放进内存 fallback，但读取时先读 wx，
 *    wx 里还有旧值就直接返回旧值，导致同一次运行里扫描扣次 / 百宝册收录丢失。
 *    现在每个 key 在内存里保留「最近一次写入的值」，wx 写入失败或写入后回读不一致时，
 *    该 key 以内存中的新值为准；读取失败时也退回内存中的最近值。
 *
 * Phase 5 第一次审核后的修复（读取失败）：
 * 3. 读取失败被当成「没有记录」：旧实现读取失败且本次运行没有已知值时返回 null，每日次数因此写入全新记录，
 *    百宝册在下一次收录时被空数据覆盖。现在提供 readItem(key)，读取失败且不知道存储里原来是什么时返回
 *    { ok: false }，与「确实没有记录」（{ ok: true, value: null }）区分。此时 setItem 不写 wx，只把新值记在内存
 *    （deferred）。读取恢复后，readItem 返回存储里的值以及内存里的新值 unsynced，由每日次数 / 百宝册逻辑合并后
 *    调用 commitMerged 写回。
 * 4. 读取失败状态被其它 key 读取成功清掉：readFailed 改为按 key 记录，只有这个 key 再次读取成功才清除。
 *
 * 2. 写入失败静默：现在存储对象提供 getStatus()，写入失败 / 读取失败 / 只能用内存存储时
 *    degraded = true 并给出提示文案；之后写入成功会尝试把内存中的新值补写回 wx，
 *    全部补写成功后 degraded 恢复为 false。界面据此显示提示条（见 game.js）。
 *    setItem 返回 true 表示已写入 wx，false 表示只保存在本次运行的内存中。
 */
"use strict";

var WRITE_FAIL_MESSAGE = "存储写入失败：进度暂存内存，关闭后可能丢失";
var READ_FAIL_MESSAGE = "存储读取失败：已存进度不会被覆盖，恢复后载入";
var MEMORY_ONLY_MESSAGE = "无本地存储：进度只在本次运行中，关闭后丢失";

function normalize(v) {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v);
  } catch (e) {
    return null;
  }
}

function errText(e) {
  if (!e) return "";
  return String(e.errMsg || e.message || e);
}

function createMemoryStorage(initial, options) {
  options = options || {};
  var map = {};
  if (initial) {
    Object.keys(initial).forEach(function (k) {
      map[k] = String(initial[k]);
    });
  }
  // 没有 wx 存储可用而退回内存时，标记为非持久，便于界面提示
  var memoryOnly = !!options.memoryOnly;
  return {
    kind: "memory",
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
    },
    setItem: function (key, value) {
      map[key] = String(value);
      return true;
    },
    removeItem: function (key) {
      delete map[key];
    },
    /** 读取结果：{ ok: true, value } 或 { ok: false }（读取失败，不能当成没有记录） */
    readItem: function (key) {
      return { ok: true, value: this.getItem(key) };
    },
    commitMerged: function (key, value) {
      return this.setItem(key, value);
    },
    getStatus: function () {
      return {
        kind: "memory",
        persistent: !memoryOnly,
        degraded: memoryOnly,
        writeFailed: false,
        readFailed: false,
        pendingKeys: [],
        message: memoryOnly ? MEMORY_ONLY_MESSAGE : "",
      };
    },
    _dump: function () {
      return JSON.parse(JSON.stringify(map));
    },
  };
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function createWxStorage(wx) {
  if (!wx || typeof wx.getStorageSync !== "function" || typeof wx.setStorageSync !== "function") {
    throw new Error("createWxStorage 需要带 getStorageSync / setStorageSync 的 wx 对象");
  }
  var cache = {}; // key -> 本次运行最近一次写入 / 读到的字符串值
  var known = {}; // key -> true：本次运行里成功读到过（或成功写入过）这个 key，cache 可信
  var pending = {}; // key -> true：wx 写入失败，内存中的值比 wx 里的新，读取以内存为准
  var deferred = {}; // key -> true：还没成功读到过存储里的值时发生了写入，新值只在内存，等读到后再合并写回
  var mergedHold = {}; // key -> true：deferred 里的值已经是与存储合并后的结果，只是当时读取又失败没能写回，之后不要再合并一次
  var readFailedKeys = {}; // key -> true：这个 key 最近一次读取 wx 失败（只在这个 key 再次读取成功时清除）
  var writeFailed = false;
  var lastError = "";
  var plainKeys = {}; // key -> true：登记为「不需要合并」的 key
  var pendingCause = {}; // key -> "write" | "readback"：这个 key 进入 pending 的原因
  var plainDeferred = {}; // key -> true：deferred 的 key 由存储层在读取恢复后直接补写（不需要调用方合并），例如隐私同意
  var onDeferredRestored = null;

  function pendingKeys() {
    return Object.keys(pending);
  }

  function readWx(key) {
    try {
      var v = normalize(wx.getStorageSync(key));
      delete readFailedKeys[key];
      return { ok: true, value: v };
    } catch (e) {
      readFailedKeys[key] = true;
      lastError = errText(e);
      return { ok: false, value: null };
    }
  }

  /** 写入 wx 并回读确认。返回 true 表示 wx 里确实是这个值。失败原因记在 writeFailCause：write（写入抛错 / 回读不一致）或 readback（写入没抛错但读取失败，无法确认） */
  var writeFailCause = "";
  function writeWx(key, str) {
    writeFailCause = "";
    try {
      wx.setStorageSync(key, str);
    } catch (e) {
      lastError = errText(e);
      writeFailCause = "write";
      return false;
    }
    var r = readWx(key);
    if (!r.ok) {
      // 写入没有抛错但无法回读：不能确认，按未写入处理（内存值优先，不会读到旧值）。原因是读取失败
      writeFailCause = "readback";
      return false;
    }
    if (r.value !== str) {
      lastError = "写入后回读的值与写入值不一致";
      writeFailCause = "write";
      return false;
    }
    return true;
  }

  function markWritten(key) {
    known[key] = true;
    delete pending[key];
    delete deferred[key];
    delete mergedHold[key];
  }

  /** 尝试把之前写入失败的 key 补写回 wx（不包括还没读到存储值的 deferred key） */
  function flushPending(exceptKey) {
    pendingKeys().forEach(function (k) {
      if (k === exceptKey) return;
      if (writeWx(k, cache[k])) {
        delete pending[k];
        delete pendingCause[k];
      } else if (writeFailCause === "write") {
        pendingCause[k] = "write";
      }
    });
  }

  /**
   * Phase 6：不需要合并的 deferred key（隐私同意等）在读取恢复后由存储层补写。
   * 存储里已经是 "1" 而内存里不是时保留存储里的 "1"（同意过就不再提示）。
   */
  function flushPlainDeferred() {
    Object.keys(plainDeferred).forEach(function (k) {
      if (!hasOwn(deferred, k)) {
        delete plainDeferred[k];
        return;
      }
      var r = readWx(k);
      if (!r.ok) return;
      var v = cache[k];
      if (r.value === "1" && v !== "1") v = "1";
      delete deferred[k];
      delete mergedHold[k];
      delete plainDeferred[k];
      cache[k] = v;
      afterWrite(k, writeWx(k, v));
      if (hasOwn(pending, k)) pendingCause[k] = writeFailCause || "write";
    });
  }

  /**
   * 写入没抛错、但回读时读取失败而无法确认的 key（pending，原因 readback）：
   * 读取恢复后重新回读确认一次。存储里的值与内存中的值一致，说明写入已经生效，清除待确认状态。
   * 只读不写：不一致时保留待确认状态（内存值优先），等之后的写入再处理，不会覆盖存储里的数据。
   * 写入本身失败（原因 write）的 key 不在这里处理，仍按原来的规则等下一次写入成功时补写。
   */
  function reconfirmReadback() {
    pendingKeys().forEach(function (k) {
      if (pendingCause[k] !== "readback" || !hasOwn(cache, k)) return;
      var r = readWx(k);
      if (r.ok && r.value === cache[k]) {
        delete pending[k];
        delete pendingCause[k];
        known[k] = true;
      }
    });
  }

  function afterWrite(key, ok) {
    if (ok) {
      markWritten(key);
      delete pendingCause[key];
      if (pendingKeys().length > 0) flushPending(key);
      if (pendingKeys().length === 0) writeFailed = false;
      return true;
    }
    known[key] = true;
    pending[key] = true;
    pendingCause[key] = writeFailCause || "write";
    // 只有写入本身失败才算「写入失败」；写入没抛错但回读时读取失败，算「读取失败」
    if (pendingCause[key] === "write") writeFailed = true;
    return false;
  }

  /**
   * 读取一个 key，区分「没有记录」和「读取失败」。
   * 返回：
   *   { ok: true, value }                      读到了（value 为 null 表示确实没有记录）
   *   { ok: true, value, unsynced: string }    读到了存储里的值，但之前读取失败期间有只存在内存里的新值 unsynced，调用方需要合并后 commitMerged
   *   { ok: false, value }                    读取失败，且本次运行还不知道存储里原来是什么；value 是读取失败期间写入内存的值（可能为 null）
   */
  function readItem(key) {
    if (hasOwn(plainDeferred, key)) flushPlainDeferred();
    if (hasOwn(pending, key)) return { ok: true, value: cache[key] };
    if (hasOwn(deferred, key)) {
      var rd = readWx(key);
      if (!rd.ok) return { ok: false, value: cache[key], merged: hasOwn(mergedHold, key) };
      return { ok: true, value: rd.value, unsynced: cache[key], merged: hasOwn(mergedHold, key) };
    }
    var r = readWx(key);
    if (r.ok) {
      if (r.value !== null) cache[key] = r.value;
      else delete cache[key];
      known[key] = true;
      return { ok: true, value: r.value };
    }
    if (hasOwn(known, key)) {
      // 本次运行之前读到过：退回已知的最近值
      return { ok: true, value: hasOwn(cache, key) ? cache[key] : null, stale: true };
    }
    return { ok: false, value: null };
  }

  return {
    kind: "wx",
    readItem: readItem,
    getItem: function (key) {
      var r = readItem(key);
      if (r.unsynced !== undefined) return r.unsynced;
      return r.value;
    },
    setItem: function (key, value) {
      var str = String(value);
      if (hasOwn(deferred, key)) {
        // 还没读到存储里原来的值：继续只放内存，避免覆盖
        cache[key] = str;
        if (hasOwn(plainKeys, key)) plainDeferred[key] = true;
        return false;
      }
      if (!hasOwn(pending, key) && !hasOwn(known, key)) {
        var r = readWx(key);
        if (!r.ok) {
          // 不知道存储里原来是什么：不写入 wx，只记在内存，等读取恢复后由调用方合并
          cache[key] = str;
          deferred[key] = true;
          if (hasOwn(plainKeys, key)) plainDeferred[key] = true;
          return false;
        }
        known[key] = true;
      }
      cache[key] = str;
      return afterWrite(key, writeWx(key, str));
    },
    /**
     * 调用方已经把 deferred 的内存值与存储里的值合并后写入。
     * 写入前再确认一次能读到存储；读不到就不写，继续保留在内存。
     */
    commitMerged: function (key, value) {
      var str = String(value);
      if (hasOwn(deferred, key)) {
        var r = readWx(key);
        if (!r.ok) {
          cache[key] = str;
          mergedHold[key] = true;
          return false;
        }
        delete deferred[key];
        delete mergedHold[key];
      }
      cache[key] = str;
      return afterWrite(key, writeWx(key, str));
    },
    removeItem: function (key) {
      delete cache[key];
      delete pending[key];
      delete deferred[key];
      delete known[key];
      try {
        if (typeof wx.removeStorageSync === "function") wx.removeStorageSync(key);
        else wx.setStorageSync(key, "");
      } catch (e) {
        lastError = errText(e);
      }
    },
    /**
     * Phase 6：登记一个「不需要合并」的 key。它在读取失败期间写入的值只放内存，
     * 读取恢复后由存储层直接补写（在 getStatus / readItem 时检查），不必等调用方合并。
     */
    registerPlainKey: function (key) {
      plainKeys[key] = true;
      if (hasOwn(deferred, key)) plainDeferred[key] = true;
    },
    getStatus: function () {
      if (Object.keys(plainDeferred).length > 0) flushPlainDeferred();
      // Phase 6：之前读取失败的 key 若已不再被读取，恢复后状态会一直停留在「读取失败」。
      // 这里重新探测一次，读成功就清除该 key 的读取失败状态（只读，不写）。
      Object.keys(readFailedKeys).forEach(function (k) {
        readWx(k);
      });
      reconfirmReadback();
      var keys = pendingKeys();
      var deferredKeys = Object.keys(deferred);
      var readFailed = Object.keys(readFailedKeys).length > 0;
      // pending 的 key 全部是因为回读时读取失败而无法确认：原因是读取失败，不是写入失败
      var pendingReadbackOnly =
        keys.length > 0 &&
        keys.every(function (k) {
          return pendingCause[k] === "readback";
        });
      var realWriteFailed = keys.some(function (k) {
        return pendingCause[k] !== "readback";
      });
      var degraded = writeFailed || readFailed || keys.length > 0 || deferredKeys.length > 0;
      var message = "";
      if (realWriteFailed) message = WRITE_FAIL_MESSAGE;
      else if (readFailed || deferredKeys.length > 0 || pendingReadbackOnly) message = READ_FAIL_MESSAGE;
      return {
        kind: "wx",
        persistent: !degraded,
        degraded: degraded,
        writeFailed: realWriteFailed,
        readFailed: readFailed,
        readFailedKeys: Object.keys(readFailedKeys),
        pendingKeys: keys,
        deferredKeys: deferredKeys,
        lastError: lastError,
        message: message,
      };
    },
  };
}

/** 有可用的 wx 存储接口就用 wx，否则用内存存储（并标记为非持久，界面会提示） */
function createDefaultStorage(wx) {
  if (wx && typeof wx.getStorageSync === "function" && typeof wx.setStorageSync === "function") {
    return createWxStorage(wx);
  }
  return createMemoryStorage(null, { memoryOnly: true });
}

module.exports = {
  createMemoryStorage: createMemoryStorage,
  createWxStorage: createWxStorage,
  createDefaultStorage: createDefaultStorage,
  STORAGE_MESSAGES: {
    WRITE_FAIL: WRITE_FAIL_MESSAGE,
    READ_FAIL: READ_FAIL_MESSAGE,
    MEMORY_ONLY: MEMORY_ONLY_MESSAGE,
  },
};
