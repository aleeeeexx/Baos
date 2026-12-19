/**
 * 小游戏运行时的玩法服务：把存储适配层和每日次数、百宝册、识别流程接起来。
 * 不依赖 DOM / document / localStorage。
 */
"use strict";

var storageMod = require("../logic/storage");
var dailyMod = require("../logic/daily");
var albumMod = require("../logic/album");
var flow = require("../logic/recognizeFlow");
var spawn = require("../logic/spawn");

var TRIAL_FREE_SCANS = 30;

function getFreeScans(wxObj) {
  if (wxObj && typeof wxObj.getAccountInfoSync === "function") {
    try {
      var account = wxObj.getAccountInfoSync();
      if (account && account.miniProgram && account.miniProgram.envVersion === "trial") {
        return TRIAL_FREE_SCANS;
      }
    } catch (e) {
      // 版本信息不可用时沿用默认额度。
    }
  }
  return dailyMod.DAILY_LIMITS.FREE_SCANS;
}

/** wxObj: 微信全局 wx（可为 null）；options: { storage?, now? } */
function createServices(wxObj, options) {
  options = options || {};
  var storage = options.storage || storageMod.createDefaultStorage(wxObj);
  var freeScans = getFreeScans(wxObj);
  var daily = dailyMod.createDaily({ storage: storage, now: options.now, freeScans: freeScans });
  var album = albumMod.createAlbum({ storage: storage, now: options.now });
  return {
    storage: storage,
    freeScans: freeScans,
    daily: daily,
    album: album,
    remainingScans: function () {
      return daily.remainingScans();
    },
    canStartRecognize: function () {
      return flow.canStartRecognize(daily);
    },
    handleRecognizeOutcome: function (outcome, opts) {
      return flow.handleRecognizeOutcome(daily, outcome, opts);
    },
    spawnCreature: spawn.spawnCreature,
    catchZoneRatio: spawn.catchZoneRatio,
    isCatchHit: spawn.isCatchHit,
  };
}

module.exports = { createServices: createServices };
