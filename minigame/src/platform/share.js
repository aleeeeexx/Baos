/**
 * 小游戏转发 / 分享。
 *
 * 「晒一下」按钮走主动转发 wx.shareAppMessage（好友 / 群）。
 * 朋友圈不支持在游戏内主动拉起，只通过右上角菜单：wx.showShareMenu + wx.onShareTimeline。
 *
 * 所有微信接口通过参数 wxObj 传入，便于本地测试注入模拟实现。
 */
"use strict";

function buildShareTitle(payload) {
  payload = payload || {};
  var sceneLabel = payload.sceneLabel || "";
  var rarity = payload.rarity || "";
  var name = payload.name || "宝贝";
  if (sceneLabel && rarity) return "我在" + sceneLabel + "抓到了 " + rarity + " " + name + "！";
  if (sceneLabel) return "我在" + sceneLabel + "抓到了 " + name + "！";
  return "我在宝的梦抓到了 " + (rarity ? rarity + " " : "") + name + "！";
}

/**
 * 启用右上角转发 / 分享到朋友圈菜单，并设置被动分享文案。
 * options.getShareInfo?: () => { title?: string, query?: string, imageUrl?: string }
 */
function enableShareMenu(wxObj, options) {
  options = options || {};
  if (!wxObj) return { ok: false, reason: "当前环境不支持分享，请在微信小游戏中打开" };
  var getShareInfo =
    typeof options.getShareInfo === "function"
      ? options.getShareInfo
      : function () {
          return { title: "宝的梦：拍下现实，抓到丑萌宝贝" };
        };

  if (typeof wxObj.showShareMenu === "function") {
    try {
      wxObj.showShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
    } catch (e) {
      try {
        wxObj.showShareMenu();
      } catch (e2) {
        /* ignore */
      }
    }
  }

  if (typeof wxObj.onShareAppMessage === "function") {
    try {
      wxObj.onShareAppMessage(function () {
        var info = getShareInfo() || {};
        return {
          title: info.title || "宝的梦：拍下现实，抓到丑萌宝贝",
          imageUrl: info.imageUrl,
          query: info.query || "",
        };
      });
    } catch (e) {
      /* ignore */
    }
  }

  if (typeof wxObj.onShareTimeline === "function") {
    try {
      wxObj.onShareTimeline(function () {
        var info = getShareInfo() || {};
        return {
          title: info.title || "宝的梦：拍下现实，抓到丑萌宝贝",
          imageUrl: info.imageUrl,
          query: info.query || "",
        };
      });
    } catch (e) {
      /* ignore */
    }
  }

  return { ok: true };
}

/**
 * 主动拉起转发（好友 / 群）。朋友圈不能用此接口。
 * 返回 { ok, reason? }：ok 表示已成功调起分享面板；取消分享通常没有回调，不算失败。
 */
function shareAppMessage(wxObj, payload) {
  payload = payload || {};
  if (!wxObj || typeof wxObj.shareAppMessage !== "function") {
    return { ok: false, reason: "当前环境不支持分享，请在微信小游戏中打开" };
  }
  var title = payload.title || buildShareTitle(payload);
  try {
    wxObj.shareAppMessage({
      title: title,
      imageUrl: payload.imageUrl,
      query: payload.query || "",
    });
    return { ok: true, title: title };
  } catch (e) {
    return { ok: false, reason: "分享调起失败，请稍后再试" };
  }
}

module.exports = {
  buildShareTitle: buildShareTitle,
  enableShareMenu: enableShareMenu,
  shareAppMessage: shareAppMessage,
};
