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


function errText(err) {
  if (!err) return "";
  if (typeof err === "string") return err;
  return String(err.errMsg || err.message || "");
}

function isAuthDenied(err) {
  var t = errText(err).toLowerCase();
  return /auth\s*deny|auth denied|authorize|permission|privacy|denied|拒绝/.test(t);
}

/**
 * 保存分享图到相册（wx.saveImageToPhotosAlbum）。
 * done({ ok, reason?, denied?, unsupported? })：
 *   - 只有 success 回调才算 ok；
 *   - 接口不存在、没有图片文件、图片只是 data URL、用户拒绝相册权限、其它失败，都返回 ok: false 并给出明确原因。
 */
function saveImageToAlbum(wxObj, filePath, done) {
  var finished = false;
  function finish(r) {
    if (finished) return;
    finished = true;
    done(r);
  }
  if (!wxObj || typeof wxObj.saveImageToPhotosAlbum !== "function") {
    finish({ ok: false, unsupported: true, reason: "当前环境不支持保存到相册，图片未保存。请在微信小游戏中打开后再试" });
    return;
  }
  if (!filePath || typeof filePath !== "string" || filePath.indexOf("data:") === 0) {
    finish({ ok: false, reason: "分享图文件不可用，图片未保存" });
    return;
  }
  function doSave() {
    try {
      wxObj.saveImageToPhotosAlbum({
        filePath: filePath,
        success: function () {
          finish({ ok: true });
        },
        fail: function (err) {
          if (isAuthDenied(err)) {
            finish({
              ok: false,
              denied: true,
              reason: "没有相册权限，图片未保存。请在微信的设置中允许保存到相册后重试",
            });
          } else {
            finish({ ok: false, reason: "保存到相册失败，图片未保存，请稍后再试" });
          }
        },
      });
    } catch (e) {
      finish({ ok: false, reason: "保存到相册失败，图片未保存，请稍后再试" });
    }
  }
  // 之前拒绝过相册权限时，系统不会再弹授权框，先查设置并引导去设置页开启
  if (typeof wxObj.getSetting === "function") {
    try {
      wxObj.getSetting({
        success: function (res) {
          var auth = (res && res.authSetting) || {};
          if (auth["scope.writePhotosAlbum"] === false) {
            if (typeof wxObj.openSetting === "function") {
              try {
                wxObj.openSetting({
                  success: function (r2) {
                    var a2 = (r2 && r2.authSetting) || {};
                    if (a2["scope.writePhotosAlbum"]) doSave();
                    else
                      finish({
                        ok: false,
                        denied: true,
                        reason: "没有相册权限，图片未保存。请在微信的设置中允许保存到相册后重试",
                      });
                  },
                  fail: function () {
                    finish({
                      ok: false,
                      denied: true,
                      reason: "没有相册权限，图片未保存。请在微信的设置中允许保存到相册后重试",
                    });
                  },
                });
                return;
              } catch (e) {
                /* fallthrough */
              }
            }
            finish({
              ok: false,
              denied: true,
              reason: "没有相册权限，图片未保存。请在微信的设置中允许保存到相册后重试",
            });
            return;
          }
          doSave();
        },
        fail: function () {
          doSave();
        },
      });
      return;
    } catch (e) {
      /* fallthrough */
    }
  }
  doSave();
}

module.exports = {
  buildShareTitle: buildShareTitle,
  enableShareMenu: enableShareMenu,
  shareAppMessage: shareAppMessage,
  saveImageToAlbum: saveImageToAlbum,
};
