/**
 * Phase 4：小游戏取图与压缩。
 *
 * - 取图：wx.chooseMedia（拍照 sourceType ["camera"]，相册 sourceType ["album"]）；
 *   旧基础库没有 chooseMedia 时退回同等接口 wx.chooseImage。
 *   取消或失败时回调 done(null)，留在扫描页。
 * - 压缩：长边不超过 MAX_EDGE（1024）。长边大于 1024 时按比例缩小；不超过 1024 时保持原尺寸，不放大。
 *   优先用 wx.compressImage 的 compressedWidth / compressedHeight（基础库 2.26.0+）；
 *   不可用或输出尺寸不符时，用离屏 Canvas 缩放并导出 JPEG。
 *   开发者工具里相册临时路径经常让 getImageInfo / readFile 失败，这时改用 createImage 画到离屏 Canvas，
 *   再用 toDataURL 取出字节（exportImageBytes）。
 *
 * 不依赖 DOM。所有微信接口通过参数 wxObj 传入，便于本地测试注入模拟实现。
 */
"use strict";

var MAX_EDGE = 1024;
var JPEG_QUALITY = 0.85;
/**
 * Phase 5：压缩过程的超时（毫秒）。getImageInfo / compressImage / 离屏 Canvas 一直不回调时，
 * 到时以 code "timeout" 失败，避免一直停在「识别中」。
 */
var COMPRESS_TIMEOUT_MS = 15000;

/**
 * 计算压缩后的尺寸。
 * 返回 { width, height, scale, resized }；尺寸无效时返回 null。
 */
function fitSize(width, height, maxEdge) {
  maxEdge = maxEdge || MAX_EDGE;
  width = Number(width);
  height = Number(height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  var longEdge = Math.max(width, height);
  var scale = Math.min(1, maxEdge / longEdge); // 只缩小，不放大
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale: scale,
    resized: scale < 1,
  };
}

function callWx(wxObj, name, opts) {
  return new Promise(function (resolve, reject) {
    if (!wxObj || typeof wxObj[name] !== "function") {
      reject(Object.assign(new Error("wx." + name + " 不可用"), { code: "unsupported" }));
      return;
    }
    var o = {};
    Object.keys(opts || {}).forEach(function (k) {
      o[k] = opts[k];
    });
    o.success = function (res) {
      resolve(res || {});
    };
    o.fail = function (err) {
      reject(err || new Error("wx." + name + " 失败"));
    };
    try {
      wxObj[name](o);
    } catch (e) {
      reject(e);
    }
  });
}

function isCancel(err) {
  var msg = err && (err.errMsg || err.message) ? String(err.errMsg || err.message) : "";
  return /cancel/i.test(msg);
}

/**
 * 取一张照片。source: "camera" | "album"。
 * done(photo)：photo = { tempFilePath, width?, height?, size?, source, api }；取消或失败时 done(null, err)。
 */
function pickPhoto(wxObj, source, done) {
  var finished = false;
  function finish(photo, err) {
    if (finished) return;
    finished = true;
    done(photo, err);
  }
  var src = source === "album" ? "album" : "camera";

  function viaChooseImage() {
    callWx(wxObj, "chooseImage", { count: 1, sizeType: ["compressed", "original"], sourceType: [src] }).then(
      function (res) {
        var p = res.tempFilePaths && res.tempFilePaths[0];
        var f = res.tempFiles && res.tempFiles[0];
        if (!p && f) p = f.path;
        if (!p) return finish(null);
        finish({ tempFilePath: p, size: f && f.size, source: src, api: "chooseImage" });
      },
      function (err) {
        finish(null, err);
      }
    );
  }

  if (wxObj && typeof wxObj.chooseMedia === "function") {
    callWx(wxObj, "chooseMedia", { count: 1, mediaType: ["image"], sourceType: [src], sizeType: ["compressed", "original"] }).then(
      function (res) {
        var f = res.tempFiles && res.tempFiles[0];
        if (!f || !f.tempFilePath) return finish(null);
        finish({ tempFilePath: f.tempFilePath, width: f.width, height: f.height, size: f.size, source: src, api: "chooseMedia" });
      },
      function (err) {
        // 用户取消：不重试
        if (isCancel(err)) return finish(null, err);
        // 接口不支持（例如基础库过低）：退回 wx.chooseImage
        var msg = String((err && (err.errMsg || err.message)) || "");
        if ((err && err.code === "unsupported") || /not support|not a function|不支持/i.test(msg)) return viaChooseImage();
        finish(null, err);
      }
    );
  } else {
    viaChooseImage();
  }
}

