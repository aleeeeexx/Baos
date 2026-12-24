/**
 * Phase 4：小游戏端识别调用。
 *
 * 流程（对照浏览器版 game/src/logic/scan.ts recognizePhoto）：
 *   压缩照片（长边 ≤ 1024）→ 交给后端识别 → 把后端响应转成 outcome。
 *   outcome 形状与浏览器版一致：
 *     { ok: true, result: { scene, confidence, objects } }
 *     { ok: false, reason: "timeout" | "network" | "server" | "bad_image", message }
 *
 * 后端两种（都不在客户端保存模型 Key）：
 *   - "local"（开发默认）：wx.request POST 到本地识别后端（game 的 Vite 开发 / 预览服务器，POST /api/scan，body 为图片二进制）。
 *   - "cloud"（正式）：wx.cloud.uploadFile 上传压缩照片 → wx.cloud.callFunction({ name: "scan" }) → 云函数识别后删除照片。
 *     directPhoto=true 时压缩后直接传给 scan，不写入云存储。
 *
 * Phase 5：
 *   - 压缩过程加超时（photo.js，默认 15 秒），超时按「识别超时了」处理，不扣次数。
 *   - 云模式客户端超时后，上传 / 云函数调用即使之后才完成，也不再继续调用云函数；
 *     上传完成后由客户端删除这张照片，避免照片留在云存储。
 *   config 可加 compressTimeoutMs。
 *
 * 开发时可用 globalThis.__BAOS_OPTIONS__.scan = { backend, endpoint, timeoutMs, cloudEnv } 切换。
 * 失败时不回退到模拟结果。
 */
"use strict";

var photoMod = require("./photo");

var LEGACY_SCENES = ["subway", "office", "home", "street", "unknown"];
var OBJECTS = ["delivery_rider", "delivery_bag", "delivery_box"];

/** 本地识别后端地址（开发用）。真机上 127.0.0.1 指向手机本身，需改成开发电脑的局域网地址并配置合法域名。 */
var DEFAULT_ENDPOINT = "http://127.0.0.1:5173/api/scan";

/** 客户端等待上限，与浏览器版一致（35 秒） */
var SCAN_TIMEOUT_MS = 35000;

var DEFAULT_CONFIG = {
  backend: "local",
  endpoint: DEFAULT_ENDPOINT,
  timeoutMs: SCAN_TIMEOUT_MS,
  cloudEnv: undefined,
  compressTimeoutMs: photoMod.COMPRESS_TIMEOUT_MS,
};

// 小游戏包独立运行，按同一规则复核服务端响应，只保留本次相遇所需的字段。
function withAnchors(result, raw) {
  if (!Array.isArray(raw)) return result;
  var anchors = [];
  for (var item of raw) {
    if (!item || !["keyboard", "strap", "sofa"].includes(item.kind)) continue;
    var box = item.box;
    if (!Array.isArray(box) || box.length !== 4) continue;
    var x = box[0], y = box[1], right = box[2], bottom = box[3];
    if (![x, y, right, bottom, item.confidence].every(inUnitRange)) continue;
    if (right <= x || bottom <= y) continue;
    anchors.push({ kind: item.kind, box: [x, y, right, bottom], confidence: item.confidence });
  }
  if (anchors.length) result.anchors = anchors;
  return result;
}

function inUnitRange(n) {
  return Number.isFinite(n) && n >= 0 && n <= 1;
}

function validResult(data) {
  if (!data || typeof data !== "object") return null;
  var confidence = typeof data.confidence === "number" ? data.confidence : 0;
  var objects = Array.isArray(data.objects)
    ? data.objects.filter(function (o) {
        return typeof o === "string" && OBJECTS.indexOf(o) !== -1;
      })
    : [];
  // 新格式
  if (typeof data.environment === "string" && data.environment.trim()) {
    var environment = data.environment.trim();
    if (environment.toLowerCase() === "unknown" || environment === "未知") environment = "无法判断";
    var tags = Array.isArray(data.tags)
      ? data.tags.filter(function (t) {
          return typeof t === "string" && t.trim();
        }).map(function (t) {
          return t.trim();
        })
      : [];
    var result = { environment: environment, tags: tags, confidence: confidence, objects: objects };
    if (data.creatureId === null || typeof data.creatureId === "string") result.creatureId = data.creatureId;
    if (typeof data.reason === "string") result.reason = data.reason;
    return withAnchors(result, data.anchors);
  }
  // 兼容旧 scene
  if (typeof data.scene === "string" && LEGACY_SCENES.indexOf(data.scene) !== -1) {
    var scene = data.scene;
    var envMap = { subway: "地铁", office: "办公室", home: "家", street: "马路", unknown: "无法判断" };
    var env = envMap[scene];
    var legacyTags = scene === "unknown" ? [] : [env];
    return withAnchors({ environment: env, tags: legacyTags, confidence: confidence, objects: objects, scene: scene }, data.anchors);
  }
  return null;
}

