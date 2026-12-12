// 百宝册未收录状态：从白纸外缘找背景。只在同步素材时生成，手机端不做像素运算。
import puppeteer from "puppeteer-core";
import { existsSync } from "node:fs";

function drawSilhouette(img, radius) {
  const size = 256;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const scale = size / Math.max(img.width, img.height);
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const { width: w, height: h } = canvas;
  ctx.drawImage(img, 0, 0, w, h);
  const frame = ctx.getImageData(0, 0, w, h);
  const rgba = frame.data;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) {
    const p = i * 4;
    ink[i] = Math.min(rgba[p], rgba[p + 1], rgba[p + 2]) < 178 ? 1 : 0;
  }

  // 同时沿横、纵方向加粗，封住圆珠笔的断线。填充后再从纸面方向收回来。
  function expand(mask, radius) {
    const row = new Uint8Array(mask.length);
    const result = new Uint8Array(mask.length);
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      const x = i % w;
      row.fill(1, i - Math.min(x, radius), i + Math.min(w - x - 1, radius) + 1);
    }
    for (let i = 0; i < row.length; i++) {
      if (!row[i]) continue;
      for (let j = i - radius * w; j <= i + radius * w; j += w) {
        if (j >= 0 && j < row.length) result[j] = 1;
      }
    }
    return result;
  }

  const edge = expand(ink, radius);
  const paper = new Uint8Array(ink.length);
  const queue = [];
  function visit(i) {
    if (!edge[i] && !paper[i]) {
      paper[i] = 1;
      queue.push(i);
    }
  }
  for (let x = 0; x < w; x++) {
    visit(x);
    visit(w * (h - 1) + x);
  }
  for (let y = 0; y < h; y++) {
    visit(y * w);
    visit(y * w + w - 1);
  }
  for (let j = 0; j < queue.length; j++) {
    const i = queue[j];
    if (i >= w) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
    if (i % w > 0) visit(i - 1);
    if (i % w < w - 1) visit(i + 1);
  }
  const outside = expand(paper, radius - 1);
  const border = expand(paper, radius + 2);
  for (let i = 0; i < ink.length; i++) {
    const x = i % w, y = Math.floor(i / w);
    const pencil = (x + y + Math.round(2 * Math.sin(y / 22))) % 9;
    const tone = border[i] ? 39 : pencil < 3 ? 85 : 66;
    rgba.set([tone, tone + 6, tone + 19, outside[i] ? 0 : 255], i * 4);
  }
  ctx.putImageData(frame, 0, 0);
  return canvas.toDataURL("image/png").split(",")[1];
}

export async function albumSilhouettes(creatures, images) {
  const executablePath = process.env.CHROME_PATH || [
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium", "/usr/bin/chromium-browser",
  ].find(p => existsSync(p));
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    const masks = {};
    for (const c of creatures) {
      const img = await page.evaluateHandle(async src => {
        const picture = new Image();
        picture.src = src;
        await picture.decode();
        return picture;
      }, images[c.image]);
      // 这两张的脸部外沿有较大的手绘缺口，需多封两像素。
      const radius = ["caiwu", "gumin-lv"].includes(c.id) ? 4 : 2;
      masks[c.id] = await page.evaluate(drawSilhouette, img, radius);
      await img.dispose();
    }
    return masks;
  } finally {
    await browser.close();
  }
}
