#!/usr/bin/env node
/**
 * Phase 4 自动化测试：拍照、压缩、识别后端（云函数 scan）输入输出规则、客户端识别调用。
 *
 * 用法（仓库任意目录）：
 *   node --test minigame/tests/phase4.test.mjs
 *
 * 模型响应全部使用模拟（mock fetch），不调用真实模型，不消耗付费额度。
 * 本地识别后端 game/server/scan-api.mjs 只用于对照输出规则（同样用模拟 fetch）。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
const REPO = path.resolve(MINIGAME, "..");
const require = createRequire(import.meta.url);

const photo = require(path.join(MINIGAME, "src/platform/photo.js"));
const recognize = require(path.join(MINIGAME, "src/platform/recognize.js"));
const core = require(path.join(REPO, "cloudfunctions/scan/core.js"));
const scanFn = require(path.join(REPO, "cloudfunctions/scan/index.js"));
const localApi = await import(pathToFileURL(path.join(REPO, "game/server/scan-api.mjs")).href);

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 1, 2, 3, 4]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const FAKE_KEY = "test-key-not-a-real-secret";

/** 模拟模型 HTTP 响应 */
function modelResponse(content, status = 200, extra) {
  const body = status === 200 ? { choices: [{ message: { content } }], usage: { total_tokens: 1 } } : extra || { error: { code: "x" } };
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
}
function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return handler(url, init, calls.length);
  };
  fn.calls = calls;
  return fn;
}
const reply = (obj) => mockFetch(() => modelResponse(typeof obj === "string" ? obj : JSON.stringify(obj)));

// ======================= 1. 压缩尺寸 =======================

function pick(r) {
  return r && { width: r.width, height: r.height, resized: r.resized };
}

test("压缩尺寸：长边大于 1024 时按比例缩小，长边变为 1024", () => {
  assert.deepEqual(pick(photo.fitSize(2048, 1536)), { width: 1024, height: 768, resized: true });
  assert.deepEqual(pick(photo.fitSize(1536, 2048)), { width: 768, height: 1024, resized: true });
  assert.deepEqual(pick(photo.fitSize(4032, 3024)), { width: 1024, height: 768, resized: true });
  assert.deepEqual(pick(photo.fitSize(1025, 500)), { width: 1024, height: 500, resized: true });
  assert.deepEqual(pick(photo.fitSize(3000, 1000)), { width: 1024, height: 341, resized: true });
  assert.deepEqual(pick(photo.fitSize(1000, 5000)), { width: 205, height: 1024, resized: true });
});

test("压缩尺寸：长边不超过 1024 时保持原尺寸，不放大", () => {
  for (const [w, h] of [[1024, 768], [768, 1024], [1024, 1024], [800, 600], [640, 480], [100, 50], [1, 1], [1024, 10]]) {
    assert.deepEqual(pick(photo.fitSize(w, h)), { width: w, height: h, resized: false }, w + "x" + h);
  }
});

test("压缩尺寸：与浏览器版 compressPhoto 的公式一致；无效尺寸返回 null", () => {
  const src = fs.readFileSync(path.join(REPO, "game/src/logic/scan.ts"), "utf8");
  assert.match(src, /const MAX_EDGE = 1024;/);
  assert.match(src, /Math\.min\(1, MAX_EDGE \/ Math\.max\(bitmap\.width, bitmap\.height\)\)/);
  assert.equal(photo.MAX_EDGE, 1024);
  for (const [w, h] of [[0, 10], [10, 0], [-1, 5], [NaN, 3], [undefined, undefined]]) assert.equal(photo.fitSize(w, h), null);
});

/** 模拟 wx 图片接口。files: { path: [w, h] } */
function makeImageWx(files, opts = {}) {
  const log = { compressImage: [], canvas: [], createCanvas: 0 };
  const wx = {
    getImageInfo({ src, success, fail }) {
      if (files[src]) success({ width: files[src][0], height: files[src][1], path: src });
      else fail({ errMsg: "getImageInfo:fail" });
    },
    createCanvas() {
      log.createCanvas++;
      const c = { width: 0, height: 0 };
      c.getContext = () => ({ drawImage() {} });
      c.createImage = () => {
        const img = {};
        Object.defineProperty(img, "src", { set() { setTimeout(() => img.onload && img.onload(), 0); } });
        return img;
      };
      c.toTempFilePath = (o) => {
        const out = "wxfile://canvas-" + log.canvas.length + ".jpg";
        log.canvas.push({ w: o.destWidth, h: o.destHeight });
        files[out] = [o.destWidth, o.destHeight];
        setTimeout(() => o.success({ tempFilePath: out }), 0);
      };
      return c;
    },
  };
  if (opts.compressImage !== "none") {
    wx.compressImage = (o) => {
      log.compressImage.push({ w: o.compressedWidth, h: o.compressedHeight });
      if (opts.compressImage === "fail") return o.fail({ errMsg: "compressImage:fail" });
      const out = "wxfile://compressed-" + log.compressImage.length + ".jpg";
      // ignoreSize：模拟旧基础库忽略 compressedWidth，输出仍是原尺寸
      files[out] = opts.compressImage === "ignoreSize" ? files[o.src] : [o.compressedWidth, o.compressedHeight];
      o.success({ tempFilePath: out });
    };
  }
  wx.__log = log;
  return wx;
}

