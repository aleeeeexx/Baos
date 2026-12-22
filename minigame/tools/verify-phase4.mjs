#!/usr/bin/env node
/**
 * Phase 4 本地验证：在模拟微信小游戏环境（wx、canvas）中启动 minigame/game.js，
 * 不注入模拟识别器 / 取图器，走 Phase 4 的默认真实现：
 *   wx.chooseMedia 取图 → 压缩（长边 ≤ 1024）→ wx.request POST 本地识别后端 → 按结果进入相遇 / 重拍 / 错误页。
 *
 * 本地识别后端：直接使用 game/server/scan-api.mjs 的中间件（Vite dev server），
 * 但它发出的模型请求被拦截，转给本脚本里的模拟模型服务，因此不调用真实模型、不消耗额度。
 * 模拟模型服务记录收到的提示词、模型名、图片尺寸和鉴权头是否存在（不记录 Key 内容）。
 *
 * 用法：node minigame/tools/verify-phase4.mjs [截图输出目录]
 * 默认输出：/workspace/baos-minigame-preview/phase4-*.png
 *
 * 未在微信开发者工具中实测拍照；wx.chooseMedia 等接口均为模拟。
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
const REPO = path.resolve(MINIGAME, "..");
const GAME = path.join(REPO, "game");
const require = createRequire(path.join(GAME, "package.json"));
const puppeteer = require("puppeteer-core");
const esbuild = require("esbuild");

const outDir = path.resolve(process.argv[2] || "/workspace/baos-minigame-preview");
fs.mkdirSync(outDir, { recursive: true });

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

const SIZE = { width: 390, height: 844, dpr: 3, safeTop: 47, safeBottom: 34 };

// ---------------- 模拟模型服务 ----------------
const modelCalls = [];
let modelPlan = { kind: "content", content: JSON.stringify({ environment: "地铁", creatureId: "diaohuan-hou", reason: "模拟模型返回", confidence: 0.9, objects: [] }), delay: 200 };
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}
const modelServer = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {}
    const content = body.messages?.[0]?.content || [];
    const imgUrl = content.find((p) => p.type === "image_url")?.image_url?.url || "";
    const img = imgUrl.includes(",") ? Buffer.from(imgUrl.split(",")[1], "base64") : Buffer.alloc(0);
    const plan = Object.assign({}, modelPlan);
    modelCalls.push({
      model: body.model,
      prompt: content.find((p) => p.type === "text")?.text || "",
      hasAuthHeader: /^Bearer\s+\S+/.test(String(req.headers.authorization || "")),
      imageBytes: img.length,
      imageSize: jpegSize(img),
      plan: plan.kind,
    });
    setTimeout(() => {
      if (plan.kind === "status") {
        res.writeHead(plan.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: plan.code || "x" } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: plan.content } }], usage: { total_tokens: 1 } }));
    }, plan.delay ?? 200);
  });
});
await new Promise((r) => modelServer.listen(0, "127.0.0.1", r));
const modelPort = modelServer.address().port;

// scan-api.mjs 在加载时读取 ZHIPU_API_URL，所以先启动模拟模型服务、设置环境变量，再导入，确保模型请求只到本地模拟服务。
process.env.ZHIPU_API_KEY = "mock"; // 占位值，只发给本地模拟模型服务
process.env.ZHIPU_API_URL = `http://127.0.0.1:${modelPort}/chat/completions`;
process.env.SCAN_MODEL_TIMEOUT_MS = "3000";
const { scanApiPlugin } = await import(pathToFileURL(path.join(GAME, "server/scan-api.mjs")).href);

// 本地识别后端：scan-api.mjs 中间件。Key 用占位值，模型地址指向模拟模型服务。
let backendDown = false;
const backendCalls = [];
const plugin = scanApiPlugin();
const backend = http.createServer((req, res) => {
  if (backendDown) { req.socket.destroy(); return; }
  backendCalls.push({ method: req.method, url: req.url, contentType: req.headers["content-type"], hasAuth: !!req.headers.authorization });
  let nexted = false;
  plugin.configureServer({
    middlewares: {
      use: (mw) => mw(req, res, () => { nexted = true; }),
    },
  });
  if (nexted) { res.statusCode = 404; res.end(); }
});
await new Promise((r) => backend.listen(0, "127.0.0.1", r));
const backendPort = backend.address().port;
const endpoint = `http://127.0.0.1:${backendPort}/api/scan`;

// ---------------- 模拟微信环境 ----------------
function adapterHtml(size) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#000}canvas{display:block}
</style></head><body>
<canvas id="main"></canvas>
<script>
window.__errors = [];
window.addEventListener("error", function (e) { window.__errors.push(String(e.message || e.error)); });
window.addEventListener("unhandledrejection", function (e) { window.__errors.push("rejection: " + String(e.reason)); });
(function () {
  var main = document.getElementById("main");
  var created = 0;
  var handlers = { start: [], move: [], end: [], resize: [] };
  var store = { baos_privacy_ok_v2: "1" };
  window.__store = store;
  window.canvas = main;

  // 模拟的临时文件：path -> Blob
  var files = {};
  var seq = 0;
  window.__files = files;
  window.__chooseMediaCalls = [];
  window.__compressCalls = [];
  window.__requests = [];
  window.__photoPlan = { width: 3000, height: 2000 };

  function makePhoto(w, h) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var ctx = c.getContext("2d");
    var g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#88aacc"); g.addColorStop(1, "#334455");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 加一些细节，避免 JPEG 过小
    for (var i = 0; i < 200; i++) { ctx.fillStyle = "rgba(255,255,255,0.3)"; ctx.fillRect((i * 97) % w, (i * 53) % h, 20, 20); }
    return new Promise(function (res) { c.toBlob(res, "image/jpeg", 0.9); });
  }
  function dims(blob) {
    return createImageBitmap(blob).then(function (b) { var d = { width: b.width, height: b.height }; b.close(); return d; });
  }

  window.wx = {
    createCanvas: function () { created++; if (created === 1) return main; return document.createElement("canvas"); },
    createImage: function () { return new Image(); },
    getSystemInfoSync: function () {
      return {
        windowWidth: ${size.width}, windowHeight: ${size.height},
        screenWidth: ${size.width}, screenHeight: ${size.height},
        pixelRatio: ${size.dpr}, statusBarHeight: ${size.safeTop},
        safeArea: { top: ${size.safeTop}, bottom: ${size.height - size.safeBottom}, left: 0, right: ${size.width}, width: ${size.width}, height: ${size.height - size.safeTop - size.safeBottom} }
      };
    },
    getWindowInfo: function () { return this.getSystemInfoSync(); },
    onTouchStart: function (cb) { handlers.start.push(cb); },
    onTouchMove: function (cb) { handlers.move.push(cb); },
    onTouchEnd: function (cb) { handlers.end.push(cb); },
    onWindowResize: function (cb) { handlers.resize.push(cb); },
    getStorageSync: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : ""; },
    setStorageSync: function (k, v) { store[k] = String(v); },
    chooseMedia: function (o) {
      window.__chooseMediaCalls.push({ sourceType: o.sourceType, mediaType: o.mediaType, count: o.count });
      var plan = window.__photoPlan;
      setTimeout(function () {
        if (plan.cancel) { o.fail({ errMsg: "chooseMedia:fail cancel" }); return; }
        makePhoto(plan.width, plan.height).then(function (blob) {
          var p = URL.createObjectURL(blob); // 让微信模拟路径也可由浏览器 Image 解码。
          files[p] = blob;
          o.success({ tempFiles: [{ tempFilePath: p, size: blob.size, width: plan.width, height: plan.height, fileType: "image" }], type: "image" });
        });
      }, 20);
    },
    getImageInfo: function (o) {
      var b = files[o.src];
      if (!b) { o.fail({ errMsg: "getImageInfo:fail" }); return; }
      dims(b).then(function (d) { o.success({ width: d.width, height: d.height, path: o.src, type: "jpeg" }); }, function () { o.fail({ errMsg: "getImageInfo:fail" }); });
    },
    compressImage: function (o) {
      window.__compressCalls.push({ compressedWidth: o.compressedWidth, compressedHeight: o.compressedHeight, quality: o.quality });
      var b = files[o.src];
      if (!b) { o.fail({ errMsg: "compressImage:fail" }); return; }
      createImageBitmap(b).then(function (bmp) {
        var c = document.createElement("canvas");
        c.width = o.compressedWidth; c.height = o.compressedHeight;
        c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
        bmp.close();
        c.toBlob(function (out) {
          var p = "wxfile://tmp/compressed-" + (++seq) + ".jpg";
          files[p] = out;
          o.success({ tempFilePath: p });
        }, "image/jpeg", (o.quality || 80) / 100);
      });
    },
    getFileSystemManager: function () {
      return {
        readFile: function (o) {
          var b = files[o.filePath];
          if (!b) { o.fail({ errMsg: "readFile:fail" }); return; }
          b.arrayBuffer().then(function (ab) { o.success({ data: ab }); });
        }
      };
    },
    request: function (o) {
      var rec = { url: o.url, method: o.method, header: o.header, bytes: o.data && o.data.byteLength, sentSize: null };
      window.__requests.push(rec);
      var ctrl = new AbortController();
      var aborted = false;
      // 页面是 file:// 源，直接 fetch 会被 CORS 拦截；改为交给 Node 侧发出真实 HTTP 请求（相当于开发者工具关闭域名校验）
      var bytes = new Uint8Array(o.data || new ArrayBuffer(0));
      var bin = "";
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      window.__nodeHttp({ url: o.url, method: o.method, headers: o.header, bodyBase64: btoa(bin) }).then(function (res) {
          var data = res.body; try { data = JSON.parse(res.body); } catch (e) {}
          rec.status = res.status;
          if (!aborted) o.success({ statusCode: res.status, data: data });
      }, function (e) {
        rec.status = "fail:" + (aborted ? "abort" : e.message);
        if (!aborted) o.fail({ errMsg: "request:fail " + e.message });
      });
      return { abort: function () { aborted = true; ctrl.abort(); } };
    },
    __down: function (x, y) { handlers.start.forEach(function (cb) { cb({ touches: [{ clientX: x, clientY: y }] }); }); },
    __up: function (x, y) { handlers.end.forEach(function (cb) { cb({ changedTouches: [{ clientX: x, clientY: y }], touches: [] }); }); }
  };
  window.__BAOS_OPTIONS__ = {
    scan: { backend: "local", endpoint: ${JSON.stringify(endpoint)} }
    // 不注入 recognizer / picker：使用 Phase 4 默认实现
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

const chrome = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"] });

const results = [];
const shots = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail !== undefined ? "  " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let page;
let pageErrors = [];
async function boot() {
  if (page) await page.close();
  page = await browser.newPage();
  pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("console", (m) => { if (m.type() === "error") pageErrors.push("console: " + m.text()); });
  await page.setViewport({ width: SIZE.width, height: SIZE.height, deviceScaleFactor: 1 });
  await page.exposeFunction("__nodeHttp", async (q) => {
    try {
      const res = await fetch(q.url, { method: q.method, headers: q.headers, body: Buffer.from(q.bodyBase64, "base64") });
      return { status: res.status, body: await res.text() };
    } catch (e) {
      throw new Error("network " + (e && e.cause && e.cause.code || e.message));
    }
  });
  const htmlPath = path.join(outDir, ".adapter-phase4.html");
  fs.writeFileSync(htmlPath, adapterHtml(SIZE));
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  fs.unlinkSync(htmlPath);
  await sleep(400);
}
const state = () => page.evaluate(async () => {
  const g = window.__BAOS_GAME__;
  const reqs = [];
  for (const r of window.__requests) {
    reqs.push({ url: r.url, method: r.method, header: r.header, bytes: r.bytes, status: r.status });
  }
  return {
    screen: g.screen.id,
    encounter: g.screen.encounter ? { id: g.screen.encounter.creature.id, name: g.screen.encounter.creature.name, scene: g.screen.encounter.scene } : null,
    buttons: g.buttons.map((b) => ({ id: b.id, label: b.label })),
    texts: g.texts.slice(),
    remaining: g.services.remainingScans(),
    chooseMedia: window.__chooseMediaCalls.slice(),
    compress: window.__compressCalls.slice(),
    requests: reqs,
    errors: window.__errors.slice(),
    injected: false,
  };
});
async function tap(id) {
  const c = await page.evaluate((id) => {
    const g = window.__BAOS_GAME__;
    const b = g.buttons.find((x) => x.id === id);
    return b ? { x: (b.x + b.w / 2) * g.scale, y: (b.y + b.h / 2) * g.scale } : null;
  }, id);
  if (!c) throw new Error("找不到按钮 " + id + "，当前 " + (await state()).screen);
  await page.evaluate((x, y) => { window.wx.__down(x, y); window.wx.__up(x, y); }, c.x, c.y);
  await sleep(60);
}
async function shot(name) {
  const p = path.join(outDir, `phase4-${name}.png`);
  await (await page.$("#main")).screenshot({ path: p });
  shots.push(p);
  return p;
}
async function waitScreen(ids, timeout = 8000) {
  ids = [].concat(ids);
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await state();
    if (ids.includes(s.screen)) return s;
    await sleep(40);
  }
  return state();
}
const setPhoto = (p) => page.evaluate((p) => { window.__photoPlan = p; }, p);
const fileDims = () => page.evaluate(async () => {
  const out = {};
  for (const k of Object.keys(window.__files)) {
    const b = await createImageBitmap(window.__files[k]);
    out[k] = [b.width, b.height];
    b.close();
  }
  return out;
});

try {
  // ============ 成功：拍照 → 压缩 → 本地后端 → 相遇 ============
  await boot();
  let s = await state();
  check("启动进入首页（默认真实取图 / 识别，未注入模拟）", s.screen === "home", s.screen);
  await tap("scan");
  s = await state();
  check("扫描页只有返回、拍照、从相册选择", JSON.stringify(s.buttons.map((b) => b.id).sort()) === JSON.stringify(["back", "camera", "pick-album"]), s.buttons.map((b) => b.label));
  await shot("01-scan");

  await setPhoto({ cancel: true });
  await tap("camera");
  await sleep(200);
  s = await state();
  check("wx.chooseMedia 取消：留在扫描页，不发识别请求", s.screen === "scan" && s.requests.length === 0 && s.chooseMedia.length === 1, { screen: s.screen, requests: s.requests.length });

  await setPhoto({ width: 3000, height: 2000 });
  modelPlan = { kind: "content", content: JSON.stringify({ environment: "地铁", creatureId: "diaohuan-hou", reason: "模拟模型返回", confidence: 0.9, objects: [] }), delay: 600 };
  let before = s.remaining;
  let mc0 = modelCalls.length;
  await tap("camera");
  s = await state();
  check("拍照调用 wx.chooseMedia，sourceType [camera]", JSON.stringify(s.chooseMedia.at(-1)?.sourceType) === JSON.stringify(["camera"]), s.chooseMedia.at(-1));
  s = await waitScreen("recognizing", 1500);
  check("取得照片 → 识别中", s.screen === "recognizing", s.screen);
  await shot("02-recognizing");
  s = await waitScreen(["encounter", "error", "unknown"]);
  check("识别成功 → 相遇", s.screen === "encounter", { screen: s.screen, encounter: s.encounter, texts: s.texts });
  check("识别成功扣 1 次", s.remaining === before - 1, { before, now: s.remaining });
  check("相遇角色属于地铁场景", s.encounter?.id === "diaohuan-hou" && s.encounter.scene === "地铁", s.encounter);
  check("识别后仍可使用本轮照片", await page.evaluate(() => !!window.__BAOS_GAME__.roundPhoto?.width));
  check("照片内可点选并隐藏旧按钮", await page.evaluate(() => {
    const buttons = window.__BAOS_GAME__.buttons;
    return buttons.some(b => b.id === "found") && !buttons.some(b => b.id === "catch");
  }));
  await shot("03-encounter");
  await tap("found");
  await page.evaluate(() => { window.wx.__down(10,10); window.wx.__up(10,10); });
  check("点宝贝进入捕捉，转场连点不提前判定", (await state()).screen === "catch");
  await page.waitForFunction(() => window.__BAOS_GAME__.catch?.armed, {timeout:3000});
  await shot("03-catch");
  const dims1 = await fileDims();
  const compressed1 = Object.entries(dims1).filter(([k]) => k.includes("compressed"));
  check("3000×2000 照片被压缩为 1024×683（长边 1024）", compressed1.length === 1 && compressed1[0][1][0] === 1024 && compressed1[0][1][1] === 683, dims1);
  const m1 = modelCalls[mc0];
  check("本地后端把压缩后的图交给模型：模型收到 1024×683", m1 && m1.imageSize && m1.imageSize.width === 1024 && m1.imageSize.height === 683, m1 && { model: m1.model, imageSize: m1.imageSize, imageBytes: m1.imageBytes });
  check("模型请求由后端发出并带鉴权头（Key 只在后端）", m1 && m1.hasAuthHeader, m1 && { hasAuthHeader: m1.hasAuthHeader });
  check("客户端请求不带鉴权头 / Key", s.requests.length === 1 && !/authorization|key/i.test(JSON.stringify(s.requests[0].header)) && backendCalls.every((b) => !b.hasAuth), { client: s.requests, backendSawAuth: backendCalls.map((b) => b.hasAuth) });
  check("客户端以图片二进制 POST /api/scan", s.requests[0]?.method === "POST" && /\/api\/scan$/.test(s.requests[0]?.url) && s.requests[0]?.header["content-type"] === "image/jpeg" && s.requests[0]?.bytes > 0, s.requests[0]);
  check("提示词要求忽略人脸", m1 && /忽略人脸/.test(m1.prompt));

  // ============ 相册 + 小图不放大 ============
  await boot();
  await tap("scan");
  await setPhoto({ width: 800, height: 600 });
  modelPlan = { kind: "content", content: JSON.stringify({ environment: "办公室", creatureId: "niu-ma", reason: "模拟模型返回", confidence: 0.8, objects: ["delivery_bag"] }), delay: 200 };
  mc0 = modelCalls.length;
  before = (await state()).remaining;
  await tap("pick-album");
  s = await waitScreen(["encounter", "error", "unknown"]);
  check("从相册选择调用 wx.chooseMedia，sourceType [album]", JSON.stringify(s.chooseMedia.at(-1)?.sourceType) === JSON.stringify(["album"]), s.chooseMedia.at(-1));
  check("相册照片识别成功（office）→ 相遇，扣 1 次", s.screen === "encounter" && s.encounter?.scene === "办公室" && s.remaining === before - 1, { screen: s.screen, encounter: s.encounter });
  const dims2 = await fileDims();
  check("800×600 照片不压缩、不放大", Object.values(dims2).every(([w, h]) => w === 800 && h === 600) && s.compress.length === 0, { dims2, compress: s.compress });
  const m2 = modelCalls[mc0];
  check("模型收到的仍是 800×600", m2 && m2.imageSize && m2.imageSize.width === 800 && m2.imageSize.height === 600, m2 && m2.imageSize);

  // ============ unknown → 重拍，扣 1 次 ============
  await boot();
  await tap("scan");
  await setPhoto({ width: 1200, height: 1600 });
  modelPlan = { kind: "content", content: JSON.stringify({ environment: "无法判断", creatureId: null, reason: "模拟模型返回", confidence: 0.2, objects: [] }), delay: 200 };
  before = (await state()).remaining;
  await tap("camera");
  s = await waitScreen(["encounter", "error", "unknown"]);
  check("unknown → 看不清请重拍", s.screen === "unknown", s.screen);
  check("unknown 属于识别成功，扣 1 次（与浏览器版一致）", s.remaining === before - 1, { before, now: s.remaining });
  await shot("04-unknown");
  await tap("retry");
  s = await state();
  check("unknown 页「重新拍一张」→ 扫描", s.screen === "scan");
  const dims3 = await fileDims();
  check("1200×1600 竖图压缩为 768×1024", Object.values(dims3).some(([w, h]) => w === 768 && h === 1024), dims3);

  // 模型输出不在固定场景列表：本地后端返回 bad_model_output → 错误页，不扣
  modelPlan = { kind: "content", content: JSON.stringify({ scene: "park", confidence: 0.9, objects: [] }), delay: 200 };
  before = (await state()).remaining;
  await tap("camera");
  s = await waitScreen(["encounter", "error", "unknown"]);
  check("模型输出非法场景 → 后端拒绝 → 识别失败页，不扣次数", s.screen === "error" && s.remaining === before, { screen: s.screen, before, now: s.remaining, texts: s.texts });

  // ============ 模型繁忙 ============
  await tap("retry");
  modelPlan = { kind: "status", status: 429, code: "1305", delay: 100 };
  before = (await state()).remaining;
  await tap("camera");
  s = await waitScreen(["encounter", "error", "unknown"]);
  check("模型繁忙（429）→ 识别失败页，提示「识别服务有点忙」，不扣次数", s.screen === "error" && s.remaining === before && s.texts.some((t) => /识别服务有点忙/.test(t)) && s.texts.some((t) => /本次不扣扫描次数/.test(t)), { screen: s.screen, before, now: s.remaining, texts: s.texts });
  await shot("05-error-busy");

  // ============ 模型超时 ============
  await tap("retry");
  modelPlan = { kind: "content", content: "{}", delay: 6000 }; // 后端模型超时 3000ms
  before = (await state()).remaining;
  await tap("camera");
  s = await waitScreen(["encounter", "error", "unknown"], 10000);
  check("模型超时 → 识别失败页，提示「识别超时了」，不扣次数", s.screen === "error" && s.remaining === before && s.texts.some((t) => /识别超时了/.test(t)), { screen: s.screen, before, now: s.remaining, texts: s.texts });
  await shot("06-error-timeout");

  // ============ 网络失败 ============
  await tap("retry");
  backendDown = true;
  before = (await state()).remaining;
  await tap("pick-album");
  s = await waitScreen(["encounter", "error", "unknown"], 10000);
  backendDown = false;
  check("网络失败（后端连不上）→ 识别失败页，提示「网络连接失败」，不扣次数", s.screen === "error" && s.remaining === before && s.texts.some((t) => /网络连接失败/.test(t)), { screen: s.screen, before, now: s.remaining, texts: s.texts });
  await shot("07-error-network");

  // 恢复后可重试成功
  await tap("retry");
  modelPlan = { kind: "content", content: JSON.stringify({ environment: "家", creatureId: "shafa-tudou-mao", reason: "模拟模型返回", confidence: 0.8, objects: [] }), delay: 200 };
  await tap("camera");
  s = await waitScreen(["encounter", "error", "unknown"]);
  check("网络恢复后重拍 → 相遇", s.screen === "encounter" && s.encounter?.scene === "家", { screen: s.screen, encounter: s.encounter });

  s = await state();
  check("验证过程无页面异常", pageErrors.length === 0 && s.errors.length === 0, { pageErrors, errors: s.errors });
} catch (e) {
  check("验证脚本执行", false, String(e && e.stack || e));
} finally {
  await browser.close();
  modelServer.close();
  backend.close();
}

const failed = results.filter((r) => !r.ok).length;
const summary = {
  total: results.length,
  passed: results.length - failed,
  failed,
  screenshots: shots,
  modelCalls: modelCalls.map((m) => ({ model: m.model, imageSize: m.imageSize, hasAuthHeader: m.hasAuthHeader, plan: m.plan })),
  note: "模拟微信环境 + 本地识别后端（scan-api.mjs）+ 模拟模型响应；未部署微信云开发；未在微信开发者工具中实测拍照。",
  results,
};
fs.writeFileSync(path.join(outDir, "phase4-results.json"), JSON.stringify(summary, null, 2));
console.log(`\nPhase 4 验证：${summary.passed}/${summary.total} 通过`);
process.exit(failed ? 1 : 0);
