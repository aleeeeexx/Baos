/**
 * 云函数 scan：接收压缩照片 → 调视觉模型 → 返回环境与选角结果 → 删除照片。
 *
 * SCAN_DIRECT_APPID 启用微信身份校验及压缩照片直传，关闭 fileID 和本地测试入口。
 *
 * 输入 event（二选一）：
 *   { fileID }        小游戏先用 wx.cloud.uploadFile 把压缩后的照片传到云存储 scan/ 目录，再调用本函数。
 *                     Phase 5：只接受 scan/ 目录下、文件名形如 <时间戳>-<随机数>.<扩展名> 的 fileID
 *                     （与客户端 recognize.js 生成的 cloudPath 一致）；其它 fileID 直接拒绝，不下载也不删除。
 *   { imageBase64 }   仅供本地联调 / 测试：直接传 base64 图片。
 *                     Phase 5：默认关闭，只有环境变量 SCAN_ALLOW_BASE64=1 时才接受（正式部署不要设置）。
 *
 * 部署时仍需做的限制（代码无法代替）：云存储权限只允许用户上传到 scan/ 目录、禁止客户端删除；
 * 给 scan/ 目录配置生命周期清理；对云函数做频率限制。见 cloudfunctions/README.md。
 *
 * 输出（与本地识别后端 game/server/scan-api.mjs 的响应体一致，另加 statusCode 和 deleted）：
 *   成功：{ statusCode: 200, environment, tags, objects, confidence, anchors?, elapsedMs, deleted }
 *   失败：{ statusCode, error, message, deleted }
 *     error 取值：bad_request / bad_image / download_failed / no_key / model_timeout /
 *                 model_network / model_busy / model_auth / model_error / bad_model_output / server_error
 *   失败时客户端提示重试，不扣扫描次数。
 *
 * 传 recentIds 数组时返回 creatureId 和 reason；objects 只保留
 *       delivery_rider / delivery_bag / delivery_box；忽略人脸；照片识别后删除。
 * 模型：正式通义 qwen3-vl-flash，开发测试可用智谱 glm-4.6v-flashx（见 core.js）。
 * API Key 只放云开发环境变量（VL_API_KEY / DASHSCOPE_API_KEY，或开发测试用 ZHIPU_API_KEY），不进客户端。
 */
"use strict";

var core = require("./core");

var cloudSdk = null;
function getCloud() {
  if (cloudSdk) return cloudSdk;
  // 延迟加载：本地测试时注入模拟 cloud，不需要安装 wx-server-sdk
  var cloud = require("wx-server-sdk");
  cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
  cloudSdk = cloud;
  return cloudSdk;
}

/**
 * 客户端上传路径：scan/<时间戳>-<随机数>.<扩展名>。
 * fileID 形如 cloud://<环境>.<存储桶>/scan/1733900000000-123456789.jpg
 */
var SCAN_FILE_RE = /^cloud:\/\/[A-Za-z0-9._-]+\/scan\/\d{10,}-\d{1,12}\.[A-Za-z0-9]{1,8}$/;

function isScanFileID(fileID) {
  return typeof fileID === "string" && SCAN_FILE_RE.test(fileID);
}

function base64Allowed(env) {
  var v = env && env.SCAN_ALLOW_BASE64 != null ? String(env.SCAN_ALLOW_BASE64).trim().toLowerCase() : "";
  return v === "1" || v === "true";
}

/**
 * deleteFile 结果是否表示删除成功。
 * 只有返回的 fileList 中 fileID 与请求一致的那一项 status === 0 才算成功；
 * 没有 fileList、没有 fileID 一致的项、status 缺失或非 0 都算失败。
 */
function deleteSucceeded(del, fileID) {
  if (!del || !Array.isArray(del.fileList)) return false;
  var item = null;
  for (var i = 0; i < del.fileList.length; i++) {
    if (del.fileList[i] && del.fileList[i].fileID === fileID) item = del.fileList[i];
  }
  return !!item && item.status === 0;
}