test("compressPhoto：大图经 wx.compressImage 缩小到长边 1024，并传入目标宽高", async () => {
  const wx = makeImageWx({ "wxfile://big.jpg": [4000, 3000] });
  const r = await photo.compressPhoto(wx, { tempFilePath: "wxfile://big.jpg" });
  assert.equal(r.resized, true);
  assert.equal(r.method, "compressImage");
  assert.deepEqual([r.width, r.height], [1024, 768]);
  assert.deepEqual(wx.__log.compressImage, [{ w: 1024, h: 768 }]);
  assert.equal(wx.__log.canvas.length, 0);
});

test("compressPhoto：小图不调用压缩接口，保持原路径和原尺寸（不放大）", async () => {
  const wx = makeImageWx({ "wxfile://small.jpg": [800, 600], "wxfile://edge.jpg": [1024, 300] });
  const r = await photo.compressPhoto(wx, "wxfile://small.jpg");
  assert.deepEqual([r.path, r.width, r.height, r.resized, r.method], ["wxfile://small.jpg", 800, 600, false, "none"]);
  const e = await photo.compressPhoto(wx, "wxfile://edge.jpg");
  assert.deepEqual([e.width, e.height, e.resized], [1024, 300, false]);
  assert.equal(wx.__log.compressImage.length, 0);
  assert.equal(wx.__log.createCanvas, 0);
});

test("compressPhoto：compressImage 不可用 / 失败 / 忽略目标尺寸时，改用离屏 Canvas 缩小", async () => {
  for (const mode of ["none", "fail", "ignoreSize"]) {
    const wx = makeImageWx({ "wxfile://big.jpg": [1500, 3000] }, { compressImage: mode });
    const r = await photo.compressPhoto(wx, "wxfile://big.jpg");
    assert.equal(r.method, "canvas", mode);
    assert.deepEqual([r.width, r.height], [512, 1024], mode);
    assert.deepEqual(wx.__log.canvas, [{ w: 512, h: 1024 }], mode);
  }
});

test("compressPhoto：照片读不到时报错（调用方按 bad_image 处理，不扣次数）", async () => {
  const wx = makeImageWx({});
  await assert.rejects(photo.compressPhoto(wx, "wxfile://missing.jpg"));
  await assert.rejects(photo.compressPhoto(wx, { mock: true }));
});

// ======================= 2. 取图 =======================

test("取图：wx.chooseMedia，拍照用 camera，相册用 album", async () => {
  const calls = [];
  const wx = {
    chooseMedia(o) {
      calls.push(o);
      o.success({ tempFiles: [{ tempFilePath: "wxfile://p" + calls.length + ".jpg", width: 3000, height: 4000, size: 123 }] });
    },
  };
  const a = await new Promise((res) => photo.pickPhoto(wx, "camera", (p) => res(p)));
  const b = await new Promise((res) => photo.pickPhoto(wx, "album", (p) => res(p)));
  assert.deepEqual(calls.map((c) => c.sourceType), [["camera"], ["album"]]);
  assert.deepEqual(calls[0].mediaType, ["image"]);
  assert.equal(calls[0].count, 1);
  assert.equal(a.tempFilePath, "wxfile://p1.jpg");
  assert.equal(a.api, "chooseMedia");
  assert.equal(b.source, "album");
});

test("取图：取消时返回 null；没有 chooseMedia 时退回 wx.chooseImage", async () => {
  const wxCancel = { chooseMedia(o) { o.fail({ errMsg: "chooseMedia:fail cancel" }); }, chooseImage() { throw new Error("取消后不应再调用 chooseImage"); } };
  const r = await new Promise((res) => photo.pickPhoto(wxCancel, "camera", (p, err) => res({ p, err })));
  assert.equal(r.p, null);
  assert.ok(photo.isCancel(r.err));

  const calls = [];
  const wxOld = { chooseImage(o) { calls.push(o); o.success({ tempFilePaths: ["wxfile://old.jpg"], tempFiles: [{ path: "wxfile://old.jpg", size: 9 }] }); } };
  const p = await new Promise((res) => photo.pickPhoto(wxOld, "album", (p) => res(p)));
  assert.deepEqual(calls[0].sourceType, ["album"]);
  assert.equal(p.tempFilePath, "wxfile://old.jpg");
  assert.equal(p.api, "chooseImage");
});

