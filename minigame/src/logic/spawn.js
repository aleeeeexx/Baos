"use strict";

var data = require("../data/creatures");
var attr = require("../data/attributes");
var CATCH_ZONE_RATIO = data.CATCH_ZONE_RATIO;
function scanEnvironment(scan) {
  if (!scan) return "";
  if (typeof scan.environment === "string" && scan.environment.trim()) return scan.environment.trim();
  // 兼容旧四场景字段
  if (typeof scan.scene === "string" && scan.scene) {
    if (scan.scene === "unknown") return "无法判断";
    return attr.sceneDisplayLabel(scan.scene) || scan.scene;
  }
  return "";
}

function hasReason(scan) {
  return scan && typeof scan.reason === "string" && !!scan.reason.trim() && scan.reason.length <= 160;
}

function isNoMatch(scan) {
  return hasReason(scan) && scan.creatureId === null && !!scanEnvironment(scan);
}

function spawnCreature(scan, rng) {
  if (!hasReason(scan) || typeof scan.creatureId !== "string") return null;
  var chosen = data.getCreature(scan.creatureId);
  var env = scanEnvironment(scan);
  if (!chosen || chosen.isLimited || !env || env === "无法判断" || env === "未知" || env.toLowerCase() === "unknown") return null;
  if (chosen.triggerObjects && chosen.triggerObjects.some(function (flag) {
    return !Array.isArray(scan.objects) || scan.objects.indexOf(flag) < 0;
  })) return null;

  // 随机数仅用于相遇记录编号。
  if (rng === undefined) rng = Math.random;
  var encounter = {
    encounterId: "enc_" + Date.now() + "_" + Math.floor(rng() * 1e6),
    creature: chosen,
    scene: env,
    environment: env,
    tags: scan.tags || [],
    reason: scan.reason.trim(),
    createdAt: Date.now(),
  };
  if (scan.anchors && scan.anchors.length) encounter.anchors = scan.anchors;
  return encounter;
}

function catchZoneRatio(rarity) {
  return CATCH_ZONE_RATIO[rarity];
}

/**
 * 捕捉判定，与浏览器版 main.ts renderCatch 的 stop() 一致：
 * 成功区居中，zoneStart = (1 - ratio) / 2，指针位置 pos 落在 [zoneStart, zoneStart + ratio] 内即成功。
 */
function isCatchHit(pos, rarity) {
  var ratio = catchZoneRatio(rarity);
  var zoneStart = (1 - ratio) / 2;
  return pos >= zoneStart && pos <= zoneStart + ratio;
}

module.exports = {
  spawnCreature: spawnCreature,
  catchZoneRatio: catchZoneRatio,
  isCatchHit: isCatchHit,
  isNoMatch: isNoMatch,
};
