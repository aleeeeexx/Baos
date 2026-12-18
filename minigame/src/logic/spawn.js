/**
 * 抽怪与捕捉成功区 —— 按环境属性匹配（docs/08）。
 * 不依赖 DOM / document / localStorage。
 */
"use strict";

var data = require("../data/creatures");
var attr = require("../data/attributes");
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

function weightedPickByScore(items, rng) {
  var total = 0;
  for (var i = 0; i < items.length; i++) total += items[i].score;
  if (total <= 0) return pickFrom(items, rng).creature;
  var r = rng() * total;
  for (var j = 0; j < items.length; j++) {
    r -= items[j].score;
    if (r <= 0) return items[j].creature;
  }
  return items[items.length - 1].creature;
}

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

function scanTags(scan) {
  if (scan && Array.isArray(scan.tags)) return scan.tags;
  // 旧四场景：把 scene 当标签来源，便于过渡期测试与 mock
  if (scan && typeof scan.scene === "string" && scan.scene && scan.scene !== "unknown") {
    return [attr.sceneDisplayLabel(scan.scene) || scan.scene];
  }
  return [];
}

function isUnknownScan(scan) {
  if (!scan) return true;
  if (scan.scene === "unknown") return true;
  return attr.isUnknownEnvironment(scanEnvironment(scan), scanTags(scan));
}

/**
 * 按属性匹配建怪池。返回 { creature, score }[]。
 * fallback=true 时表示无属性命中，已用兜底池（分均为 1）。
 */
function buildScoredPool(scan) {
  if (isUnknownScan(scan)) return { items: [], fallback: false, tags: [] };
  var env = scanEnvironment(scan);
  var tags = attr.normalizeTags(scanTags(scan), env);
  var hasRider = Array.isArray(scan.objects) && scan.objects.indexOf("delivery_rider") !== -1;
  var items = [];
  for (var i = 0; i < CREATURES.length; i++) {
    var c = CREATURES[i];
    if (c.isLimited) continue;
    if (c.triggerObjects && c.triggerObjects.indexOf("delivery_rider") !== -1) {
      if (!hasRider) continue;
      var riderScore = attr.matchScore(c, tags);
      items.push({ creature: c, score: riderScore > 0 ? riderScore : 1 });
      continue;
    }
    var score = attr.matchScore(c, tags);
    if (score > 0) items.push({ creature: c, score: score });
  }
  if (items.length > 0) return { items: items, fallback: false, tags: tags };
  // 兜底：全部非限定；外卖员规则仍生效
  for (var j = 0; j < CREATURES.length; j++) {
    var d = CREATURES[j];
    if (d.isLimited) continue;
    if (d.triggerObjects && d.triggerObjects.indexOf("delivery_rider") !== -1) {
      if (!hasRider) continue;
    }
    items.push({ creature: d, score: 1 });
  }
  return { items: items, fallback: true, tags: tags };
}

/** 兼容旧接口：返回 Creature[] */
function buildPool(scan) {
  return buildScoredPool(scan).items.map(function (x) {
    return x.creature;
  });
}

/** 按环境属性建怪池，再按稀有度权重 + 匹配分加权抽一只 */
function spawnCreature(scan, rng) {
  if (rng === undefined) rng = Math.random;
  if (isUnknownScan(scan)) return null;

  var built = buildScoredPool(scan);
  var items = built.items;
  if (items.length === 0) return null;

  var wanted = weightedPickRarity(rng);
  var byRarity = items.filter(function (x) {
    return x.creature.rarity === wanted;
  });
  var pool = byRarity.length > 0 ? byRarity : items;
  var chosen = built.fallback ? pickFrom(pool, rng).creature : weightedPickByScore(pool, rng);

  var env = scanEnvironment(scan);
  var encounter = {
    encounterId: "enc_" + Date.now() + "_" + Math.floor(rng() * 1e6),
    creature: chosen,
    scene: env || attr.sceneDisplayLabel(scan.scene) || "",
    environment: env,
    tags: built.tags,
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
  buildPool: buildPool,
  buildScoredPool: buildScoredPool,
  spawnCreature: spawnCreature,
  catchZoneRatio: catchZoneRatio,
  isCatchHit: isCatchHit,
  isUnknownScan: isUnknownScan,
};