// ======================= 3. 云函数 scan：输入输出规则 =======================

const outputs = [
  '{"environment":"地铁车厢","tags":["地铁","吊环"],"confidence":0.9,"objects":[]}',
  '{"environment":"办公室","tags":["办公室","工位"],"confidence":0.8,"objects":["delivery_bag","person","face","delivery_bag"]}',
  '{"environment":" 家 ","tags":["客厅"],"confidence":1.7,"objects":["delivery_rider","delivery_box","cat"]}',
  '{"environment":"马路","tags":["马路"],"confidence":"abc","objects":"delivery_box"}',
  '{"environment":"无法判断","tags":[],"confidence":-3,"objects":[]}',
  '```json\n{"environment":"办公室","tags":["办公室"],"confidence":0.5,"objects":[]}\n```',
  '结果如下：{"environment":"马路","tags":["路口"],"confidence":0.6,"objects":["delivery_rider"]}',
  '{"environment":"咖啡馆","tags":["咖啡馆","咖啡杯"],"confidence":0.9,"objects":[]}',
  '{"environment":"健身房","tags":["健身房","跑步机"],"confidence":0.88,"objects":[]}',
  '{"scene":"subway","confidence":0.9,"objects":[]}',
  '{"scene":"kitchen","confidence":0.9,"objects":[]}',
  '{"scene":"face","confidence":0.9}',
];

test("云函数规则：模型输出校验与本地识别后端 scan-api.mjs 完全一致", () => {
  for (const o of outputs) {
    assert.deepEqual(core.parseModelOutput(o), localApi.parseModelOutput(o), JSON.stringify(o));
  }
  assert.deepEqual(core.LEGACY_SCENES || core.SCENES, ["subway", "office", "home", "street", "unknown"]);
  assert.deepEqual(core.OBJECTS, ["delivery_rider", "delivery_bag", "delivery_box"]);
});

test("云函数规则：接受自由 environment（如咖啡馆）；objects 只保留外卖员相关；多余字段被丢弃；缺 environment 判非法", async () => {
  const f = reply({ environment: "办公室", tags: ["办公室", "工位"], confidence: 0.8, objects: ["delivery_bag", "face", "person"], face: "someone", people: 3 });
  const r = await core.recognizeImage(JPEG, { env: { ZHIPU_API_KEY: FAKE_KEY }, fetch: f });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ["confidence", "elapsedMs", "environment", "objects", "tags"]);
  assert.equal(r.body.environment, "办公室");
  assert.deepEqual(r.body.tags, ["办公室", "工位"]);
  assert.deepEqual(r.body.objects, ["delivery_bag"]);

  const cafe = await core.recognizeImage(JPEG, { env: { ZHIPU_API_KEY: FAKE_KEY }, fetch: reply({ environment: "咖啡馆", tags: ["咖啡馆", "咖啡杯"], confidence: 0.91, objects: [] }) });
  assert.equal(cafe.status, 200);
  assert.equal(cafe.body.environment, "咖啡馆");

  const bad = await core.recognizeImage(JPEG, { env: { ZHIPU_API_KEY: FAKE_KEY }, fetch: reply({ confidence: 0.9, objects: [] }) });
  assert.equal(bad.status, 502);
  assert.equal(bad.body.error, "bad_model_output");
});

function localApiPrompt() {
  const src = fs.readFileSync(path.join(REPO, "game/server/scan-api.mjs"), "utf8");
  const a = src.indexOf("const PROMPT = [");
  const b = src.indexOf('].join("\\n");', a);
  const block = src.slice(a + "const PROMPT = ".length, b + 1);
  // 提示词是字符串字面量数组，这里只在测试里求值取出
  return new Function("return " + block + '.join("\\n")')();
}

test("云函数规则：提示词与本地后端相同，要求忽略人脸；图片以 data URL 发送；请求带后端 Key", async () => {
  const f = reply({ environment: "家", tags: ["家"], confidence: 0.7, objects: [] });
  await core.recognizeImage(PNG, { env: { ZHIPU_API_KEY: FAKE_KEY }, fetch: f });
  const c = f.calls[0];
  const text = c.body.messages[0].content.find((p) => p.type === "text").text;
  assert.match(text, /忽略人脸/);
  assert.match(text, /不要对人脸做任何分析/);
  const lp = localApiPrompt();
  assert.ok(lp.length > 100, "应能从本地后端取出提示词");
  assert.equal(text, lp);
  const img = c.body.messages[0].content.find((p) => p.type === "image_url").image_url.url;
  assert.ok(img.startsWith("data:image/png;base64,"));
  assert.equal(c.init.headers.Authorization, "Bearer " + FAKE_KEY);
});