function fail(reason, message) {
  return { ok: false, reason: reason, message: message };
}

/** 后端错误 → outcome，对照 scan.ts */
function errorOutcome(status, data) {
  var err = data && typeof data === "object" ? data : {};
  if (err.error === "bad_image" || err.error === "bad_request") return fail("bad_image", "这张照片无法识别，请换一张");
  if (err.error === "model_timeout" || status === 504) return fail("timeout", "识别超时了");
  if (err.error === "friend_balance_empty") return fail("balance", "好友奖励余额已变化");
  if (err.error === "wechat_required") return fail("server", "微信身份校验失败（403）");
  if (err.error === "model_busy") return fail("server", "识别服务有点忙");
  return fail("server", "识别服务暂时不可用");
}

function parseBody(data) {
  if (typeof data === "string") {
    try {
      return JSON.parse(data);
    } catch (e) {
      return null;
    }
  }
  if (data && typeof ArrayBuffer !== "undefined" && data instanceof ArrayBuffer) {
    try {
      return JSON.parse(new TextDecoder("utf-8").decode(data));
    } catch (e) {
      return null;
    }
  }
  return data && typeof data === "object" ? data : null;
}

/** 把后端响应（HTTP 状态码 + 响应体）转成 outcome */
function outcomeFromResponse(status, data) {
  var body = parseBody(data);
  if (!(status >= 200 && status < 300)) return errorOutcome(status, body);
  // 云函数总是返回成功调用，业务状态放在 statusCode
  if (body && typeof body.statusCode === "number" && !(body.statusCode >= 200 && body.statusCode < 300)) {
    return errorOutcome(body.statusCode, body);
  }
  if (body && body.error) return errorOutcome(status, body);
  var result = validResult(body);
  if (!result) return fail("server", "识别结果异常");
  return { ok: true, result: result };
}

function isTimeoutError(err) {
  var msg = String((err && (err.errMsg || err.message)) || "");
  return /timeout|timed out/i.test(msg) || (err && err.code === "timeout");
}

// A round owns at most one network operation. Some Mini Game runtimes
// lack AbortController, so keep the cancellation state on that round.
function createScanControl() {
  return {
    cancelled: false,
    stop: null,
    cancel: function () {
      if (this.cancelled) return;
      this.cancelled = true;
      if (this.stop) this.stop();
      this.stop = null;
    },
  };
}

function cancelled() {
  return fail("cancelled", "已取消识别");
}

function abortTask(task) {
  try {
    if (task && typeof task.abort === "function") task.abort();
  } catch (e) {}
}

/** 本地后端：wx.request 发送图片二进制 */
function callLocal(wxObj, endpoint, bytes, mime, timeoutMs, control) {
  if (control.cancelled) return Promise.resolve(cancelled());
  return new Promise(function (resolve) {
    if (!wxObj || typeof wxObj.request !== "function") {
      resolve(fail("network", "网络连接失败"));
      return;
    }
    var settled = false;
    var task = null;
    var timer = setTimeout(function () {
      done(fail("timeout", "识别超时了"));
      abortTask(task);
    }, timeoutMs);
    control.stop = function () {
      done(cancelled());
      abortTask(task);
    };
    function done(outcome) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      control.stop = null;
      resolve(outcome);
    }
    try {
      task = wxObj.request({
        url: endpoint,
        method: "POST",
        data: bytes,
        header: { "content-type": mime || "image/jpeg", "X-Baos-Recent": JSON.stringify(control.recentIds || []) },
        timeout: timeoutMs,
        dataType: "json",
        responseType: "text",
        success: function (res) {
          done(outcomeFromResponse(res && res.statusCode, res && res.data));
        },
        fail: function (err) {
          done(isTimeoutError(err) ? fail("timeout", "识别超时了") : fail("network", "网络连接失败"));
        },
      });
    } catch (e) {
      done(fail("network", "网络连接失败"));
    }
  });
}

