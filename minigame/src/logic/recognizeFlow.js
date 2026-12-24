// 有效选角和无法辨认的画面各扣一次。清晰无匹配、过期和失败响应不扣。
"use strict";

var spawn = require("./spawn");

function canStartRecognize(daily) {
  if (daily.remainingScans() <= 0) {
    return { ok: false, message: "今日扫描次数不足", next: "home" };
  }
  return { ok: true };
}

function handleRecognizeOutcome(daily, outcome, options) {
  options = options || {};
  var stillRecognizing = options.stillRecognizing !== false;
  if (!stillRecognizing) return { next: "ignored", consumed: false };
  if (!outcome || !outcome.ok) {
    return { next: "error", consumed: false, message: outcome ? outcome.message : undefined };
  }
  var result = outcome.result;
  var encounter = spawn.spawnCreature(result, options.rng);
  if (!encounter) {
    if (!spawn.isNoMatch(result)) {
      return { next: "error", consumed: false, message: "选角结果异常" };
    }
    if (result.environment !== "无法判断" && result.environment !== "未知" && result.environment !== "unknown" && result.scene !== "unknown") {
      return { next: "unknown", clearPhoto: true, consumed: false, result: result };
    }
  }
  // 验证成功后，带云端凭据的扫描由游戏在确认时统一计次。
  var consumed = !outcome.receipt && daily.consumeScan(false, outcome.scanDate);
  if (!encounter) {
    return { next: "unknown", consumed: consumed, result: result };
  }
  return { next: "encounter", consumed: consumed, result: result, encounter: encounter };
}

module.exports = {
  canStartRecognize: canStartRecognize,
  handleRecognizeOutcome: handleRecognizeOutcome,
};