test("云函数规则：正式模型默认通义 qwen3-vl-flash；开发测试可切换智谱", async () => {
  const qwen = core.resolveModelConfig({ VL_API_KEY: FAKE_KEY });
  assert.equal(qwen.provider, "qwen");
  assert.equal(qwen.model, "qwen3-vl-flash");
  assert.match(qwen.url, /dashscope\.aliyuncs\.com/);

  const zp = core.resolveModelConfig({ ZHIPU_API_KEY: FAKE_KEY });
  assert.equal(zp.provider, "zhipu");
  assert.equal(zp.model, "glm-4.6v-flashx");

  const forced = core.resolveModelConfig({ SCAN_PROVIDER: "zhipu", VL_API_KEY: FAKE_KEY });
  assert.equal(forced.provider, "zhipu");

  const f = reply({ environment: "马路", tags: ["马路"], confidence: 0.5, objects: [] });
  await core.recognizeImage(JPEG, { env: { VL_API_KEY: FAKE_KEY }, fetch: f });
  assert.equal(f.calls[0].body.model, "qwen3-vl-flash");
  assert.equal(f.calls[0].body.enable_thinking, false);

  const none = core.resolveModelConfig({});
  assert.equal(none.provider, "qwen");
  assert.equal(none.key, "");
});

test("云函数规则：输入只接受 JPEG / PNG / WebP，过大返回 413；未配置 Key 返回 no_key，不调用模型", async () => {
  let called = 0;
  const f = mockFetch(() => { called++; return modelResponse("{}"); });
  const bad = await core.recognizeImage(Buffer.from("hello world, not an image"), { env: { VL_API_KEY: FAKE_KEY }, fetch: f });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, "bad_image");
  const empty = await core.recognizeImage(null, { env: { VL_API_KEY: FAKE_KEY }, fetch: f });
  assert.equal(empty.status, 400);
  const big = Buffer.concat([JPEG, Buffer.alloc(8 * 1024 * 1024)]);
  const tooLarge = await core.recognizeImage(big, { env: { VL_API_KEY: FAKE_KEY }, fetch: f });
  assert.equal(tooLarge.status, 413);
  const noKey = await core.recognizeImage(JPEG, { env: {}, fetch: f });
  assert.equal(noKey.status, 503);
  assert.equal(noKey.body.error, "no_key");
  assert.notEqual(noKey.body.environment, "无法判断", "缺 Key 不能伪装成 unknown（unknown 会扣次数）");
  assert.equal(called, 0);
});

test("云函数规则：模型超时 / 网络错误 / 429 繁忙 / 401 / 5xx 的错误码", async () => {
  const env = { VL_API_KEY: FAKE_KEY, SCAN_MODEL_TIMEOUT_MS: "50" };
  const timeout = await core.recognizeImage(JPEG, { env, fetch: (url, init) => new Promise((_, rej) => init.signal.addEventListener("abort", () => { const e = new Error("aborted"); e.name = "AbortError"; rej(e); })) });
  assert.equal(timeout.status, 504);
  assert.equal(timeout.body.error, "model_timeout");
  // 模拟 fetch 不响应 abort，也要按时返回超时
  const hang = await core.recognizeImage(JPEG, { env, fetch: () => new Promise(() => {}) });
  assert.equal(hang.body.error, "model_timeout");

  const net = await core.recognizeImage(JPEG, { env, fetch: async () => { throw new TypeError("fetch failed"); } });
  assert.equal(net.status, 502);
  assert.equal(net.body.error, "model_network");

  const busy = await core.recognizeImage(JPEG, { env, fetch: mockFetch(() => modelResponse(null, 429, { error: { code: "1305" } })) });
  assert.equal(busy.status, 503);
  assert.equal(busy.body.error, "model_busy");

  const auth = await core.recognizeImage(JPEG, { env, fetch: mockFetch(() => modelResponse(null, 401)) });
  assert.equal(auth.body.error, "model_auth");
  const e500 = await core.recognizeImage(JPEG, { env, fetch: mockFetch(() => modelResponse(null, 500)) });
  assert.equal(e500.body.error, "model_error");
  for (const r of [timeout, hang, net, busy, auth, e500]) assert.ok(!JSON.stringify(r.body).includes(FAKE_KEY), "错误响应不能包含 Key");
});

// ======================= 4. 云函数入口：fileID、删图 =======================

function mockCloud(files, opts = {}) {
  const log = { downloaded: [], deleted: [] };
  return {
    log,
    async downloadFile({ fileID }) {
      log.downloaded.push(fileID);
      if (opts.downloadFail || !files[fileID]) throw new Error("download fail");
      return { fileContent: files[fileID] };
    },
    async deleteFile({ fileList }) {
      log.deleted.push(...fileList);
      if (opts.deleteFail) throw new Error("delete fail");
      fileList.forEach((id) => delete files[id]);
      return { fileList: fileList.map((fileID) => ({ fileID, status: 0 })) };
    },
  };
}