function decodeBase64(s) {
  if (typeof s !== "string" || !s) return null;
  var m = /^data:image\/[a-z0-9.+-]+;base64,/i.exec(s);
  if (m) s = s.slice(m[0].length);
  if (!/^[A-Za-z0-9+/=\s]+$/.test(s)) return null;
  try {
    return Buffer.from(s, "base64");
  } catch (e) {
    return null;
  }
}

/**
 * deps（测试可注入）：{ cloud, env, fetch, log }
 * 返回给小程序端的对象。
 */
async function main(event, context, deps) {
  deps = deps || {};
  event = event || {};
  var env = deps.env || process.env;
  if (env.SCAN_DIRECT_APPID) {
    return require("./direct").scan(event, deps.cloud || getCloud(), env, deps.fetch, deps.huntDb);
  }
  var log = deps.log || function () {};
  var rawFileID = typeof event.fileID === "string" && event.fileID ? event.fileID : "";
  // 只处理本游戏上传到 scan/ 目录的照片；其它 fileID 不下载、不删除
  var fileID = rawFileID && isScanFileID(rawFileID) ? rawFileID : "";
  var cloud = null;
  var result;
  var deleted = false;

  try {
    var image = null;
    if (rawFileID && !fileID) {
      result = { status: 400, body: { error: "bad_request", message: "fileID 不是本次扫描上传的照片" } };
    } else if (fileID) {
      try {
        cloud = deps.cloud || getCloud();
        var dl = await cloud.downloadFile({ fileID: fileID });
        image = dl && dl.fileContent;
      } catch (e) {
        result = { status: 502, body: { error: "download_failed", message: "读取上传的照片失败" } };
      }
    } else if (event.imageBase64 != null && base64Allowed(env)) {
      image = decodeBase64(event.imageBase64);
      if (!image) result = { status: 400, body: { error: "bad_image", message: "请上传 JPEG / PNG / WebP 图片" } };
    } else {
      result = { status: 400, body: { error: "bad_request", message: "缺少 fileID" } };
    }

    if (!result) {
      result = await core.recognizeImage(image, { env: env, fetch: deps.fetch, recentIds: event.recentIds });
    }
  } catch (e) {
    result = { status: 500, body: { error: "server_error", message: "后端内部错误" } };
  } finally {
    // 照片识别后删除：无论成功、失败、超时都尝试删除云存储里的照片
    if (fileID) {
      // Retry cleanup only, never upload or run the model a second time.
      for (var attempt = 0; attempt < 3 && !deleted; attempt++) {
        if (attempt) await new Promise(function (resolve) { setTimeout(resolve, 50 * attempt); });
        try {
          cloud = cloud || deps.cloud || getCloud();
          var del = await cloud.deleteFile({ fileList: [fileID] });
          deleted = deleteSucceeded(del, fileID);
        } catch (e) {
          deleted = false;
        }
      }
      if (!deleted) console.warn("[scan] temporary photo cleanup failed");
    }
    image = null;
  }

  var b = result.body || {};
  // 只记录结果与耗时，不记录图片、不记录 Key
  try {
    log(
      "[scan] " + result.status + " " +
        (b.environment || b.scene ? "env=" + (b.environment || b.scene) + " objects=" + JSON.stringify(b.objects) : "error=" + b.error) +
        " deleted=" + deleted + " " + (b.elapsedMs != null ? b.elapsedMs : "-") + "ms"
    );
  } catch (e) {}

  var out = { statusCode: result.status };
  Object.keys(b).forEach(function (k) {
    out[k] = b[k];
  });
  out.deleted = fileID ? deleted : null;
  return out;
}

exports.main = main;
exports._decodeBase64 = decodeBase64;
exports._isScanFileID = isScanFileID;
exports._deleteSucceeded = deleteSucceeded;
