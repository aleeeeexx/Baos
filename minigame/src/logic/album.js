/**
 * 百宝册 —— 移植自浏览器版 game/src/logic/album.ts。
 * 存储通过适配层注入，不直接用 localStorage。
 *
 * 存储读取失败且不知道原来的百宝册时，不当成空百宝册，也不写存储；本次运行的新收录先记在内存，
 * 读取恢复后与存储里原来的百宝册合并（Phase 5 第一次审核后修复）。
 */
"use strict";

var CREATURES = require("../data/creatures").CREATURES;

var KEY = "baos_album_v1";

/** options: { storage, now?: () => number } */
function createAlbum(options) {
  var storage = options.storage;
  var now = options.now || function () {
    return Date.now();
  };
  if (!storage) throw new Error("createAlbum 需要 storage");

  function readStored() {
    if (typeof storage.readItem === "function") return storage.readItem(KEY);
    return { ok: true, value: storage.getItem(KEY) };
  }

  function commit(album) {
    if (typeof storage.commitMerged === "function") storage.commitMerged(KEY, JSON.stringify(album));
    else storage.setItem(KEY, JSON.stringify(album));
  }

  function parseAlbum(raw) {
    if (!raw) return {};
    try {
      var o = JSON.parse(raw);
      return o && typeof o === "object" && !Array.isArray(o) ? o : {};
    } catch (e) {
      return {};
    }
  }

  function countOf(entry) {
    var n = entry ? Number(entry.count) : 0;
    return isFinite(n) && n > 0 ? n : 0;
  }

  /**
   * 读取失败期间的百宝册从空开始，只记录本次运行新收录的次数。
   * 恢复后合并：同一角色的次数相加；首次收录时间和场景优先保留存储里原来的。
   */
  function mergeAlbum(stored, session) {
    var out = {};
    Object.keys(stored).forEach(function (id) {
      out[id] = stored[id];
    });
    Object.keys(session).forEach(function (id) {
      var add = session[id];
      if (!add || typeof add !== "object") return;
      var prev = out[id];
      if (prev && typeof prev === "object") {
        var copy = {};
        Object.keys(prev).forEach(function (k) {
          copy[k] = prev[k];
        });
        copy.count = countOf(prev) + countOf(add);
        out[id] = copy;
      } else {
        out[id] = add;
      }
    });
    return out;
  }

  // 读取失败、还不知道存储里原来的百宝册时，本次运行使用的内存百宝册
  var unsyncedAlbum = null;
  var heldMerged = false;

  function loadAlbum() {
    var r = readStored();
    if (!r.ok) {
      // 读取失败且不知道存储里原来是什么：不能当成空百宝册
      if (unsyncedAlbum) {
        heldMerged = heldMerged || !!r.merged;
      } else if (r.value) {
        unsyncedAlbum = parseAlbum(r.value);
        heldMerged = !!r.merged;
      }
      if (!unsyncedAlbum) unsyncedAlbum = {};
      return unsyncedAlbum;
    }
    if (unsyncedAlbum || r.unsynced !== undefined) {
      var session = unsyncedAlbum || parseAlbum(r.unsynced);
      var merged = r.merged || (unsyncedAlbum && heldMerged) ? session : mergeAlbum(parseAlbum(r.value), session);
      unsyncedAlbum = null;
      heldMerged = false;
      commit(merged);
      return merged;
    }
    return parseAlbum(r.value);
  }

  function saveAlbum(album) {
    if (unsyncedAlbum) {
      var r = readStored();
      if (!r.ok) {
        unsyncedAlbum = album;
        heldMerged = heldMerged || !!r.merged;
        storage.setItem(KEY, JSON.stringify(album)); // 存储层在未读到原值前不会写 wx
        return;
      }
      var merged = heldMerged || r.merged ? album : mergeAlbum(parseAlbum(r.value), album);
      unsyncedAlbum = null;
      heldMerged = false;
      if (merged !== album) {
        Object.keys(album).forEach(function (k) {
          delete album[k];
        });
        Object.keys(merged).forEach(function (k) {
          album[k] = merged[k];
        });
      }
      commit(merged);
      return;
    }
    storage.setItem(KEY, JSON.stringify(album));
  }

  function addCatch(creatureId, scene) {
    var album = loadAlbum();
    var prev = album[creatureId];
    if (prev) {
      prev.count += 1;
      saveAlbum(album);
      return prev;
    }
    var entry = {
      creatureId: creatureId,
      count: 1,
      firstCaughtAt: now(),
      firstCaughtScene: scene,
    };
    album[creatureId] = entry;
    saveAlbum(album);
    return entry;
  }

  function ownedCount() {
    return Object.keys(loadAlbum()).length;
  }

  function progressText() {
    return ownedCount() + " / " + CREATURES.length;
  }

  return {
    loadAlbum: loadAlbum,
    saveAlbum: saveAlbum,
    addCatch: addCatch,
    ownedCount: ownedCount,
    progressText: progressText,
  };
}

module.exports = { createAlbum: createAlbum, ALBUM_KEY: KEY };