test("云函数入口：fileID → 下载 → 识别 → 返回 environment/tags/objects，并删除云存储照片", async () => {
  const files = { "cloud://env.bucket/scan/1733900000001-1.jpg": JPEG };
  const cloud = mockCloud(files);
  const out = await scanFn.main({ fileID: "cloud://env.bucket/scan/1733900000001-1.jpg" }, {}, { cloud, env: { VL_API_KEY: FAKE_KEY }, fetch: reply({ environment: "地铁", tags: ["地铁"], confidence: 0.9, objects: ["delivery_rider"] }) });
  assert.equal(out.statusCode, 200);
  assert.equal(out.environment, "地铁");
  assert.deepEqual(out.objects, ["delivery_rider"]);
  assert.equal(out.deleted, true);
  assert.deepEqual(cloud.log.deleted, ["cloud://env.bucket/scan/1733900000001-1.jpg"]);
  assert.equal(files["cloud://env.bucket/scan/1733900000001-1.jpg"], undefined);
  assert.ok(!JSON.stringify(out).includes(FAKE_KEY));
});

test("云函数入口：识别失败、下载失败、图片不合法、未配置 Key 时也删除照片；缺 Key 不伪装成 unknown", async () => {
  let files = { "cloud://env.bucket/scan/1733900000002-2.jpg": JPEG };
  let cloud = mockCloud(files);
  let out = await scanFn.main({ fileID: "cloud://env.bucket/scan/1733900000002-2.jpg" }, {}, { cloud, env: { VL_API_KEY: FAKE_KEY }, fetch: mockFetch(() => modelResponse(null, 429)) });
  assert.equal(out.statusCode, 503);
  assert.equal(out.error, "model_busy");
  assert.deepEqual(cloud.log.deleted, ["cloud://env.bucket/scan/1733900000002-2.jpg"]);

  files = { "cloud://env.bucket/scan/1733900000003-3.txt": Buffer.from("not image") };
  cloud = mockCloud(files);
  out = await scanFn.main({ fileID: "cloud://env.bucket/scan/1733900000003-3.txt" }, {}, { cloud, env: { VL_API_KEY: FAKE_KEY }, fetch: reply({}) });
  assert.equal(out.error, "bad_image");
  assert.deepEqual(cloud.log.deleted, ["cloud://env.bucket/scan/1733900000003-3.txt"]);

  files = { "cloud://env.bucket/scan/1733900000004-4.jpg": JPEG };
  cloud = mockCloud(files, { downloadFail: true });
  out = await scanFn.main({ fileID: "cloud://env.bucket/scan/1733900000004-4.jpg" }, {}, { cloud, env: { VL_API_KEY: FAKE_KEY }, fetch: reply({}) });
  assert.equal(out.error, "download_failed");
  assert.deepEqual(cloud.log.deleted, ["cloud://env.bucket/scan/1733900000004-4.jpg"]);

  files = { "cloud://env.bucket/scan/1733900000005-5.jpg": JPEG };
  cloud = mockCloud(files);
  out = await scanFn.main({ fileID: "cloud://env.bucket/scan/1733900000005-5.jpg" }, {}, { cloud, env: {}, fetch: reply({}) });
  assert.equal(out.error, "no_key");
  assert.equal(out.scene, undefined);
  assert.deepEqual(cloud.log.deleted, ["cloud://env.bucket/scan/1733900000005-5.jpg"]);
});

test("云函数清理时异常、失败状态均会重试，删除成功后停止，模型只调用一次", async () => {
  const fileID = "cloud://env.bucket/scan/1733900000006-6.jpg";
  const cloud = mockCloud({ [fileID]: JPEG });
  let count = 0, calls = 0;
  const remove = cloud.deleteFile;
  cloud.deleteFile = async opts => {
    if (++count === 1) throw Error("temporary");
    if (count === 2) return { fileList: [{ fileID, status: -1 }] };
    return remove(opts);
  };
  const model = reply({ environment: "家", tags: ["家"], confidence: 0.6, objects: [] });
  const out = await scanFn.main({ fileID }, {}, {
    cloud, env: { VL_API_KEY: FAKE_KEY }, fetch(...args) { calls++; return model(...args); },
  });
  assert.equal(out.deleted, true);
  assert.equal(count, 3);
  assert.equal(calls, 1);
});

