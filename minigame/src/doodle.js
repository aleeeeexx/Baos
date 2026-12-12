"use strict";

var colors = {
  bg: "#ffffff", panel: "#ffffff", panel2: "#b6eaff",
  text: "#201f25", muted: "#555668", accent: "#fff080", border: "#201f25",
  warn: "#a82250", link: "#165b8e", ok: "#08743c", flavor: "#201f25",
  pink: "#ffd0e7", green: "#86e892",
};
var rarity = {
  N: { bg: colors.green, fg: colors.text },
  R: { bg: colors.panel2, fg: colors.text },
  SR: { bg: colors.pink, fg: colors.text },
  SSR: { bg: colors.accent, fg: colors.text },
};

// 标题、宝贝和分享图都要保留画纸上的全部线条。
function fit(ctx, image, x, y, w, h) {
  if (!image || !image.width || !image.height) return false;
  var scale = Math.min(w / image.width, h / image.height);
  var dw = image.width * scale;
  var dh = image.height * scale;
  ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  return true;
}

// 固定笔迹，动画重绘时不会抖动。
function underline(ctx, x, y, w, color, thickness) {
  ctx.save();
  ctx.lineWidth = thickness || 4;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w * 0.46, y - 2);
  ctx.lineTo(x + w * 0.4, y + 1);
  ctx.lineTo(x + w, y - 1);
  ctx.stroke();
  ctx.restore();
}

function mystery(ctx, x, y, size) {
  ctx.save();
  ctx.strokeStyle = "#637288";
  ctx.lineWidth = Math.max(1.5, size / 50);
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.ellipse(x, y, size * 0.43, size * 0.41, -0.25, 0, Math.PI * 2);
  ctx.fillStyle = "#eff8ff";
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = colors.muted;
  ctx.font = "bold " + Math.round(size * 0.48) + "px " + font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("?", x, y);
  ctx.restore();
}

var font = '"Kaiti SC", "KaiTi", "STKaiti", "AR PL KaitiM GB", "PingFang SC", sans-serif';
module.exports = { colors: colors, rarity: rarity, font: font, fit: fit, underline: underline, mystery: mystery };
