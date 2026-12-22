// 只注入假图片和模拟模型，走真实中间件、云函数入口和两端识别逻辑。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { scanApiPlugin, parseModelOutput } from "../../game/server/scan-api.mjs";
import core from "../../cloudfunctions/scan/core.js";
import cloudFn from "../../cloudfunctions/scan/index.js";
import mini from "../src/platform/recognize.js";
import spawn from "../src/logic/spawn.js";
import flow from "../src/logic/recognizeFlow.js";
import daily from "../src/logic/daily.js";
import album from "../src/logic/album.js";

const esbuild = createRequire(new URL("../../game/package.json", import.meta.url))("esbuild");
const bundle = await esbuild.build({
  stdin: {
    contents: ["scan", "spawn", "album"].map(name => `export * as ${name} from "./${name}.ts";`).join("\n"),
    resolveDir: fileURLToPath(new URL("../../game/src/logic/", import.meta.url)),
  },
  bundle: true, format: "esm", platform: "neutral", write: false,
});
const web = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const FAKE_KEY = "mock-key";
const jpeg = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 1, 2, 3, 4]);
const base = { environment: "办公室", tags: ["办公室"], objects: ["delivery_bag"], confidence: 0.9 };
const keyboard = { kind: "keyboard", box: [0.18, 0.55, 0.82, 0.78], confidence: 0.91 };
const strap = { kind: "strap", box: [0, 0, 1, 1], confidence: 0 };
const sofa = { kind: "sofa", box: [0.1, 0, 1, 0.8], confidence: 1 };
const invalid = [
  null, {}, 1, { ...keyboard, kind: "delivery_rider" }, { ...keyboard, kind: "牛马" },
  ...[undefined, null, -0.1, 1.1, "0.9", false, NaN, Infinity].map(confidence => ({ ...keyboard, confidence })),
  ...[null, "0123", [0,0,1], [0,0,1,1,1], [0,0,0,1], [0,0,1,0], [1,0,0,1], [0,1,1,0],
    [-1,0,1,1], [0,0,2,1], [null,0,1,1], [0,"0",1,1], [0,0,NaN,1], [0,0,1,Infinity],
  ].map(box => ({ ...keyboard, box })),
];
const mixed = [{ ...keyboard, creature: "牛马", path: "private" }, ...invalid, strap, sofa];

function setForTest(t, target, key, value) {
  const original = Object.getOwnPropertyDescriptor(target, key);
  t.after(() => original ? Object.defineProperty(target, key, original) : delete target[key]);
  if (value === undefined) delete target[key];
  else Object.defineProperty(target, key, { value, configurable: true, writable: true, enumerable: true });
}

function localScan(res = new EventEmitter()) {
  return new Promise((resolve, reject) => {
    const req = Object.assign(Readable.from([jpeg]), { method: "POST", url: "/api/scan", headers: { "content-type": "image/jpeg" } });
    Object.assign(res, { setHeader() {}, end(body) { resolve({ status: this.statusCode, body: JSON.parse(body) }); } });
    scanApiPlugin().configureServer({ middlewares: { use(fn) { fn(req, res, reject); } } });
  });
}

test("浏览器方向归一化失败时释放画布，不上传原文件", async t => {
  let closed = 0;
  setForTest(t, globalThis, "createImageBitmap", async () => ({ width: 900, height: 1800, close() { closed++; } }));
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(base));
  let mode;
  const canvas = {
    getContext: () => mode === "context" ? null : { drawImage() { if (mode === "draw") throw Error(); } },
    toBlob(cb) { cb(mode === "empty" ? new Blob([]) : null); },
  };
  setForTest(t, globalThis, "document", { createElement: () => canvas });
  for (mode of ["context", "draw", "empty", "null"]) {
    const outcome = await web.scan.recognizePhoto(new Blob([jpeg]));
    assert.equal(outcome.reason, "bad_image");
    assert.equal(canvas.width + canvas.height, 0);
  }
  assert.equal(closed, 4);
  assert.equal(fetch.mock.callCount(), 0);
});

