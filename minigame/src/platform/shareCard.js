/**
 * 「晒一下」分享图：用离屏 Canvas 把宝贝形象、捕捉环境、文案和小游戏码合成一张图片。
 *
 * 分享图内容（750 × 1200）：
 *   顶部「宝 的 梦」；宝贝形象（与游戏内一致的占位 / 已有形象）；名字 + 稀有度；
 *   「捕捉环境：……」；文案「我在……抓到了 SSR 颠车之狼！」；底部小游戏码位置。
 *
 * 小游戏码：项目还没有正式小游戏码时，只画一个明确标注「小游戏码占位」的虚线框，
 * 不画任何看起来像二维码的图案。有正式码图片后，通过 options.qrImage 传入即可绘制。
 *
 * 导出：优先 canvas.toTempFilePath / wx.canvasToTempFilePath 得到临时文件；
 * 都没有时（例如浏览器里的本地验证）退回 toDataURL。导出失败会回调 ok: false，不假装成功。
 *
 * 不依赖 DOM；所有微信接口通过参数传入，便于本地测试注入模拟实现。
 */
"use strict";

var shareMod = require("./share");

var CARD_WIDTH = 750;
var CARD_HEIGHT = 1200;

var FONT_FAMILY = '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Noto Serif CJK SC", sans-serif';

var COLORS = {
  bg: "#1a1520",
  panel: "#2a2233",
  text: "#f4efe8",
  muted: "#b8a9c4",
  accent: "#ff6b4a",
  border: "#4a3f55",
  flavor: "#f0e6d8",
};

var RARITY_COLORS = {
  N: { bg: "#3a3f44", fg: "#9aa0a6" },
  R: { bg: "#243a55", fg: "#7eb6ff" },
  SR: { bg: "#3a2a55", fg: "#c9a0ff" },
  SSR: { bg: "#554820", fg: "#ffd166" },
};

var PLACEHOLDER_COLORS = ["#6bcB77", "#ff6b6b", "#4ecdc4", "#ffe66d", "#a29bfe", "#fd79a8", "#74b9ff", "#e17055"];

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function setFont(ctx, size, bold) {
  ctx.font = (bold ? "bold " : "") + size + "px " + FONT_FAMILY;
}

