/**
 * 识别结果处理与扣次数规则（可测试的逻辑）。
 *
 * outcome 形状：
 *   { ok: true, result: { environment?, tags?, scene?, confidence, objects } }
 *   { ok: false, reason, message }
 *
 * 无法判断：scene==="unknown" 或 isUnknownEnvironment；扣次数并走 unknown。
 * 能识别但候选为空（理论上兜底后很少）：也走 unknown。
 */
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
  var before = daily.remainingScans();
  daily.consumeScan();
  var consumed = daily.remainingScans() < before;
  var result = outcome.result;
  if (spawn.isUnknownScan(result)) {
    return { next: "unknown", consumed: consumed, result: result };
  }
  var encounter = spawn.spawnCreature(result, options.rng);
  if (!encounter) {
    return { next: "unknown", consumed: consumed, result: result };
  }
  return { next: "encounter", consumed: consumed, result: result, encounter: encounter };
}

module.exports = {
  canStartRecognize: canStartRecognize,
  handleRecognizeOutcome: handleRecognizeOutcome,
};