test("浏览器取消识别，压缩结束也不发照片，在途 fetch 收到取消信号", async t => {
  let release, signal;
  setForTest(t, globalThis, "createImageBitmap", async () => ({ width: 2, height: 1, close() {} }));
  setForTest(t, globalThis, "document", { createElement: () => ({
    getContext: () => ({ drawImage() {} }), toBlob(cb) { release = () => cb(new Blob([jpeg])); },
  }) });
  const fetch = t.mock.method(globalThis, "fetch", async (url, opts) => {
    signal = opts.signal;
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  for (const early of [true, false]) {
    const c = new AbortController();
    const pending = web.scan.recognizePhoto(new Blob([jpeg]), c.signal);
    await tick();
    if (early) c.abort();
    release();
    await tick();
    if (!early) c.abort();
    assert.equal((await pending).ok, false);
    assert.equal(fetch.mock.callCount(), early ? 0 : 1);
  }
  assert.equal(signal.aborted, true);
});

test("本地后端在排队或模型请求中收到断开时停止，后续请求仍能继续", async t => {
  setForTest(t, process.env, "ZHIPU_API_KEY", FAKE_KEY);
  let signal;
  const fetch = t.mock.method(globalThis, "fetch", async (_, opts) => {
    if (signal) return Response.json({ choices: [{ message: { content: JSON.stringify(base) } }] });
    signal = opts.signal;
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  });
  const active = new EventEmitter(), queued = new EventEmitter();
  const tick = () => new Promise(resolve => setImmediate(resolve));
  void localScan(active);
  await tick();
  void localScan(queued);
  await tick();
  queued.emit("close");
  active.emit("close");
  assert.equal(signal.aborted, true);
  assert.equal((await localScan()).status, 200);
  assert.equal(fetch.mock.callCount(), 2);
});

async function checkPipeline(t, output, flag, expected) {
  setForTest(t, process.env, "ZHIPU_API_KEY", FAKE_KEY);
  setForTest(t, process.env, "SCAN_ANCHORS", flag);
  setForTest(t, globalThis, "createImageBitmap", async () => ({ width: 2, height: 1, close() {} }));
  setForTest(t, globalThis, "document", { createElement: () => ({
    getContext: () => ({ drawImage() {} }), toBlob(cb) { cb(new Blob([jpeg], { type: "image/jpeg" })); },
  }) });
  const prompts = [];
  async function model(url, options) {
    const parts = JSON.parse(options.body).messages[0].content;
    prompts.push(parts.find(p => p.type === "text").text);
    assert.equal(parts.filter(p => p.type === "image_url").length, 1);
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
  }
  let requests = 0, local;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url !== "/api/scan") return model(url, opts);
    requests++;
    local = await localScan();
    return Response.json(local.body, { status: local.status });
  });
  const webOutcome = await web.scan.recognizePhoto(new Blob([jpeg]));
  assert.equal(requests, 1);
  assert.equal(prompts.length, 1);
  assert.equal(local.status, 200);
  assert.deepEqual(webOutcome, { ok: true, result: expected });
  const fileID = "cloud://test.bucket/scan/1733900000000-123.jpg";
  let deletions = 0;
  const cloud = await cloudFn.main({ fileID }, {}, {
    env: { VL_API_KEY: FAKE_KEY, SCAN_ANCHORS: flag }, fetch: model,
    cloud: {
      async downloadFile() { return { fileContent: jpeg }; },
      async deleteFile({ fileList }) {
        deletions++;
        assert.deepEqual(fileList, [fileID]);
        return { fileList: [{ fileID, status: 0 }] };
      },
    },
  });
  assert.equal(deletions, 1);
  assert.equal(cloud.deleted, true);
  assert.equal(cloud.statusCode, 200);
  assert.equal(prompts.length, 2);
  assert.equal(prompts[0], prompts[1]);
  if (flag === "1") {
    for (const word of ["anchors", "keyboard", "strap", "sofa", "左上角", "左、上、右、下", "忽略人脸"]) {
      assert.ok(prompts[0].includes(word));
    }
  } else {
    assert.equal(prompts[0], core.PROMPT);
    assert.doesNotMatch(prompts[0], /anchors/);
  }
  for (const response of [local.body, cloud]) {
    const { elapsedMs, statusCode, deleted, ...fields } = response;
    assert.deepEqual(fields, expected);
    assert.deepEqual(mini.outcomeFromResponse(200, response), webOutcome);
    assert.deepEqual(web.scan.validResult(response), expected);
  }
}