// Never surface raw SDK errors: they may include request data and identifiers.
function directCallFailure(err) {
  var msg = String((err && (err.errMsg || err.message)) || (typeof err === "string" ? err : ""));
  var code = err && (err.errCode || err.errno || err.code);
  if (!/^-?[1-9]\d{0,7}$/.test(String(code))) {
    var found = /(?:errCode|errno|code)\s*[:=]\s*(-?[1-9]\d{0,7})\b/i.exec(msg);
    code = found ? found[1] : "";
  }
  var hint = code ? "（" + code + "）" : "";
  if (isTimeoutError(err) || /timeout|timed out/i.test(msg)) return fail("timeout", "云端调用超时" + hint);
  if (/rate[ _-]?limit|quota|too many requests|频率限制|限流/i.test(msg))
    return fail("server", "云端请求受限" + hint);
  if (/(?:payload|request|body|data|size).{0,32}(?:too large|too long|exceed|size limit)|exceed.{0,20}size|大小超限/i.test(msg))
    return fail("bad_image", "发送的照片过大" + hint);
  if (/invalid env|env not found|cloud\.init|not initialized/i.test(msg))
    return fail("server", "云环境连接异常" + hint);
  if (/permission|unauthorized|denied|无权限/i.test(msg))
    return fail("server", "云端调用未获授权" + hint);
  if (/network|offline|request:fail|网络/i.test(msg)) return fail("network", "网络连接失败" + hint);
  return fail("server", "调用云函数失败" + (hint || "（C01）"));
}

function callDirect(wxObj, bytes, cfg, timeoutMs, control) {
  if (control.cancelled) return Promise.resolve(cancelled());
  if (!wxObj || !wxObj.cloud || typeof wxObj.cloud.callFunction !== "function") {
    return Promise.resolve(fail("server", "识别服务暂时不可用"));
  }
  if (!bytes || !bytes.byteLength || bytes.byteLength > photoMod.DIRECT_MAX_BYTES) {
    return Promise.resolve(fail("bad_image", "照片无法发送，请换一张较小的照片"));
  }
  var input = new Uint8Array(bytes);
  var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var parts = [];
  var chunk = "";
  for (var i = 0; i < input.length; i += 3) {
    var bits = (input[i] << 16) | (input[i + 1] << 8) | (input[i + 2] | 0);
    chunk += alphabet[bits >>> 18] + alphabet[(bits >>> 12) & 63] +
      (i + 1 < input.length ? alphabet[(bits >>> 6) & 63] : "=") +
      (i + 2 < input.length ? alphabet[bits & 63] : "=");
    if (chunk.length >= 8192) { parts.push(chunk); chunk = ""; }
  }
  parts.push(chunk);
  return new Promise(function (resolve) {
    var settled = false;
    var timer = setTimeout(function () { done(fail("timeout", "识别超时了")); }, timeoutMs);
    function done(value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      control.stop = null;
      resolve(value);
    }
    control.stop = function () { done(cancelled()); };
    var data = { photo: parts.join(""), recentIds: control.recentIds || [] };
    if (control.friendCode) data.friendCode = control.friendCode;
    if (control.useFriendScan) data.useFriendScan = true;
    cloudCall(wxObj.cloud, "callFunction", {
      name: "scan", config: { env: cfg.cloudEnv }, data: data
    }).then(function (res) {
      if (settled || control.cancelled) return;
      var outcome = outcomeFromResponse(200, res && res.result);
      if (!outcome.ok || (!data.useFriendScan && !data.friendCode)) return done(outcome);
      var body = res.result;
      if (data.friendCode) outcome.huntResult = body.huntResult;
      if (typeof body.scanDate === "string") outcome.scanDate = body.scanDate;
      var result = outcome.result;
      var billable = typeof result.creatureId === "string" ||
        (result.creatureId === null && result.environment === "无法判断");
      if (!billable) return done(outcome);
      var validId = function (id) { return typeof id === "string" && /^[a-f0-9]{32}$/.test(id); };
      if (data.useFriendScan) {
        if (!validId(body.friendCredit) || !validId(body.spendId) || !outcome.scanDate) {
          return done(fail("balance", "无法确认好友奖励"));
        }
        outcome.receipt = { friendAction: "spend", credit: body.friendCredit, spendId: body.spendId };
      } else if (validId(body.spendId) && outcome.scanDate) {
        outcome.receipt = { friendAction: "confirm", spendId: body.spendId };
      }
      // The game validates the encounter and checks cancellation before confirming.
      done(outcome);
    }, function (err) {
      done(directCallFailure(err));
    });
  });
}

