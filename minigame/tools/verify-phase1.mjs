#!/usr/bin/env node
/**
 * Phase 1 本地验证：模拟微信小游戏全局对象（wx、canvas），启动 minigame/game.js，
 * 确认不抛异常、首页画出标题和入口，并导出截图。
 *
 * 用法（在仓库任意目录）：
 *   node minigame/tools/verify-phase1.mjs [截图输出路径]
 * 默认截图：/workspace/baos-minigame-preview/phase1-home.png
 *
 * 依赖：game/node_modules 里的 puppeteer-core + 本机 google-chrome（无头）。
 * 原理：用无头 Chrome 打开一个最小适配页，适配页里创建 canvas，注入模拟的
 * wx（createCanvas / getSystemInfoSync / getWindowInfo / onTouchStart / onWindowResize），
 * 删除 document 之外小游戏不存在的假设并不需要，然后以普通脚本执行 game.js。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
const REPO = path.resolve(MINIGAME, "..");
const require = createRequire(path.join(REPO, "game", "package.json"));
const puppeteer = require("puppeteer-core");

const outPath = path.resolve(process.argv[2] || "/workspace/baos-minigame-preview/phase1-home.png");
const outDir = path.dirname(outPath);
fs.mkdirSync(outDir, { recursive: true });

// Phase 2 起 game.js 用 CommonJS require 引入 src/ 下的模块（微信小游戏原生支持 require）。
// 浏览器适配页没有 require，这里先用 esbuild 把 game.js 和它依赖的模块打成一个脚本再执行。
const esbuild = require("esbuild");
const bundled = await esbuild.build({
  entryPoints: [path.join(MINIGAME, "game.js")],
  bundle: true,
  write: false,
  format: "iife",
  platform: "neutral",
  target: "es2017",
  logLevel: "silent",
});
const gameSrc = bundled.outputFiles[0].text;

const SIZES = [
  { name: "iphone-se", width: 375, height: 667, dpr: 2, safeTop: 20, safeBottom: 0 },
  { name: "iphone-14", width: 390, height: 844, dpr: 3, safeTop: 47, safeBottom: 34 },
  { name: "android-small", width: 320, height: 568, dpr: 2, safeTop: 24, safeBottom: 0 },
  { name: "tablet-portrait", width: 768, height: 1024, dpr: 2, safeTop: 24, safeBottom: 0 },
];

function adapterHtml(size) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#000}canvas{display:block}
</style></head><body>
<canvas id="main"></canvas>
<script>
window.__errors = [];
window.addEventListener("error", function (e) { window.__errors.push(String(e.message || e.error)); });
(function () {
  var main = document.getElementById("main");
  var created = 0;
  var handlers = { touch: [], resize: [] };
  window.canvas = main; // 部分环境把上屏画布暴露为全局 canvas
  window.wx = {
    createCanvas: function () {
      created++;
      if (created === 1) return main;
      var c = document.createElement("canvas");
      return c;
    },
    getSystemInfoSync: function () {
      return {
        windowWidth: ${size.width}, windowHeight: ${size.height},
        screenWidth: ${size.width}, screenHeight: ${size.height},
        pixelRatio: ${size.dpr}, statusBarHeight: ${size.safeTop},
        safeArea: { top: ${size.safeTop}, bottom: ${size.height - size.safeBottom}, left: 0, right: ${size.width}, width: ${size.width}, height: ${size.height - size.safeTop - size.safeBottom} }
      };
    },
    getWindowInfo: function () { return this.getSystemInfoSync(); },
    onTouchStart: function (cb) { handlers.touch.push(cb); },
    onWindowResize: function (cb) { handlers.resize.push(cb); },
    __simulateTap: function (x, y) {
      handlers.touch.forEach(function (cb) { cb({ touches: [{ clientX: x, clientY: y }] }); });
    },
    __canvasCreateCount: function () { return created; }
  };
  main.style.width = "${size.width}px";
  main.style.height = "${size.height}px";
})();
</script>
<script>
${gameSrc.replace(/<\/script/gi, "<\\/script")}
</script>
</body></html>`;
}

const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"],
});

const results = [];
let failed = false;
try {
  for (const size of SIZES) {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
    page.on("console", (m) => { if (m.type() === "error") pageErrors.push("console: " + m.text()); });
    await page.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 1 });
    const htmlPath = path.join(outDir, `.adapter-${size.name}.html`);
    fs.writeFileSync(htmlPath, adapterHtml(size));
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
    await new Promise((r) => setTimeout(r, 200));

    const info = await page.evaluate(() => {
      const g = window.__BAOS_GAME__;
      const c = document.getElementById("main");
      // 抽样检查画布是否真的画了东西（非纯背景色）
      const ctx = c.getContext("2d");
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      const colors = new Set();
      for (let i = 0; i < data.length; i += 4 * 37) {
        colors.add(data[i] + "," + data[i + 1] + "," + data[i + 2]);
      }
      return {
        errors: window.__errors,
        started: !!g,
        canvasW: c.width,
        canvasH: c.height,
        scale: g ? g.scale : null,
        buttons: g ? g.buttons.map((b) => ({ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h })) : [],
        distinctColors: colors.size,
        createCount: window.wx.__canvasCreateCount(),
      };
    });

    // 模拟点击每个按钮中心和空白处，确认占位按钮不报错
    const tapErrorsBefore = pageErrors.length;
    if (info.started) {
      for (const b of info.buttons) {
        const cx = (b.x + b.w / 2) * info.scale;
        const cy = (b.y + b.h / 2) * info.scale;
        await page.evaluate((x, y) => window.wx.__simulateTap(x, y), cx, cy);
      }
      await page.evaluate(() => window.wx.__simulateTap(1, 1));
      await page.evaluate(() => window.wx.__simulateTap(undefined, undefined));
    }
    const taps = info.started ? await page.evaluate(() => window.__BAOS_GAME__.lastTap) : undefined;

    const ids = info.buttons.map((b) => b.id);
    const inBounds = info.buttons.every(
      (b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= size.width / info.scale + 0.01 && b.y + b.h <= size.height / info.scale + 0.01
    );
    const checks = {
      noException: pageErrors.length === 0 && info.errors.length === 0,
      started: info.started,
      canvasSized: info.canvasW === Math.round(size.width * size.dpr) && info.canvasH === Math.round(size.height * size.dpr),
      scaleOk: Math.abs(info.scale - size.width / 375) < 1e-9,
      hasScanAndAlbum: ids.includes("scan") && ids.includes("album"),
      buttonsInBounds: inBounds,
      drawn: info.distinctColors > 3,
      tapsNoError: pageErrors.length === tapErrorsBefore,
    };
    const ok = Object.values(checks).every(Boolean);
    if (!ok) failed = true;

    const shot = size.name === "iphone-14" ? outPath : path.join(outDir, `phase1-home-${size.name}.png`);
    const el = await page.$("#main");
    await el.screenshot({ path: shot });
    results.push({ size: size.name, ok, checks, pageErrors, screenshot: shot, buttons: ids, taps });
    fs.unlinkSync(htmlPath);
    await page.close();
  }
} finally {
  await browser.close();
}

for (const r of results) {
  console.log(`[${r.ok ? "PASS" : "FAIL"}] ${r.size}  buttons=${r.buttons.join(",")}  -> ${r.screenshot}`);
  for (const [k, v] of Object.entries(r.checks)) if (!v) console.log("   未通过: " + k);
  for (const e of r.pageErrors) console.log("   错误: " + e);
}
process.exit(failed ? 1 : 0);