test("云函数入口：删除失败时如实标记 deleted=false；缺少输入返回 bad_request；imageBase64 可用于本地联调", async () => {
  const cloud = mockCloud({ "cloud://env.bucket/scan/1733900000006-6.jpg": JPEG }, { deleteFail: true });
  let out = await scanFn.main({ fileID: "cloud://env.bucket/scan/1733900000006-6.jpg" }, {}, { cloud, env: { VL_API_KEY: FAKE_KEY }, fetch: reply({ environment: "家", tags: ["家"], confidence: 0.6, objects: [] }) });
  assert.equal(out.statusCode, 200);
  assert.equal(out.deleted, false);
  assert.equal(cloud.log.deleted.length, 3);

  out = await scanFn.main({}, {}, { cloud: mockCloud({}), env: {}, fetch: reply({}) });
  assert.equal(out.statusCode, 400);
  assert.equal(out.error, "bad_request");

  out = await scanFn.main({ imageBase64: "data:image/jpeg;base64," + JPEG.toString("base64") }, {}, { env: { ZHIPU_API_KEY: FAKE_KEY, SCAN_ALLOW_BASE64: "1" }, fetch: reply({ environment: "无法判断", tags: [], confidence: 0.2, objects: [] }) });
  assert.equal(out.statusCode, 200);
  assert.equal(out.environment, "无法判断");
  assert.equal(out.deleted, null);

  // 客户端传来的 mockScene 不再被接受（旧占位逻辑已移除）
  out = await scanFn.main({ mockScene: "office" }, {}, { cloud: mockCloud({}), env: { SCAN_MODE: "mock" }, fetch: reply({}) });
  assert.equal(out.error, "bad_request");
  assert.equal(out.scene, undefined);
});

test("云函数入口：日志不包含图片和 Key", async () => {
  const logs = [];
  const cloud = mockCloud({ "cloud://env.bucket/scan/1733900000007-7.jpg": JPEG });
  await scanFn.main({ fileID: "cloud://env.bucket/scan/1733900000007-7.jpg" }, {}, { cloud, env: { VL_API_KEY: FAKE_KEY }, fetch: reply({ environment: "办公室", tags: ["办公室"], confidence: 0.6, objects: [] }), log: (s) => logs.push(s) });
  assert.equal(logs.length, 1);
  assert.ok(!logs[0].includes(FAKE_KEY));
  assert.ok(!logs[0].includes(JPEG.toString("base64")));
});

// ======================= 5. 客户端识别调用 =======================

function makeClientWx(opts = {}) {
  const files = Object.assign({ "wxfile://big.jpg": [3000, 2000], "wxfile://small.png": [600, 400] }, opts.files || {});
  const wx = makeImageWx(files, opts);
  wx.requests = [];
  wx.reads = [];
  wx.getFileSystemManager = () => ({
    readFile({ filePath, success, fail }) {
      wx.reads.push(filePath);
      if (!files[filePath]) return fail({ errMsg: "readFile:fail" });
      const buf = filePath.endsWith(".png") ? PNG : JPEG;
      success({ data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) });
    },
  });
  wx.request = (o) => {
    wx.requests.push(o);
    const plan = opts.request || { statusCode: 200, data: { environment: "地铁", tags: ["地铁"], confidence: 0.9, objects: [] } };
    setTimeout(() => {
      if (plan.hang) return;
      if (plan.fail) o.fail(plan.fail);
      else o.success({ statusCode: plan.statusCode, data: plan.data });
    }, 5);
    return { abort() { wx.aborted = true; } };
  };
  return wx;
}

test("客户端：压缩后把图片二进制 POST 到本地识别后端，请求中没有 Key", async () => {
  const wx = makeClientWx();
  const rec = recognize.createRecognizer(wx, { endpoint: "http://127.0.0.1:5173/api/scan" });
  const out = await rec({ tempFilePath: "wxfile://big.jpg" }, "camera");
  assert.deepEqual(out, { ok: true, result: { environment: "地铁", tags: ["地铁"], confidence: 0.9, objects: [] } });
  assert.equal(wx.requests.length, 1);
  const q = wx.requests[0];
  assert.equal(q.method, "POST");
  assert.equal(q.url, "http://127.0.0.1:5173/api/scan");
  assert.equal(q.header["content-type"], "image/jpeg");
  assert.ok(q.data instanceof ArrayBuffer);
  assert.ok(!wx.reads.includes("wxfile://big.jpg"), "上传的是压缩后的文件");
  assert.ok(!/authorization|api-key|bearer/i.test(JSON.stringify(q.header)));
});

