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

/** wxObj: 微信全局 wx（可为 null）；options: { storage?, now? } */
function createServices(wxObj, options) {
  options = options || {};
  var storage = options.storage || storageMod.createDefaultStorage(wxObj);
  var daily = dailyMod.createDaily({ storage: storage, now: options.now });
  var album = albumMod.createAlbum({ storage: storage, now: options.now });
  return {
    storage: storage,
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
