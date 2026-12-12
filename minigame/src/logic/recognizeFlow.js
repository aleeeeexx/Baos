/**
 * 识别结果处理与扣次数规则（可测试的逻辑）。
 *
 * 对照浏览器版 game/src/main.ts：
 * - startRecognize：剩余次数 <= 0 时提示「今日扫描次数不足」并回首页，不发起识别。
 * - runRecognize：
 *     const outcome = await recognizePhoto(photo);
 *     if (screen.id !== "recognizing") return;          // 已离开识别中页面：什么都不做
 *     if (!outcome.ok) { go(error); return; }            // 失败 / 超时 / 网络错误：不扣次数
 *     consumeScan();                                     // 识别成功（包括 unknown）才扣
 *     if (result.scene === "unknown") go(unknown);
 *     const encounter = spawnCreature(result);
 *     if (!encounter) go(unknown);
 *     else go(encounter);
 *
 * outcome 形状与浏览器版 RecognizeOutcome 一致：
 *   { ok: true, result: { scene, confidence, objects } }
 *   { ok: false, reason, message }
 */
"use strict";

var spawn = require("./spawn");

/** 开始识别前的检查，对应 startRecognize */
function canStartRecognize(daily) {
  if (daily.remainingScans() <= 0) {
    return { ok: false, message: "今日扫描次数不足", next: "home" };
  }
  return { ok: true };
}

/**
 * 处理一次识别结果。
 * daily: createDaily() 返回的对象
 * outcome: 识别结果
 * options: { stillRecognizing?: boolean（默认 true，对应 screen.id === "recognizing"）, rng?: () => number }
 * 返回 { next: "ignored" | "error" | "unknown" | "encounter", consumed: boolean, message?, encounter? }
 */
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
  if (result.scene === "unknown") {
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