test("客户端：后端各种失败响应映射为错误 outcome（不扣次数由 Phase 2 规则决定）", async () => {
  const cases = [
    [{ statusCode: 504, data: { error: "model_timeout" } }, "timeout"],
    [{ statusCode: 503, data: { error: "model_busy" } }, "server"],
    [{ statusCode: 502, data: { error: "bad_model_output" } }, "server"],
    [{ statusCode: 503, data: { error: "no_key" } }, "server"],
    [{ statusCode: 400, data: { error: "bad_image" } }, "bad_image"],
    [{ statusCode: 200, data: { scene: "kitchen" } }, "server"],
    [{ statusCode: 200, data: "not json" }, "server"],
    [{ fail: { errMsg: "request:fail timeout" } }, "timeout"],
    [{ fail: { errMsg: "request:fail" } }, "network"],
  ];
  for (const [request, reason] of cases) {
    const wx = makeClientWx({ request });
    const out = await recognize.createRecognizer(wx, {})({ tempFilePath: "wxfile://small.png" });
    assert.equal(out.ok, false, JSON.stringify(request));
    assert.equal(out.reason, reason, JSON.stringify(request));
  }
  const busy = await recognize.createRecognizer(makeClientWx({ request: { statusCode: 503, data: { error: "model_busy" } } }), {})("wxfile://small.png");
  assert.equal(busy.message, "识别服务有点忙");
});

test("客户端：超过等待上限时中止请求并返回 timeout", async () => {
  const wx = makeClientWx({ request: { hang: true } });
  const out = await recognize.createRecognizer(wx, { timeoutMs: 40 })("wxfile://small.png");
  assert.equal(out.ok, false);
  assert.equal(out.reason, "timeout");
  assert.equal(wx.aborted, true);
});

test("客户端：开发者工具读不到临时文件时，用画布导出后再 POST", async () => {
  const dataUrl = "data:image/jpeg;base64," + JPEG.toString("base64");
  let drawn = null;
  const wx = {
    requests: [],
    getImageInfo({ fail }) {
      fail({ errMsg: "getImageInfo:fail file not found" });
    },
    getFileSystemManager() {
      return {
        readFile({ fail }) {
          fail({ errMsg: "readFile:fail permission denied" });
        },
      };
    },
    createImage() {
      const img = { width: 800, height: 600 };
      Object.defineProperty(img, "src", {
        set() {
          setTimeout(() => img.onload && img.onload(), 0);
        },
      });
      return img;
    },
    createCanvas() {
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            drawImage(_img, _x, _y, w, h) {
              drawn = [w, h];
            },
          };
        },
        toDataURL() {
          return dataUrl;
        },
      };
    },
    request(o) {
      wx.requests.push(o);
      setTimeout(() => o.success({ statusCode: 200, data: { environment: "办公室", tags: ["办公室"], confidence: 0.7, objects: [] } }), 0);
    },
  };
  const out = await recognize.createRecognizer(wx, { endpoint: "http://127.0.0.1:5173/api/scan" })("http://tmp/album.jpg");
  assert.deepEqual(out, { ok: true, result: { environment: "办公室", tags: ["办公室"], confidence: 0.7, objects: [] } });
  assert.deepEqual(drawn, [800, 600]);
  assert.equal(wx.requests.length, 1);
  assert.equal(wx.requests[0].header["content-type"], "image/jpeg");
  assert.deepEqual(Buffer.from(wx.requests[0].data), JPEG);
});

test("客户端：照片读不到 → bad_image；objects 中非外卖类别被丢弃", async () => {
  const wx = makeClientWx();
  const out = await recognize.createRecognizer(wx, {})({ mock: true });
  assert.equal(out.reason, "bad_image");
  assert.equal(wx.requests.length, 0);
  const wx2 = makeClientWx({ request: { statusCode: 200, data: { environment: "马路", tags: ["马路"], confidence: 0.5, objects: ["delivery_box", "face"] } } });
  const ok = await recognize.createRecognizer(wx2, {})("wxfile://small.png");
  assert.deepEqual(ok.result.objects, ["delivery_box"]);
});

test("客户端云函数模式：上传压缩照片 → 调用云函数 scan → 按 statusCode 处理", async () => {
  const wx = makeClientWx();
  const log = { uploads: [], calls: [] };
  wx.cloud = {
    uploadFile(o) { log.uploads.push(o); o.success({ fileID: "cloud://u1.jpg" }); },
    callFunction(o) { log.calls.push(o); o.success({ result: { statusCode: 200, environment: "办公室", tags: ["办公室"], confidence: 0.8, objects: [], deleted: true } }); },
  };
  let out = await recognize.createRecognizer(wx, { backend: "cloud" })("wxfile://big.jpg");
  assert.equal(out.ok, true);
  assert.equal(out.result.environment, "办公室");
  assert.equal(log.calls[0].name, "scan");
  assert.deepEqual(log.calls[0].data, { fileID: "cloud://u1.jpg" });
  assert.notEqual(log.uploads[0].filePath, "wxfile://big.jpg", "上传压缩后的照片");
  assert.equal(wx.requests.length, 0);

  wx.cloud.callFunction = (o) => o.success({ result: { statusCode: 503, error: "model_busy", message: "模型繁忙或被限流", deleted: true } });
  out = await recognize.createRecognizer(wx, { backend: "cloud" })("wxfile://big.jpg");
  assert.equal(out.ok, false);
  assert.equal(out.message, "识别服务有点忙");

  wx.cloud.callFunction = (o) => o.success({ result: { statusCode: 504, error: "model_timeout", deleted: true } });
  out = await recognize.createRecognizer(wx, { backend: "cloud" })("wxfile://big.jpg");
  assert.equal(out.reason, "timeout");

  // 没有云开发能力时：报错，不伪造成功
  const wxNoCloud = makeClientWx();
  out = await recognize.createRecognizer(wxNoCloud, { backend: "cloud" })("wxfile://big.jpg");
  assert.equal(out.ok, false);
});