function hash(s) {
  var h = 0;
  s = String(s || "");
  for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

function wrapText(ctx, text, maxWidth) {
  var lines = [];
  var chars = Array.from(String(text));
  var line = "";
  for (var i = 0; i < chars.length; i++) {
    var ch = chars[i];
    if (line && ctx.measureText(line + ch).width > maxWidth) {
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  lines.push(line);
  return lines;
}

function ellipsize(ctx, text, maxWidth) {
  text = String(text);
  if (ctx.measureText(text).width <= maxWidth) return text;
  var chars = Array.from(text);
  while (chars.length > 0 && ctx.measureText(chars.join("") + "…").width > maxWidth) chars.pop();
  return chars.join("") + "…";
}

/**
 * 分享图上的文字内容。
 * payload: { sceneLabel, rarity, name, flavorText }
 * sceneLabel 已经是显示用的环境名（识别出的环境名，或旧场景键对应的地铁/办公室/家/马路）。
 */
function buildShareCardContent(payload) {
  payload = payload || {};
  var sceneLabel = payload.sceneLabel ? String(payload.sceneLabel) : "";
  var rarity = payload.rarity ? String(payload.rarity) : "";
  var name = payload.name ? String(payload.name) : "宝贝";
  return {
    brand: "宝 的 梦",
    name: name,
    rarity: rarity,
    sceneLabel: sceneLabel,
    sceneLine: sceneLabel ? "捕捉环境：" + sceneLabel : "",
    caption: shareMod.buildShareTitle({ sceneLabel: sceneLabel, rarity: rarity, name: name }),
    flavor: payload.flavorText ? "「" + payload.flavorText + "」" : "",
    qrPlaceholder: true,
    qrLabel: "小游戏码占位",
    qrNote: "正式小游戏码尚未生成",
    footer: "宝的梦 · 拍下现实，抓到丑萌宝贝",
  };
}

function drawPlaceholderFigure(ctx, c, x, y, w, h) {
  var u = w / 384;
  var bg = PLACEHOLDER_COLORS[Math.abs(hash(c.id || c.name)) % PLACEHOLDER_COLORS.length];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(u, h / 512);
  ctx.fillStyle = bg;
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 6;
  roundRectPath(ctx, 72, 140, 240, 260, 40);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(192, 150, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#111";
  ctx.beginPath();
  ctx.ellipse(162, 145, 14, 8, 0, 0, Math.PI * 2);
  ctx.ellipse(222, 145, 14, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(166, 147, 3, 0, Math.PI * 2);
  ctx.arc(226, 147, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(172, 178);
  ctx.quadraticCurveTo(192, 168, 212, 178);
  ctx.stroke();
  ctx.fillStyle = "#f4efe8";
  ctx.font = "bold 28px " + FONT_FAMILY;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(c.name || "", 192, 440);
  ctx.font = "16px " + FONT_FAMILY;
  ctx.fillStyle = "#ffd9a0";
  ctx.fillText("占位美术 · 后续替换", 192, 470);
  ctx.restore();
}

function drawCover(ctx, img, x, y, w, h) {
  var iw = img.width;
  var ih = img.height;
  var s = Math.max(w / iw, h / ih);
  var sw = w / s;
  var sh = h / s;
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
}

function text(ctx, str, x, y, size, color, align, bold) {
  setFont(ctx, size, !!bold);
  ctx.fillStyle = color;
  ctx.textAlign = align || "center";
  ctx.textBaseline = "middle";
  ctx.fillText(str, x, y);
}

/**
 * 在 ctx 上绘制分享图。调用方负责把画布设为 CARD_WIDTH × CARD_HEIGHT。
 * options:
 *   creature: 角色对象（id、name、rarity、flavorText）
 *   sceneLabel: 环境显示名
 *   image: 已加载的形象图（可选；没有时画占位形象）
 *   qrImage: 正式小游戏码图片（可选；没有时画明确标注的占位框）
 * 返回绘制内容 content，并附带 qrDrawn: "image" | "placeholder"。
 */
function drawShareCard(ctx, options) {
  options = options || {};
  var c = options.creature || {};
  var content = buildShareCardContent({
    sceneLabel: options.sceneLabel,
    rarity: c.rarity,
    name: c.name,
    flavorText: c.flavorText,
  });
  var W = CARD_WIDTH;
  var H = CARD_HEIGHT;

  ctx.save();
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  // 外框
  roundRectPath(ctx, 24, 24, W - 48, H - 48, 36);
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS.border;
  ctx.stroke();

  text(ctx, content.brand, W / 2, 86, 52, COLORS.text, "center", true);
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(W / 2 - 60, 122, 120, 6);

  // 宝贝形象（3:4）
  var artH = 560;
  var artW = artH * 0.75;
  var artX = (W - artW) / 2;
  var artY = 150;
  var img = options.image;
  var hasImg = !!(img && img.width > 0 && img.height > 0);
  ctx.save();
  roundRectPath(ctx, artX, artY, artW, artH, 30);
  ctx.clip();
  if (hasImg) drawCover(ctx, img, artX, artY, artW, artH);
  else drawPlaceholderFigure(ctx, c, artX, artY, artW, artH);
  ctx.restore();
  content.artSource = hasImg ? "image" : "placeholder";

  // 名字 + 稀有度
  var nameY = artY + artH + 52;
  setFont(ctx, 48, true);
  var nw = ctx.measureText(content.name).width;
  var rw = 0;
  if (content.rarity) {
    setFont(ctx, 30, true);
    rw = ctx.measureText(content.rarity).width + 36;
  }
  var total = nw + (rw ? 16 + rw : 0);
  var left = W / 2 - total / 2;
  text(ctx, content.name, left, nameY, 48, COLORS.text, "left", true);
  if (content.rarity) {
    var col = RARITY_COLORS[content.rarity] || RARITY_COLORS.N;
    var bx = left + nw + 16;
    roundRectPath(ctx, bx, nameY - 24, rw, 48, 14);
    ctx.fillStyle = col.bg;
    ctx.fill();
    text(ctx, content.rarity, bx + rw / 2, nameY, 30, col.fg, "center", true);
  }

  // 捕捉环境
  var y = nameY + 56;
  if (content.sceneLine) {
    setFont(ctx, 30, false);
    text(ctx, ellipsize(ctx, content.sceneLine, W - 120), W / 2, y, 30, COLORS.muted, "center", false);
  }

  // 文案
  y += 50;
  setFont(ctx, 40, true);
  var capLines = wrapText(ctx, content.caption, W - 120);
  if (capLines.length > 2) {
    setFont(ctx, 32, true);
    capLines = wrapText(ctx, content.caption, W - 120).slice(0, 3);
    for (var i = 0; i < capLines.length; i++) {
      text(ctx, capLines[i], W / 2, y + 20 + i * 42, 32, COLORS.flavor, "center", true);
    }
  } else {
    for (var j = 0; j < capLines.length; j++) {
      text(ctx, capLines[j], W / 2, y + 22 + j * 52, 40, COLORS.flavor, "center", true);
    }
  }
  content.captionLines = capLines;

  // 底部：小游戏码 + 说明
  var qrSize = 170;
  var qrX = W - 64 - qrSize;
  var qrY = H - 64 - qrSize;
  var qr = options.qrImage;
  if (qr && qr.width > 0 && qr.height > 0) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(qrX, qrY, qrSize, qrSize);
    ctx.drawImage(qr, qrX, qrY, qrSize, qrSize);
    content.qrDrawn = "image";
    content.qrPlaceholder = false;
  } else {
    ctx.save();
    roundRectPath(ctx, qrX, qrY, qrSize, qrSize, 16);
    ctx.fillStyle = COLORS.panel;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLORS.muted;
    if (typeof ctx.setLineDash === "function") ctx.setLineDash([12, 8]);
    ctx.stroke();
    if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
    ctx.restore();
    text(ctx, content.qrLabel, qrX + qrSize / 2, qrY + qrSize / 2 - 16, 28, COLORS.text, "center", true);
    text(ctx, content.qrNote, qrX + qrSize / 2, qrY + qrSize / 2 + 22, 20, COLORS.muted, "center", false);
    content.qrDrawn = "placeholder";
  }

  var infoX = 64;
  // 左下角文字列不能伸进小游戏码区域（留 24 间距）
  var infoW = qrX - 24 - infoX;
  var infoY = qrY + 30;
  if (content.flavor) {
    setFont(ctx, 26, false);
    var fl = wrapText(ctx, content.flavor, infoW).slice(0, 3);
    for (var k = 0; k < fl.length; k++) text(ctx, fl[k], infoX, infoY + k * 36, 26, COLORS.muted, "left", false);
    infoY += fl.length * 36 + 10;
  }
  // 页脚同样限制在小游戏码左侧（留 24 间距）：放不下时按宽度换行，而不是伸进小游戏码区域
  setFont(ctx, 24, false);
  var footerLines = wrapText(ctx, content.footer, infoW);
  var footerY = Math.min(infoY, qrY + qrSize - 16 - (footerLines.length - 1) * 32);
  for (var f = 0; f < footerLines.length; f++) {
    text(ctx, footerLines[f], infoX, footerY + f * 32, 24, COLORS.muted, "left", false);
  }
  content.footerLines = footerLines;
  content.infoMaxRight = infoX + infoW;
  ctx.restore();
  return content;
}

/**
 * 把画布导出成图片。done({ ok, path?, dataUrl?, reason? })。
 * dataUrl 为 true 表示 path 是 data: URL（只会出现在没有临时文件接口的环境，例如浏览器本地验证）。
 */
function exportCanvasImage(wxObj, canvas, done) {
  var finished = false;
  function finish(r) {
    if (finished) return;
    finished = true;
    done(r);
  }
  var failExport = function () {
    finish({ ok: false, reason: "分享图导出失败" });
  };
  if (!canvas) return finish({ ok: false, reason: "当前环境无法生成分享图" });
  var base = {
    x: 0,
    y: 0,
    width: canvas.width,
    height: canvas.height,
    destWidth: canvas.width,
    destHeight: canvas.height,
    fileType: "png",
  };
  function withCb(extra) {
    var o = {};
    Object.keys(base).forEach(function (k) {
      o[k] = base[k];
    });
    Object.keys(extra || {}).forEach(function (k) {
      o[k] = extra[k];
    });
    return o;
  }
  try {
    if (typeof canvas.toTempFilePath === "function") {
      canvas.toTempFilePath(
        withCb({
          success: function (r) {
            if (r && r.tempFilePath) finish({ ok: true, path: r.tempFilePath });
            else failExport();
          },
          fail: failExport,
        })
      );
      return;
    }
    if (wxObj && typeof wxObj.canvasToTempFilePath === "function") {
      wxObj.canvasToTempFilePath(
        withCb({
          canvas: canvas,
          success: function (r) {
            if (r && r.tempFilePath) finish({ ok: true, path: r.tempFilePath });
            else failExport();
          },
          fail: failExport,
        })
      );
      return;
    }
    if (typeof canvas.toDataURL === "function") {
      var url = canvas.toDataURL("image/png");
      if (typeof url === "string" && url.indexOf("data:image") === 0) {
        finish({ ok: true, path: url, dataUrl: true });
        return;
      }
    }
  } catch (e) {
    return failExport();
  }
  finish({ ok: false, reason: "当前环境无法导出分享图" });
}

/**
 * 生成分享图。
 * deps: { wx, createCanvas(): 离屏画布, creature, sceneLabel, image, qrImage }
 * done({ ok, canvas?, path?, dataUrl?, content?, reason? })
 */
function generateShareCard(deps, done) {
  deps = deps || {};
  var canvas = null;
  try {
    canvas = typeof deps.createCanvas === "function" ? deps.createCanvas() : null;
  } catch (e) {
    canvas = null;
  }
  if (!canvas || typeof canvas.getContext !== "function") {
    done({ ok: false, reason: "当前环境无法生成分享图" });
    return null;
  }
  var content;
  try {
    canvas.width = CARD_WIDTH;
    canvas.height = CARD_HEIGHT;
    var ctx = canvas.getContext("2d");
    if (typeof ctx.setTransform === "function") ctx.setTransform(1, 0, 0, 1, 0, 0);
    content = drawShareCard(ctx, deps);
  } catch (e) {
    done({ ok: false, reason: "分享图生成失败" });
    return canvas;
  }
  exportCanvasImage(deps.wx, canvas, function (r) {
    if (!r.ok) {
      done({ ok: false, canvas: canvas, content: content, reason: r.reason });
      return;
    }
    done({ ok: true, canvas: canvas, path: r.path, dataUrl: !!r.dataUrl, content: content });
  });
  return canvas;
}

module.exports = {
  CARD_WIDTH: CARD_WIDTH,
  CARD_HEIGHT: CARD_HEIGHT,
  buildShareCardContent: buildShareCardContent,
  drawShareCard: drawShareCard,
  exportCanvasImage: exportCanvasImage,
  generateShareCard: generateShareCard,
};