function getImageInfo(wxObj, src) {
  return callWx(wxObj, "getImageInfo", { src: src }).then(function (info) {
    return { width: Number(info.width), height: Number(info.height), path: info.path || src, type: info.type };
  });
}

/** 离屏 Canvas 缩放并导出 JPEG。注意：第一次 wx.createCanvas() 是上屏画布，游戏启动时已创建，这里得到的是离屏画布。 */
function resizeWithCanvas(wxObj, src, target) {
  return new Promise(function (resolve, reject) {
    if (!wxObj || typeof wxObj.createCanvas !== "function") return reject(new Error("无离屏画布"));
    var canvas;
    try {
      canvas = wxObj.createCanvas();
    } catch (e) {
      return reject(e);
    }
    var img = null;
    if (!target && typeof wxObj.createImage === "function") img = wxObj.createImage();
    else if (typeof canvas.createImage === "function") img = canvas.createImage();
    else if (typeof wxObj.createImage === "function") img = wxObj.createImage();
    if (!img) return reject(new Error("无法创建图片对象"));
    img.onload = function () {
      try {
        // For placement, use the decoded display dimensions even if EXIF swaps the axes.
        if (!target) target = fitSize(img.width, img.height);
        if (!target) throw new Error("照片尺寸无效");
        canvas.width = target.width;
        canvas.height = target.height;
        var ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, target.width, target.height);
      } catch (e) {
        return reject(e);
      }
      var opts = { x: 0, y: 0, width: target.width, height: target.height, destWidth: target.width, destHeight: target.height, fileType: "jpg", quality: JPEG_QUALITY };
      if (typeof canvas.toTempFilePath === "function") {
        opts.success = function (r) {
          resolve(r.tempFilePath);
        };
        opts.fail = reject;
        try {
          canvas.toTempFilePath(opts);
        } catch (e) {
          reject(e);
        }
      } else if (typeof wxObj.canvasToTempFilePath === "function") {
        opts.canvas = canvas;
        callWx(wxObj, "canvasToTempFilePath", opts).then(function (r) {
          resolve(r.tempFilePath);
        }, reject);
      } else {
        reject(new Error("无法导出图片"));
      }
    };
    img.onerror = function (e) {
      reject(e || new Error("图片加载失败"));
    };
    img.src = src;
  });
}

function compressImageApi(wxObj, src, target) {
  return callWx(wxObj, "compressImage", {
    src: src,
    quality: Math.round(JPEG_QUALITY * 100),
    compressedWidth: target.width,
    compressedHeight: target.height,
  }).then(function (r) {
    if (!r.tempFilePath) throw new Error("compressImage 没有返回文件");
    return r.tempFilePath;
  });
}

function compressTimeoutError() {
  return Object.assign(new Error("处理照片超时"), { code: "timeout" });
}