// Same authenticated cloud environment as the photo scan, without sending a photo.
function friendStatus(wxObj, cfg, data, timeoutMs) {
  return withTimeout(cloudCall(wxObj.cloud, "callFunction", {
    name: "scan", config: { env: cfg.cloudEnv }, data: data
  }), timeoutMs || 6000).then(function (res) {
    if (!res || !res.result || res.result.statusCode !== 200) return null;
    return res.result;
  }, function () { return null; });
}

function withTimeout(promise, timeoutMs) {
  return new Promise(function (resolve, reject) {
    var settled = false;
    var timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      var e = new Error("timeout");
      e.code = "timeout";
      reject(e);
    }, timeoutMs);
    promise.then(
      function (v) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(v);
      },
      function (e) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

function cloudCall(cloud, name, opts, onTask) {
  return new Promise(function (resolve, reject) {
    var o = {};
    Object.keys(opts).forEach(function (k) {
      o[k] = opts[k];
    });
    o.success = resolve;
    o.fail = reject;
    try {
      var task = cloud[name](o);
      if (onTask) onTask(task);
      if (task && typeof task.then === "function") task.then(resolve, reject);
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * 云函数：上传压缩照片 → 调用 scan → 返回 outcome。云函数负责删除照片。
 *
 * 客户端超时（或提前失败）后本次识别作废（abandoned）：
 *   - 上传若在作废之后才完成：不再调用云函数，由客户端删除刚上传的照片；
 *   - 云函数调用若在作废之后才返回 / 失败：客户端再删一次这张照片（云函数正常执行时它自己也会删）。
 * 作废之前的失败沿用原逻辑：已拿到 fileID 时客户端尽力删除。
 */
function callCloud(wxObj, filePath, cfg, timeoutMs, control) {
  if (control.cancelled) return Promise.resolve(cancelled());
  var uploadTask;
  var cloud = wxObj && wxObj.cloud;
  if (!cloud || typeof cloud.uploadFile !== "function" || typeof cloud.callFunction !== "function") {
    return Promise.resolve(fail("server", "识别服务暂时不可用"));
  }
  // 云函数只接受 1–8 个字母或数字的扩展名；其它情况统一用 jpg（云函数按文件内容判断图片格式，不看扩展名）
  var ext = (/\.([a-z0-9]{1,8})$/i.exec(filePath) || [])[1] || "jpg";
  var cloudPath = "scan/" + Date.now() + "-" + Math.floor(Math.random() * 1e9) + "." + ext.toLowerCase();
  var envCfg = cfg.cloudEnv ? { env: cfg.cloudEnv } : undefined;
  var uploadedId = "";
  var abandoned = false;

  function deleteUploaded(id) {
    if (!id || typeof cloud.deleteFile !== "function") return;
    try {
      // deleteFile 可能返回 Promise；被拒绝时不能产生未处理的 rejection
      var ret = cloud.deleteFile({ fileList: [id], config: envCfg });
      if (ret && typeof ret.then === "function") {
        ret.then(
          function () {},
          function () {}
        );
      }
    } catch (e) {}
  }

  var run = cloudCall(cloud, "uploadFile", { cloudPath: cloudPath, filePath: filePath, config: envCfg },
    function (task) { uploadTask = task; }).then(function (up) {
    uploadTask = null;
    var id = (up && up.fileID) || "";
    if (abandoned) {
      // 超时后上传才完成：不调用云函数，删除这张照片
      deleteUploaded(id);
      throw Object.assign(new Error("abandoned"), { code: "abandoned" });
    }
    uploadedId = id;
    if (!uploadedId) throw new Error("上传失败");
    return cloudCall(cloud, "callFunction", { name: "scan", data: { fileID: uploadedId, recentIds: control.recentIds || [] }, config: envCfg }).then(
      function (res) {
        if (abandoned) deleteUploaded(uploadedId);
        return res;
      },
      function (err) {
        if (abandoned) deleteUploaded(uploadedId);
        throw err;
      }
    );
  });
  // 作废后 run 的后续失败不再向外抛（避免未处理的 rejection）
  run = run.then(
    function (v) {
      return v;
    },
    function (err) {
      if (abandoned) return null;
      throw err;
    }
  );

  // 超时时同步作废（不等 promise 回调），这样超时之后才完成的上传一定能看到 abandoned
  var timed = new Promise(function (resolve, reject) {
    var settled = false;
    function abandon(code) {
      if (settled) return;
      settled = true;
      abandoned = true;
      clearTimeout(timer);
      control.stop = null;
      abortTask(uploadTask);
      reject(Object.assign(new Error(code), { code: code }));
    }
    var timer = setTimeout(function () { abandon("timeout"); }, timeoutMs);
    control.stop = function () { abandon("cancelled"); };
    run.then(
      function (v) {
        if (settled) return;
        settled = true;
        control.stop = null;
        clearTimeout(timer);
        resolve(v);
      },
      function (e) {
        if (settled) return;
        settled = true;
        control.stop = null;
        clearTimeout(timer);
        reject(e);
      }
    );
  });

  return timed.then(
    function (res) {
      if (!res || !res.result || res.result.deleted !== true) deleteUploaded(uploadedId);
      return outcomeFromResponse(200, res && res.result);
    },
    function (err) {
      abandoned = true;
      // 超时或调用失败时，云函数可能没来得及删图；客户端尽力删除自己上传的照片
      deleteUploaded(uploadedId);
      if (control.cancelled) return cancelled();
      if (isTimeoutError(err)) return fail("timeout", "识别超时了");
      var msg = String((err && (err.errMsg || err.message)) || "");
      if (/request:fail|network|网络/i.test(msg)) return fail("network", "网络连接失败");
      return fail("server", "识别服务暂时不可用");
    }
  );
}

/**
 * 创建识别器：recognizer(photo, source, control?) -> Promise<outcome>
 * config: { backend?: "local" | "cloud", endpoint?, timeoutMs?, cloudEnv? }
 */
function createRecognizer(wxObj, config) {
  var cfg = {};
  Object.keys(DEFAULT_CONFIG).forEach(function (k) {
    cfg[k] = DEFAULT_CONFIG[k];
  });
  Object.keys(config || {}).forEach(function (k) {
    if (config[k] !== undefined) cfg[k] = config[k];
  });

  function sourcePath(photo) {
    if (typeof photo === "string") return photo;
    return (photo && (photo.tempFilePath || photo.path)) || "";
  }

  function sendBytes(bytes, mime, timeoutMs, control) {
    return callLocal(wxObj, cfg.endpoint, bytes, mime, timeoutMs, control);
  }

  function sendExported(src, timeoutMs, control) {
    if (control.cancelled) return Promise.resolve(cancelled());
    return photoMod.exportImageBytes(wxObj, src, { timeoutMs: Number(cfg.compressTimeoutMs) || undefined }).then(function (packed) {
      return sendBytes(packed.bytes, packed.mime, timeoutMs, control);
    });
  }

  // 开发者工具里的临时路径经常无法 readFile / getImageInfo。文件读失败时画到 Canvas 再取字节；
  // 压缩后的路径也画不出来时，再试原图路径。
  function sendLocalPhoto(path, original, timeoutMs, control) {
    function badImage(err) {
      if (typeof console !== "undefined") console.warn("照片无法读取");
      return fail("bad_image", "这张照片无法读取，请换一张");
    }
    return photoMod.readFile(wxObj, path).then(
      function (bytes) {
        return sendBytes(bytes, photoMod.mimeOfPath(path), timeoutMs, control);
      },
      function (err) {
        if (typeof console !== "undefined") console.warn("读取照片文件失败，改用画布导出");
        return sendExported(path, timeoutMs, control).then(null, function (exportErr) {
          if (original && original !== path) return sendExported(original, timeoutMs, control).then(null, badImage);
          return badImage(exportErr);
        });
      }
    );
  }

  function standardScan(photo, original, timeoutMs, control) {
    if (control.cancelled) return Promise.resolve(cancelled());
    return photoMod.compressPhoto(wxObj, photo, { timeoutMs: Number(cfg.compressTimeoutMs) || undefined }).then(
      function (c) {
        if (control.cancelled) return cancelled();
        if (cfg.backend === "cloud") return callCloud(wxObj, c.path, cfg, timeoutMs, control);
        return sendLocalPhoto(c.path, original, timeoutMs, control);
      },
      function (err) {
        if (err && err.code === "timeout") return fail("timeout", "识别超时了");
        if (cfg.backend === "cloud" || !original) {
          if (typeof console !== "undefined") console.warn("照片无法读取");
          return fail("bad_image", "这张照片无法读取，请换一张");
        }
        if (typeof console !== "undefined") console.warn("压缩照片失败，改用画布导出");
        return sendExported(original, timeoutMs, control).then(null, function (exportErr) {
          if (typeof console !== "undefined") console.warn("照片无法读取");
          return fail("bad_image", "这张照片无法读取，请换一张");
        });
      }
    );
  }

  return function recognize(photo, source, control) {
    control = control || createScanControl();
    if (control.cancelled) return Promise.resolve(cancelled());
    var timeoutMs = Number(cfg.timeoutMs) || SCAN_TIMEOUT_MS;
    var original = sourcePath(photo);
    if (cfg.backend === "cloud" && cfg.directPhoto) {
      // Keep retries strictly local. No preparation failure or timeout can
      // submit a second model request or fall through to cloud storage.
      return photoMod.prepareDirectPhoto(wxObj, photo, {
        control: control, alignPhoto: cfg.alignPhoto, timeoutMs: Number(cfg.compressTimeoutMs)
      }).then(function (packed) {
        return callDirect(wxObj, packed.bytes, cfg, timeoutMs, control).then(function (outcome) {
          if (cfg.alignPhoto && !packed.aligned && outcome.ok) delete outcome.result.anchors;
          return outcome;
        });
      }, function (err) {
        if (control.cancelled) return cancelled();
        if (err && err.code === "timeout") return fail("timeout", "处理照片超时，请重试");
        if (err && err.code === "size") return fail("bad_image", "压缩后照片仍太大，请换一张");
        if (err && err.code === "decode") return fail("bad_image", "无法解码照片，请试试相册里的截图");
        if (err && err.code === "missing_path") return fail("bad_image", "微信未返回照片路径，请重新选择");
        return fail("bad_image", "照片转为图片数据失败，请重新拍摄");
      });
    }
    if (!cfg.alignPhoto || !original) return standardScan(photo, original, timeoutMs, control);

    // Rasterize with the same decoder as the round photo. EXIF rotation and
    // mirroring must not be applied a second time by the recognition service.
    var limit = Number(cfg.compressTimeoutMs) || undefined;
    var cloud = cfg.backend === "cloud";
    var prepare = cloud ? photoMod.exportDisplayFile(wxObj, original, limit)
      : photoMod.exportImageBytes(wxObj, original, { timeoutMs: limit });
    return prepare.then(function (data) {
      return cloud ? callCloud(wxObj, data, cfg, timeoutMs, control) : sendBytes(data.bytes, data.mime, timeoutMs, control);
    }, function (err) {
      if (err && err.code === "timeout") return fail("timeout", "识别超时了");
      // Only local conversion failed. Submit once via the old path, ignoring
      // coordinates because this path may preserve orientation metadata.
      return standardScan(photo, original, timeoutMs, control).then(function (outcome) {
        if (outcome.ok) delete outcome.result.anchors;
        return outcome;
      });
    });
  };
}

module.exports = {
  SCENES: LEGACY_SCENES,
  LEGACY_SCENES: LEGACY_SCENES,
  DEFAULT_ENDPOINT: DEFAULT_ENDPOINT,
  SCAN_TIMEOUT_MS: SCAN_TIMEOUT_MS,
  DEFAULT_CONFIG: DEFAULT_CONFIG,
  validResult: validResult,
  outcomeFromResponse: outcomeFromResponse,
  createRecognizer: createRecognizer,
  createScanControl: createScanControl,
  friendStatus: friendStatus,
};