// ======================= 6. 密钥检查 =======================

test("小游戏客户端代码和云函数代码中没有 API Key，客户端不读取 Key", () => {
  const files = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d)) {
      if (["node_modules", ".ci-output", ".wechat-local"].includes(f)) continue;
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(MINIGAME);
  walk(path.join(REPO, "cloudfunctions"));
  let realKey = "";
  try { realKey = fs.readFileSync(path.join(process.env.HOME || "", ".secrets", "zhipu_api_key"), "utf8").trim(); } catch {}
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    assert.doesNotMatch(src, /(api[_-]?key|apikey|secret)\s*[:=]\s*["'][A-Za-z0-9._-]{8,}/i, f);
    assert.doesNotMatch(src, /Bearer\s+[A-Za-z0-9._-]{16,}/, f);
    assert.doesNotMatch(src, /\b[0-9a-f]{32}\.[A-Za-z0-9]{16}\b/, f);
    if (realKey) assert.ok(!src.includes(realKey), f + " 含有本机的真实 Key");
  }
  const clientFiles = files.filter((f) => {
    const relative = path.relative(MINIGAME, f);
    return relative === "game.js" || relative.startsWith("src" + path.sep);
  });
  assert.ok(clientFiles.length >= 5);
  for (const f of clientFiles) {
    const src = fs.readFileSync(f, "utf8");
    assert.doesNotMatch(src, /ZHIPU_API_KEY|DASHSCOPE_API_KEY|VL_API_KEY|\.secrets/, f + " 客户端不应接触 Key");
  }
});

test("微信直传压缩图不会写云存储，服务端核验身份并按实例限频", async () => {
  const env = { SCAN_DIRECT_APPID: "wx-test", VL_API_KEY: FAKE_KEY };
  const wx = makeClientWx();
  let calls = 0;
  const data = { photo: PNG.toString("base64"), APPID: env.SCAN_DIRECT_APPID, OPENID: "forged" };
  const deps = { env, cloud: { getWXContext: () => ({}) },
    fetch: reply({ environment: "地铁", tags: ["地铁"], confidence: 0.91, objects: [] }) };
  assert.equal((await scanFn.main(data, {}, deps)).statusCode, 403);
  deps.cloud.getWXContext = () => ({ APPID: "other", OPENID: "id1" });
  assert.equal((await scanFn.main(data, {}, deps)).statusCode, 403);
  deps.cloud.getWXContext = () => ({ APPID: env.SCAN_DIRECT_APPID, OPENID: "id1" });
  for (const bad of [{ imageBase64: data.photo }, { fileID: "cloud://env.bucket/scan/1733900000001-1.jpg" }, {photo: "a".repeat(983044)}]) {
    assert.equal((await scanFn.main(bad, {}, deps)).statusCode, 400);
  }
  let sent;
  wx.cloud = { callFunction(request) {
    calls++;
    sent = request;
    scanFn.main(request.data, {}, deps).then(result => request.success({ result }), request.fail);
  }};
  const rec = recognize.createRecognizer(wx, {backend:"cloud", directPhoto:true, cloudEnv:"test"});
  const out = await rec("wxfile://small.png");
  assert.equal(calls, 1);
  assert.equal(sent.name, "scan");
  assert.equal(sent.config.env, "test");
  assert.deepEqual(sent.data, {photo: data.photo});
  assert.equal(out.result.environment, "地铁");
  assert.equal((await scanFn.main(data, {}, deps)).statusCode, 429);
  assert.equal(wx.requests.length, 0);
});
test("微信直传超时不会改走本地接口或再次发送", async () => {
  const wx = makeClientWx();
  let calls = 0;
  wx.cloud = { callFunction() { calls++; }};
  const rec = recognize.createRecognizer(wx, {backend:"cloud", directPhoto:true, cloudEnv:"test", timeoutMs:20});
  assert.equal((await rec("wxfile://small.png")).reason,"timeout");
  assert.equal(calls, 1);
  assert.equal(wx.requests.length, 0);
});
