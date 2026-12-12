/**
 * 抽怪与捕捉成功区 —— 移植自浏览器版 game/src/logic/spawn.ts，规则不变。
 * 不依赖 DOM / document / localStorage。
 */
"use strict";

var data = require("../data/creatures");
var CATCH_ZONE_RATIO = data.CATCH_ZONE_RATIO;
var CREATURES = data.CREATURES;
var RARITY_SPAWN_WEIGHT = data.RARITY_SPAWN_WEIGHT;

function weightedPickRarity(rng) {
  var entries = Object.entries(RARITY_SPAWN_WEIGHT);
  var total = entries.reduce(function (s, e) {
    return s + e[1];
  }, 0);
  var r = rng() * total;
  for (var i = 0; i < entries.length; i++) {
    var rarity = entries[i][0];
    var w = entries[i][1];
    r -= w;
    if (r <= 0) return rarity;
  }
  return "N";
}

function pickFrom(arr, rng) {
  return arr[Math.floor(rng() * arr.length)];
}

/**
 * 按场景与关键目标建怪池（与 spawn.ts 同一筛选条件）。
 * 外卖员规则保持现状：triggerObjects 含 delivery_rider 的角色（铁胆机车虾）
 * 只在看到 delivery_rider 时加入候选池，不保证出现；没看到时不进池。
 */
function buildPool(scan) {
  if (scan.scene === "unknown") return [];
  var hasRider = scan.objects.includes("delivery_rider");
  return CREATURES.filter(function (c) {
    if (c.isLimited) return false;
    if (c.triggerObjects && c.triggerObjects.includes("delivery_rider")) {
      return hasRider;
    }
    return c.scenes.includes(scan.scene);
  });
}

/** 按场景与关键目标建怪池，再按稀有度权重抽一只 */
function spawnCreature(scan, rng) {
  if (rng === undefined) rng = Math.random;
  if (scan.scene === "unknown") return null;

  var pool = buildPool(scan);

  if (pool.length === 0) return null;

  var wanted = weightedPickRarity(rng);
  var byRarity = pool.filter(function (c) {
    return c.rarity === wanted;
  });
  var chosen = byRarity.length > 0 ? pickFrom(byRarity, rng) : pickFrom(pool, rng);

  return {
    encounterId: "enc_" + Date.now() + "_" + Math.floor(rng() * 1e6),
    creature: chosen,
    scene: scan.scene,
    createdAt: Date.now(),
  };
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
  buildPool: buildPool,
  spawnCreature: spawnCreature,
  catchZoneRatio: catchZoneRatio,
  isCatchHit: isCatchHit,
};
