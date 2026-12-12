/**
 * 激励视频广告（看视频 +1 次、看视频再试）。
 *
 * 广告位 ID 需要在微信流量主后台创建后填入：
 *   1) 本文件顶部的 AD_UNIT_ID，或
 *   2) 启动前设置 globalThis.__BAOS_OPTIONS__.ads = { adUnitId: "你的广告位ID" }
 * 未配置时点击会提示暂不可用，不会假装看完、不会发放奖励。
 *
 * 发放规则按微信文档：
 *   onClose 且 (res === undefined 旧基础库 | res.isEnded === true) 才算完整观看。
 * 中途关闭、加载失败、接口不存在、没有广告位：不发放。
 */
"use strict";

/** 流量主激励视频广告位 ID。没有就留空，不要编造。 */
var AD_UNIT_ID = "";

function resolveAdUnitId(options) {
  options = options || {};
  if (options.adUnitId != null && String(options.adUnitId).trim() !== "") {
    return String(options.adUnitId).trim();
  }
  if (AD_UNIT_ID && String(AD_UNIT_ID).trim() !== "") return String(AD_UNIT_ID).trim();
  return "";
}

function isEndedClose(res) {
  // 与微信文档示例一致：旧基础库 res 为 undefined 视为已看完；新基础库看 isEnded
  return (res && res.isEnded) || res === undefined;
}

/**
 * 观看一条激励视频。结束后调用 callback({ ok, reason? })。
 * options: { adUnitId?: string }
 */
function watchRewardedVideo(wxObj, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = {};
  }
  options = options || {};
  if (typeof callback !== "function") throw new Error("watchRewardedVideo 需要 callback");

  var adUnitId = resolveAdUnitId(options);
  if (!adUnitId) {
    callback({
      ok: false,
      reason: "广告暂不可用：尚未配置广告位 ID。请在 minigame/src/platform/ads.js 的 AD_UNIT_ID，或 __BAOS_OPTIONS__.ads.adUnitId 中填写流量主激励视频广告位 ID。",
    });
    return;
  }

  if (!wxObj || typeof wxObj.createRewardedVideoAd !== "function") {
    callback({ ok: false, reason: "当前环境不支持激励视频广告，请在微信小游戏中打开" });
    return;
  }

  var ad;
  try {
    ad = wxObj.createRewardedVideoAd({ adUnitId: adUnitId });
  } catch (e) {
    callback({ ok: false, reason: "广告创建失败，请稍后再试" });
    return;
  }
  if (!ad) {
    callback({ ok: false, reason: "广告创建失败，请稍后再试" });
    return;
  }

  var settled = false;
  function finish(result) {
    if (settled) return;
    settled = true;
    try {
      if (typeof ad.offClose === "function") ad.offClose(onClose);
    } catch (e) {
      /* ignore */
    }
    try {
      if (typeof ad.offError === "function") ad.offError(onError);
    } catch (e) {
      /* ignore */
    }
    callback(result);
  }

  function onClose(res) {
    if (isEndedClose(res)) finish({ ok: true });
    else finish({ ok: false, reason: "需要完整观看视频才能获得奖励" });
  }

  function onError() {
    finish({ ok: false, reason: "广告加载失败，请稍后再试" });
  }

  try {
    if (typeof ad.onClose === "function") ad.onClose(onClose);
    if (typeof ad.onError === "function") ad.onError(onError);
  } catch (e) {
    finish({ ok: false, reason: "广告初始化失败，请稍后再试" });
    return;
  }

  function failUnavailable() {
    finish({ ok: false, reason: "广告暂时不可用，请稍后再试" });
  }

  function tryShow() {
    var p;
    try {
      p = ad.show();
    } catch (e) {
      failUnavailable();
      return;
    }
    if (!p || typeof p.then !== "function") return;
    p.catch(function () {
      if (settled) return;
      if (typeof ad.load !== "function") {
        failUnavailable();
        return;
      }
      Promise.resolve()
        .then(function () {
          return ad.load();
        })
        .then(function () {
          return ad.show();
        })
        .catch(function () {
          failUnavailable();
        });
    });
  }

  tryShow();
}

module.exports = {
  AD_UNIT_ID: AD_UNIT_ID,
  resolveAdUnitId: resolveAdUnitId,
  isEndedClose: isEndedClose,
  watchRewardedVideo: watchRewardedVideo,
};
