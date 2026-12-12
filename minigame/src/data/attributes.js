/**
 * 环境属性：同义词归一、匹配分、场景展示文案。
 * 规则见 docs/08-环境属性匹配方案.md。
 */
"use strict";

/** 旧四场景存档 / 兼容键 → 中文 */
var LEGACY_SCENE_LABEL = {
  subway: "地铁",
  office: "办公室",
  home: "家",
  street: "马路",
  unknown: "无法判断",
};

/**
 * 标准属性 ← 可归入的说法（小写比较前会 trim；中英文都小写化英文）。
 * 值是标准属性名。
 */
var SYNONYM_TO_ATTR = {
  工位: "工位",
  办公桌: "工位",
  电脑桌: "工位",
  desk: "工位",
  办公室工位: "工位",
  办公室: "办公室",
  办公区: "办公室",
  写字楼办公层: "办公室",
  办公楼: "办公室",
  会议室: "会议室",
  开会: "会议室",
  会议桌: "会议室",
  投影幕布: "会议室",
  老板办公室: "老板办公室",
  总办: "老板办公室",
  领导办公室: "老板办公室",
  老板椅: "老板椅",
  真皮大椅: "老板椅",
  地铁: "地铁",
  车厢: "地铁",
  地铁站台: "地铁",
  轨道交通: "地铁",
  吊环: "吊环",
  拉环: "吊环",
  扶手吊环: "吊环",
  拥挤: "拥挤",
  早高峰: "拥挤",
  人挤人: "拥挤",
  座位: "座位",
  座椅: "座位",
  地铁座位: "座位",
  手机: "手机",
  刷手机: "手机",
  文件: "文件",
  文件夹: "文件",
  文件堆: "文件",
  工牌: "工牌",
  胸牌: "工牌",
  领带: "领带",
  西装: "西装",
  正装: "西装",
  计算器: "计算器",
  发票: "发票",
  单据: "发票",
  家: "家",
  家里: "家",
  住宅室内: "家",
  客厅: "家",
  卧室: "家",
  沙发: "沙发",
  客厅沙发: "沙发",
  睡衣: "睡衣",
  家居服: "睡衣",
  外卖盒: "外卖盒",
  外卖袋: "外卖盒",
  打包盒: "外卖盒",
  薯片: "薯片",
  零食: "薯片",
  马路: "马路",
  街道: "马路",
  路边: "马路",
  人行道: "马路",
  路口: "路口",
  十字路口: "路口",
  红绿灯路口: "路口",
  红绿灯: "红绿灯",
  交通灯: "红绿灯",
  商场: "商场",
  购物中心: "商场",
  购物袋: "购物袋",
  手提袋: "购物袋",
  招聘招牌: "招聘招牌",
  招聘广告: "招聘招牌",
  招工牌: "招聘招牌",
  房子: "房子",
  楼盘: "房子",
  售楼处外观: "房子",
  住宅区: "住宅区",
  小区: "住宅区",
  毛衣: "毛衣",
  针织衫: "毛衣",
  便当: "便当",
  饭盒: "便当",
  外卖: "外卖",
  送餐: "外卖",
  外卖箱: "外卖",
};

function normKey(s) {
  if (typeof s !== "string") return "";
  return s.trim().toLowerCase();
}

/** 单条说法 → 标准属性；对不上返回 null */
function resolveAttr(raw) {
  var k = normKey(raw);
  if (!k) return null;
  if (SYNONYM_TO_ATTR[k]) return SYNONYM_TO_ATTR[k];
  // 中文键在对象里是原文；再试 trim 后原文（非英文）
  var t = typeof raw === "string" ? raw.trim() : "";
  if (t && SYNONYM_TO_ATTR[t]) return SYNONYM_TO_ATTR[t];
  return null;
}

/**
 * 把 tags 与 environment 归一成标准属性列表（去重，保序）。
 */
function normalizeTags(tags, environment) {
  var raw = [];
  if (Array.isArray(tags)) {
    for (var i = 0; i < tags.length; i++) raw.push(tags[i]);
  }
  if (typeof environment === "string" && environment.trim()) raw.push(environment);
  var out = [];
  var seen = {};
  for (var j = 0; j < raw.length; j++) {
    var a = resolveAttr(raw[j]);
    if (!a || seen[a]) continue;
    seen[a] = true;
    out.push(a);
  }
  return out;
}

/**
 * 匹配分 = 命中属性的贴合程度之和。
 * creature.attributes: { 工位: 3, 办公室: 1, ... }
 */
function matchScore(creature, normalizedTags) {
  if (!creature || !creature.attributes) return 0;
  var tags = normalizedTags || [];
  var sum = 0;
  for (var i = 0; i < tags.length; i++) {
    var w = creature.attributes[tags[i]];
    if (typeof w === "number" && w > 0) sum += w;
  }
  return sum;
}

/** 展示用：旧四场景键 → 中文；其它原样（含 AI 的 environment） */
function sceneDisplayLabel(sceneOrEnv) {
  if (sceneOrEnv == null || sceneOrEnv === "") return "";
  var s = String(sceneOrEnv);
  if (LEGACY_SCENE_LABEL[s]) return LEGACY_SCENE_LABEL[s];
  return s;
}

/** 是否「无法判断」环境（识别结果层面） */
function isUnknownEnvironment(environment, tags) {
  var env = typeof environment === "string" ? environment.trim() : "";
  var low = env.toLowerCase();
  if (low === "unknown" || env === "无法判断" || env === "") {
    var normalized = normalizeTags(tags || [], "");
    return normalized.length === 0;
  }
  return false;
}

module.exports = {
  LEGACY_SCENE_LABEL: LEGACY_SCENE_LABEL,
  SYNONYM_TO_ATTR: SYNONYM_TO_ATTR,
  resolveAttr: resolveAttr,
  normalizeTags: normalizeTags,
  matchScore: matchScore,
  sceneDisplayLabel: sceneDisplayLabel,
  isUnknownEnvironment: isUnknownEnvironment,
};