for (const flag of [undefined, "0", "true"]) {
  test("关闭时原提示词与响应不变，忽略模型多给的位置 " + flag, t =>
    checkPipeline(t, { ...base, anchors: mixed }, flag, base));
}
test("一次请求返回三类位置，过滤坏项和多余字段，外卖目标独立", t =>
  checkPipeline(t, { ...base, objects: ["keyboard", "delivery_bag"], anchors: mixed }, "1",
    { ...base, anchors: [keyboard, strap, sofa] }));
test("开启时仍能处理旧 scene", t =>
  checkPipeline(t, { scene: "office", confidence: 0.9, objects: base.objects }, "1", base));
test("开启时缺少位置，保持正常识别", t => checkPipeline(t, base, "1", base));
test("全部位置无效，保持正常识别", t => checkPipeline(t, { ...base, anchors: invalid }, "1", base));

test("两端重新校验不可信响应，旧格式兼容，位置不能替代环境", () => {
  for (const parse of [web.scan.validResult, mini.validResult]) {
    assert.deepEqual(parse({ ...base, objects: ["keyboard", "delivery_bag", null], anchors: mixed }), { ...base, anchors: [keyboard, strap, sofa] });
    for (const anchors of [null, {}, "[]", [], invalid]) assert.deepEqual(parse({ ...base, anchors }), base);
    assert.deepEqual(parse({ scene: "office", confidence: 0.9, objects: base.objects }), { ...base, scene: "office" });
    assert.equal(parse({ anchors: [keyboard] }), null);
  }
  for (const parse of [parseModelOutput, core.parseModelOutput]) {
    assert.equal(parse(JSON.stringify({ anchors: [keyboard] }), true), null);
    assert.deepEqual(parse(JSON.stringify({ ...base, anchors: [keyboard] })), base);
  }
});

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    dump: () => JSON.stringify([...values.values()]),
  };
}

test("AI 选角、稀有度、扣次和入册不受位置影响", t => {
  const miniStore = memoryStorage(), webStore = memoryStorage();
  setForTest(t, globalThis, "localStorage", webStore);
  const counter = daily.createDaily({ storage: miniStore });
  const book = album.createAlbum({ storage: miniStore });
  const chosen = { ...base, creatureId:"niu-ma", reason:"桌上文件成堆" };
  const located = { ...chosen, anchors: [keyboard, strap, sofa] };
  for (const impl of [spawn, web.spawn]) {
    assert.equal(impl.spawnCreature(located).creature.id, chosen.creatureId);
    for (const seed of [0, 0.25, 0.5, 0.85, 0.999]) {
      function draw(input) {
        let calls = 0;
        const encounter = impl.spawnCreature(input, () => (seed + (calls++) * 0.17) % 1);
        assert.deepEqual(encounter.anchors, input.anchors);
        return [encounter.creature.id, encounter.creature.rarity, calls];
      }
      assert.deepEqual(draw(located), draw(chosen));
    }
  }
  for (const input of [chosen, located]) {
    const before = counter.remainingScans();
    const result = flow.handleRecognizeOutcome(counter, mini.outcomeFromResponse(200, input), { rng: () => 0.37 });
    assert.equal(result.next, "encounter");
    assert.equal(result.consumed, true);
    assert.equal(counter.remainingScans(), before - 1);
    const browser = web.spawn.spawnCreature(web.scan.validResult(input), () => 0.37);
    assert.equal(result.encounter.creature.id, browser.creature.id);
    assert.deepEqual(result.encounter.anchors, input.anchors);
    const m = book.addCatch(result.encounter.creature.id, result.encounter.scene);
    const w = web.album.addCatch(browser.creature.id, browser.scene);
    assert.equal(m.count, input === chosen ? 1 : 2);
    assert.equal(w.count, m.count);
  }
  for (const store of [miniStore, webStore]) assert.doesNotMatch(store.dump(), /anchors|keyboard|0\.91/);
});

test("无法判断环境时，有位置也不产生相遇，沿用原扣次规则", async t => {
  const unknown = { ...base, environment: "无法判断", tags: [], objects: [], anchors: [keyboard] };
  await checkPipeline(t, unknown, "1", unknown);
  const counter = daily.createDaily({ storage: memoryStorage() });
  const before = counter.remainingScans();
  const result = flow.handleRecognizeOutcome(counter, mini.outcomeFromResponse(200, { ...unknown, creatureId:null, reason:"看不清" }));
  assert.equal(result.next, "unknown");
  assert.equal(counter.remainingScans(), before - 1);
  assert.equal(web.spawn.spawnCreature(web.scan.validResult(unknown)), null);
});