function withTimeout(promise, timeoutMs) {
  return new Promise(function (resolve, reject) {
    var settled = false;
    var timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      reject(compressTimeoutError());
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

/**
 * 压缩照片（带超时）。photo 可以是路径字符串或 pickPhoto 返回的对象。
 * options: { maxEdge?, timeoutMs? }，timeoutMs 默认 COMPRESS_TIMEOUT_MS。
 * 返回 Promise<{ path, width, height, originalWidth, originalHeight, resized, method }>
 * 读不到图片时报错（调用方按 bad_image 处理）；超时以 code "timeout" 失败。
 */
function compressPhoto(wxObj, photo, options) {
  options = options || {};
  var src = typeof photo === "string" ? photo : photo && (photo.tempFilePath || photo.path);
  if (!src) return Promise.reject(Object.assign(new Error("没有照片"), { code: "bad_image" }));
  var timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : COMPRESS_TIMEOUT_MS;
  return withTimeout(compressPhotoInner(wxObj, src, options), timeoutMs);
}

function compressPhotoInner(wxObj, src, options) {
  var maxEdge = options.maxEdge || MAX_EDGE;

  return getImageInfo(wxObj, src).then(
    function (info) {
      var target = fitSize(info.width, info.height, maxEdge);
      if (!target) throw Object.assign(new Error("照片尺寸无效"), { code: "bad_image" });
      var base = { originalWidth: info.width, originalHeight: info.height };
      if (!target.resized) {
        // 长边不超过 1024：保持原图，不放大、不重采样
        return Object.assign({ path: src, width: info.width, height: info.height, resized: false, method: "none" }, base);
      }
      function check(path, method) {
        return getImageInfo(wxObj, path).then(function (out) {
          return { path: path, out: out, method: method };
        });
      }
      function ok(out) {
        return Math.max(out.width, out.height) <= maxEdge && out.width <= target.width + 1 && out.height <= target.height + 1;
      }
      var attempt = typeof wxObj.compressImage === "function"
        ? compressImageApi(wxObj, src, target).then(function (p) {
            return check(p, "compressImage");
          }).catch(function () {
            return null;
          })
        : Promise.resolve(null);
      return attempt.then(function (r) {
        if (r && ok(r.out)) {
          return Object.assign({ path: r.path, width: r.out.width, height: r.out.height, resized: true, method: r.method }, base);
        }
        return resizeWithCanvas(wxObj, src, target).then(function (p) {
          return check(p, "canvas");
        }).then(function (r2) {
          if (!ok(r2.out)) throw Object.assign(new Error("压缩后尺寸仍超过限制"), { code: "compress_failed" });
          return Object.assign({ path: r2.path, width: r2.out.width, height: r2.out.height, resized: true, method: r2.method }, base);
        });
      });
    },
    function (err) {
      throw Object.assign(new Error("这张照片无法读取"), { code: "bad_image", cause: err });
    }
  );
}

function mimeOfPath(p) {
  var m = /\.([a-z0-9]+)(?:\?.*)?$/i.exec(String(p || ""));
  var ext = m ? m[1].toLowerCase() : "";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  return "image/jpeg";
}

var BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var BASE64_INDEX = null;

function base64Index() {
  if (BASE64_INDEX) return BASE64_INDEX;
  var table = [];
  var i;
  for (i = 0; i < 128; i++) table[i] = -1;
  for (i = 0; i < BASE64_CHARS.length; i++) table[BASE64_CHARS.charCodeAt(i)] = i;
  BASE64_INDEX = table;
  return table;
}

/** 把 base64（可带 data URL 前缀）解码成 ArrayBuffer。不使用 Node 的 Buffer。 */
function decodeBase64ToArrayBuffer(input) {
  var text = String(input || "");
  var comma = text.indexOf(",");
  if (text.indexOf("data:") === 0 && comma >= 0) text = text.slice(comma + 1);
  var clean = text.replace(/[^A-Za-z0-9+/]/g, "");
  var len = clean.length;
  if (!len || len % 4 === 1) throw new Error("图片数据无效");
  var padding = (4 - (len % 4)) % 4;
  var bufferLength = ((len + padding) * 3) / 4 - padding;
  var table = base64Index();
  var padded = clean + (padding === 2 ? "AA" : padding === 1 ? "A" : "");
  var bytes = new Uint8Array(bufferLength);
  var p = 0;
  var j;
  for (j = 0; j < padded.length; j += 4) {
    var n =
      (table[padded.charCodeAt(j)] << 18) |
      (table[padded.charCodeAt(j + 1)] << 12) |
      (table[padded.charCodeAt(j + 2)] << 6) |
      table[padded.charCodeAt(j + 3)];
    bytes[p++] = (n >> 16) & 255;
    if (p < bufferLength) bytes[p++] = (n >> 8) & 255;
    if (p < bufferLength) bytes[p++] = n & 255;
  }
  return bytes.buffer;
}

function mimeFromDataUrl(dataUrl) {
  var m = /^data:([^;,]+)/i.exec(String(dataUrl || ""));
  if (!m) return "";
  var mime = m[1].toLowerCase();
  if (mime === "image/jpg") return "image/jpeg";
  if (mime === "image/jpeg" || mime === "image/png" || mime === "image/webp") return mime;
  return "";
}

function sniffImageMime(buffer) {
  var u = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (u.length > 3 && u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return "image/jpeg";
  if (u.length > 8 && u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return "image/png";
  if (u.length > 12 && u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x46 && u[8] === 0x57 && u[9] === 0x45 && u[10] === 0x42 && u[11] === 0x50) return "image/webp";
  return "";
}

/** 读取文件为 ArrayBuffer。二进制读取失败时再试 base64（部分开发者工具只支持后者）。 */
function readFile(wxObj, path) {
  return new Promise(function (resolve, reject) {
    var fs = wxObj && typeof wxObj.getFileSystemManager === "function" ? wxObj.getFileSystemManager() : null;
    if (!fs || typeof fs.readFile !== "function") return reject(new Error("无法读取文件"));
    function succeed(data, asBase64) {
      if (asBase64 || typeof data === "string") {
        try {
          resolve(decodeBase64ToArrayBuffer(data));
        } catch (e) {
          reject(e);
        }
        return;
      }
      if (!data) return reject(new Error("读取文件失败"));
      resolve(data);
    }
    fs.readFile({
      filePath: path,
      success: function (res) {
        succeed(res && res.data, false);
      },
      fail: function (err) {
        fs.readFile({
          filePath: path,
          encoding: "base64",
          success: function (res) {
            succeed(res && res.data, true);
          },
          fail: function (err2) {
            reject(err2 || err || new Error("读取文件失败"));
          },
        });
      },
    });
  });
}

function createImageObj(wxObj) {
  if (wxObj && typeof wxObj.createImage === "function") {
    try {
      var direct = wxObj.createImage();
      if (direct) return direct;
    } catch (e) {}
  }
  if (wxObj && typeof wxObj.createCanvas === "function") {
    try {
      var canvas = wxObj.createCanvas();
      if (canvas && typeof canvas.createImage === "function") return canvas.createImage();
    } catch (e2) {}
  }
  return null;
}

function createDrawCanvas(wxObj, width, height) {
  var canvas = null;
  // 与压缩逻辑一致：游戏启动后再次 wx.createCanvas() 得到的是离屏画布。
  if (wxObj && typeof wxObj.createCanvas === "function") {
    try {
      canvas = wxObj.createCanvas();
    } catch (e) {
      canvas = null;
    }
  }
  if (!canvas && wxObj && typeof wxObj.createOffscreenCanvas === "function") {
    try {
      canvas = wxObj.createOffscreenCanvas({ type: "2d", width: width, height: height });
    } catch (e2) {
      try {
        canvas = wxObj.createOffscreenCanvas(width, height);
      } catch (e3) {
        canvas = null;
      }
    }
  }
  if (!canvas) return null;
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function canvasToDataUrl(canvas) {
  if (!canvas || typeof canvas.toDataURL !== "function") return "";
  try {
    var jpeg = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    if (jpeg && String(jpeg).indexOf("data:") === 0) return String(jpeg);
  } catch (e) {}
  try {
    var any = canvas.toDataURL();
    if (any) return String(any);
  } catch (e2) {}
  return "";
}

function loadDrawableImage(wxObj, src) {
  return new Promise(function (resolve, reject) {
    var img = createImageObj(wxObj);
    if (!img) return reject(new Error("无法创建图片对象"));
    var settled = false;
    function fail(err) {
      if (settled) return;
      settled = true;
      reject(err || new Error("图片加载失败"));
    }
    function succeed() {
      if (settled) return;
      var width = Number(img.width) || Number(img.naturalWidth);
      var height = Number(img.height) || Number(img.naturalHeight);
      if (!(width > 0) || !(height > 0)) return fail(Object.assign(new Error("照片尺寸无效"), { code: "bad_image" }));
      settled = true;
      resolve({ img: img, width: width, height: height });
    }
    img.onload = function () {
      var width = Number(img.width) || Number(img.naturalWidth);
      var height = Number(img.height) || Number(img.naturalHeight);
      if (width > 0 && height > 0) succeed();
      else setTimeout(succeed, 0);
    };
    img.onerror = function (e) {
      fail(e || new Error("图片加载失败"));
    };
    try {
      img.src = src;
    } catch (e) {
      fail(e);
    }
  });
}

/**
 * 不经过本地文件，把照片画到离屏 Canvas 再取出字节。
 * 开发者工具的 http://tmp、以及 getImageInfo/readFile 读不到的临时路径走这里。
 * 返回 Promise<{ bytes: ArrayBuffer, mime, width, height }>。
 */
function exportImageBytes(wxObj, src, options) {
  options = options || {};
  if (!src) return Promise.reject(Object.assign(new Error("没有照片"), { code: "bad_image" }));
  var timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : COMPRESS_TIMEOUT_MS;
  var maxEdge = options.maxEdge || MAX_EDGE;
  return withTimeout(exportImageBytesInner(wxObj, src, maxEdge), timeoutMs);
}

function exportImageBytesInner(wxObj, src, maxEdge) {
  return loadDrawableImage(wxObj, src).then(function (loaded) {
    var target = fitSize(loaded.width, loaded.height, maxEdge);
    if (!target) throw Object.assign(new Error("照片尺寸无效"), { code: "bad_image" });
    var canvas = createDrawCanvas(wxObj, target.width, target.height);
    if (!canvas) throw new Error("无离屏画布");
    var ctx = canvas.getContext("2d");
    if (!ctx || typeof ctx.drawImage !== "function") throw new Error("无法绘制照片");
    ctx.drawImage(loaded.img, 0, 0, target.width, target.height);
    var dataUrl = canvasToDataUrl(canvas);
    if (dataUrl) {
      var bytes = decodeBase64ToArrayBuffer(dataUrl);
      var mime = sniffImageMime(bytes) || mimeFromDataUrl(dataUrl) || "image/jpeg";
      return { bytes: bytes, mime: mime, width: target.width, height: target.height };
    }
    if (typeof canvas.toTempFilePath !== "function") throw new Error("无法导出图片");
    return new Promise(function (resolve, reject) {
      var opts = {
        x: 0,
        y: 0,
        width: target.width,
        height: target.height,
        destWidth: target.width,
        destHeight: target.height,
        fileType: "jpg",
        quality: JPEG_QUALITY,
        success: function (r) {
          readFile(wxObj, r && r.tempFilePath).then(function (bytes) {
            resolve({ bytes: bytes, mime: sniffImageMime(bytes) || "image/jpeg", width: target.width, height: target.height });
          }, reject);
        },
        fail: reject,
      };
      try {
        canvas.toTempFilePath(opts);
      } catch (e) {
        reject(e);
      }
    });
  });
}

module.exports = {
  MAX_EDGE: MAX_EDGE,
  JPEG_QUALITY: JPEG_QUALITY,
  COMPRESS_TIMEOUT_MS: COMPRESS_TIMEOUT_MS,
  fitSize: fitSize,
  pickPhoto: pickPhoto,
  compressPhoto: compressPhoto,
  exportDisplayFile: function (wxObj, src, timeoutMs) {
    return withTimeout(resizeWithCanvas(wxObj, src, null), timeoutMs || COMPRESS_TIMEOUT_MS);
  },
  readFile: readFile,
  exportImageBytes: exportImageBytes,
  mimeOfPath: mimeOfPath,
  isCancel: isCancel,
};
