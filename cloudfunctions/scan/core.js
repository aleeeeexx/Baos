/**
 * 识别核心逻辑（与运行环境无关，可在本地 Node 里测试）。
 *
 * 规则对照本地识别后端 game/server/scan-api.mjs：
 * - 输出 environment（自由中文环境名或「无法判断」）、tags、objects、confidence；兼容旧 scene 四场景字段。
 * - objects 只保留 delivery_rider / delivery_bag / delivery_box，去重。
 * - 提示词要求只根据周围环境判断，忽略人脸，不对人脸做任何分析。
 * - 输入只接受 JPEG / PNG / WebP，最大 8MB。
 * - 照片只在内存中处理，识别结束后由调用方删除（见 index.js 的 finally）。
 *
 * 模型：
 * - 正式模型：通义 qwen3-vl-flash（阿里云百炼，OpenAI 兼容接口）。
 * - 开发测试：智谱 glm-4.6v-flashx。
 * - 选择：SCAN_PROVIDER=qwen|zhipu；未设置时，有 VL_API_KEY / DASHSCOPE_API_KEY 用通义，否则有 ZHIPU_API_KEY 用智谱，都没有时按正式模型通义处理（返回 no_key）。
 *
 * API Key 只从传入的 env（云开发环境变量）读取，不写在代码里，也不出现在返回值中。
 */
"use strict";

var selection = require("./selection");
var anchors = require("./anchors");
var LEGACY_SCENES = ["subway", "office", "home", "street", "unknown"];
var OBJECTS = ["delivery_rider", "delivery_bag", "delivery_box"];
var MAX_BYTES = 8 * 1024 * 1024;

var PROMPT = [
  "你是一个游戏的环境识别器。请描述这张照片拍摄的环境，不要猜测或点名任何游戏角色。",
  "输出字段：",
  "- environment：简短中文环境名称，例如「办公室工位」「地铁车厢」「咖啡馆」「健身房」。不要限定在固定列表。若画面模糊、太近或无法判断环境，填「无法判断」。",
  "- tags：环境特征字符串数组，尽量包含地点、可见物件、可见状态（如拥挤、排队）。可用常见中文说法，不必与某词表完全一致。",
  "- objects：画面中出现的关键目标，只能从 delivery_rider（外卖员，如穿外卖服、骑电动车送餐、背外卖箱的人）、delivery_bag（外卖袋）、delivery_box（外卖盒/外卖箱）中选，没有则为空数组。",
  "- confidence：0.0 到 1.0。",
  "只根据周围环境判断。照片里如果有人的脸，忽略人脸，不要对人脸做任何分析，不要描述或识别任何人。",
  "只输出一个 JSON 对象，不要输出其他文字：{\"environment\":\"环境名称或无法判断\",\"tags\":[],\"objects\":[],\"confidence\":0.0到1.0}"
].join("\n");

var PROVIDERS = {
  qwen: {
    name: "qwen",
    defaultModel: "qwen3-vl-flash",
    defaultUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
    keyNames: ["VL_API_KEY", "DASHSCOPE_API_KEY"],
  },
  zhipu: {
    name: "zhipu",
    defaultModel: "glm-4.6v-flashx",
    defaultUrl: "https://open.bigmodel.cn/api/paas/v4/chat/completions",
    keyNames: ["ZHIPU_API_KEY", "VL_API_KEY"],
  },
};

function str(v) {
  return typeof v === "string" ? v.trim() : "";
}

/** 决定使用哪个模型和 Key。返回 { provider, model, url, key, timeoutMs, anchorsEnabled } */
function resolveModelConfig(env) {
  env = env || {};
  var p = str(env.SCAN_PROVIDER).toLowerCase();
  var provider;
  if (p === "qwen" || p === "dashscope" || p === "tongyi") provider = PROVIDERS.qwen;
  else if (p === "zhipu" || p === "glm") provider = PROVIDERS.zhipu;
  else if (str(env.VL_API_KEY) || str(env.DASHSCOPE_API_KEY)) provider = PROVIDERS.qwen;
  else if (str(env.ZHIPU_API_KEY)) provider = PROVIDERS.zhipu;
  else provider = PROVIDERS.qwen;
  var key = "";
  for (var i = 0; i < provider.keyNames.length && !key; i++) key = str(env[provider.keyNames[i]]);
  var timeout = Number(env.SCAN_MODEL_TIMEOUT_MS || 30000);
  if (!Number.isFinite(timeout) || timeout <= 0) timeout = 30000;
  return {
    provider: provider.name,
    model: str(env.SCAN_MODEL) || (provider.name === "zhipu" ? str(env.ZHIPU_MODEL) : "") || provider.defaultModel,
    url: str(env.SCAN_MODEL_URL) || (provider.name === "zhipu" ? str(env.ZHIPU_API_URL) : "") || provider.defaultUrl,
    key: key,
    timeoutMs: timeout,
    anchorsEnabled: env.SCAN_ANCHORS === "1",
  };
}

function toBuffer(input) {
  if (!input) return null;
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(input)) return input;
  if (input instanceof ArrayBuffer) return Buffer.from(input);
  if (ArrayBuffer.isView(input)) return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  return null;
}

function detectMime(buf) {
  if (!buf) return null;
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** 校验模型输出：environment + tags；兼容旧 scene 字段 */
function parseModelOutput(text, anchorsEnabled, selectRole) {
  if (typeof text !== "string") return null;
  var raw = text.trim();
  var fence = String.fromCharCode(96).repeat(3);
  if (raw.indexOf(fence) === 0) {
    raw = raw.slice(3).replace(/^json\s*/i, "");
    if (raw.slice(-3) === fence) raw = raw.slice(0, -3);
    raw = raw.trim();
  }
  var s = raw.indexOf("{");
  var e = raw.lastIndexOf("}");
  if (s === -1 || e === -1 || e <= s) return null;
  var obj;
  try {
    obj = JSON.parse(raw.slice(s, e + 1));
  } catch (err) {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;

  var confidence = Number(obj.confidence);
  if (!Number.isFinite(confidence)) confidence = 0;
  confidence = Math.max(0, Math.min(1, confidence));

  var objects = [];
  if (Array.isArray(obj.objects)) {
    obj.objects.forEach(function (o) {
      if (typeof o !== "string") return;
      var v = o.trim().toLowerCase();
      if (OBJECTS.indexOf(v) !== -1 && objects.indexOf(v) === -1) objects.push(v);
    });
  }

  var environment = typeof obj.environment === "string" ? obj.environment.trim() : "";
  var tags = [];
  if (Array.isArray(obj.tags)) {
    obj.tags.forEach(function (t) {
      if (typeof t !== "string") return;
      var tv = t.trim();
      if (tv && tags.indexOf(tv) === -1) tags.push(tv);
    });
  }

  // 兼容旧输出：仅有 scene
  if (!environment && typeof obj.scene === "string") {
    var scene = obj.scene.trim().toLowerCase();
    if (LEGACY_SCENES.indexOf(scene) === -1) return null;
    environment = ({ subway: "地铁", office: "办公室", home: "家", street: "马路", unknown: "无法判断" })[scene];
    if (scene !== "unknown" && tags.length === 0) tags = [environment];
  }

  if (!environment) return null;

  // 无法判断：统一文案
  var low = environment.toLowerCase();
  if (low === "unknown" || environment === "未知" || environment === "无法判断") {
    environment = "无法判断";
  }

  var result = { environment: environment, tags: tags, objects: objects, confidence: confidence };
  if (selectRole && !selection.applySelection(result, obj)) return null;
  return anchorsEnabled ? anchors.withAnchors(result, obj.anchors) : result;
}

function buildPayload(cfg, imageBuf, mime) {
  // 旧客户端省略 recentIds 时沿用环境识别协议。新客户端首次扫描传空数组。
  var prompt = cfg.recentIds === undefined ? PROMPT : selection.selectionPrompt(cfg.recentIds);
  var payload = {
    model: cfg.model,
    messages: [
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: "data:" + mime + ";base64," + imageBuf.toString("base64") } },
          { type: "text", text: cfg.anchorsEnabled ? anchors.anchorPrompt(prompt) : prompt },
        ],
      },
    ],
    temperature: cfg.recentIds === undefined ? 0.1 : 0.7,
  };
  if (cfg.provider === "zhipu") payload.thinking = { type: "disabled" };
  else payload.enable_thinking = false;
  return payload;
}

/**
 * 调用视觉模型。fetchImpl 可注入（测试用模拟响应）。
 * 返回 { status, body }，含义同本地后端：
 *   200 { environment, tags, objects, confidence, anchors?, elapsedMs }
 *   4xx/5xx { error, message }
 */
async function callModel(imageBuf, mime, cfg, fetchImpl) {
  fetchImpl = fetchImpl || (typeof fetch === "function" ? fetch : null);
  if (!cfg.key) {
    return { status: 503, body: { error: "no_key", message: "后端未配置视觉模型 API Key" } };
  }
  if (!fetchImpl) {
    return { status: 502, body: { error: "model_network", message: "运行环境不支持 fetch" } };
  }
  var started = Date.now();
  var controller = typeof AbortController === "function" ? new AbortController() : null;
  var timer = null;
  var timedOut = false;
  var timeoutPromise = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      timedOut = true;
      if (controller) controller.abort();
      var e = new Error("timeout");
      e.name = "TimeoutError";
      reject(e);
    }, cfg.timeoutMs);
  });
  var res;
  var text;
  try {
    res = await Promise.race([
      fetchImpl(cfg.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.key },
        body: JSON.stringify(buildPayload(cfg, imageBuf, mime)),
        signal: controller ? controller.signal : undefined,
      }),
      timeoutPromise,
    ]);
    text = await Promise.race([res.text(), timeoutPromise]);
  } catch (err) {
    var timeout = timedOut || (err && (err.name === "TimeoutError" || err.name === "AbortError"));
    return {
      status: timeout ? 504 : 502,
      body: {
        error: timeout ? "model_timeout" : "model_network",
        message: timeout ? "模型响应超时" : "无法连接模型服务",
        elapsedMs: Date.now() - started,
      },
    };
  } finally {
    clearTimeout(timer);
  }
  var elapsedMs = Date.now() - started;
  if (!res.ok) {
    var code = "";
    try {
      var ej = JSON.parse(text);
      if (ej && ej.error && ej.error.code != null) code = String(ej.error.code);
    } catch (e) {}
    var limited = res.status === 429;
    return {
      status: limited ? 503 : 502,
      body: {
        error: limited ? "model_busy" : res.status === 401 ? "model_auth" : "model_error",
        message: limited ? "模型繁忙或被限流" : "模型返回错误",
        upstreamStatus: res.status,
        upstreamCode: code,
        elapsedMs: elapsedMs,
      },
    };
  }
  var content = "";
  try {
    var data = JSON.parse(text);
    var c = data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : "";
    content = typeof c === "string" ? c : Array.isArray(c) ? c.map(function (p) { return (p && p.text) || ""; }).join("") : "";
  } catch (e) {}
  var parsed = parseModelOutput(content, cfg.anchorsEnabled, cfg.recentIds !== undefined);
  if (!parsed) {
    return { status: 502, body: { error: "bad_model_output", message: "模型输出不符合约定格式", elapsedMs: elapsedMs } };
  }
  return { status: 200, body: Object.assign(parsed, { elapsedMs: elapsedMs }) };
}

/**
 * 识别一张图片（二进制）。返回 { status, body }。
 * 不保存图片；调用方在结束后删除云存储 / 临时文件中的照片。
 */
async function recognizeImage(imageInput, options) {
  options = options || {};
  var image = toBuffer(imageInput);
  if (image && image.length > MAX_BYTES) {
    return { status: 413, body: { error: "bad_image", message: "图片过大或读取失败" } };
  }
  var mime = detectMime(image);
  if (!image || !image.length || !mime) {
    return { status: 400, body: { error: "bad_image", message: "请上传 JPEG / PNG / WebP 图片" } };
  }
  var cfg = resolveModelConfig(options.env || {});
  cfg.recentIds = options.recentIds;
  var result = await callModel(image, mime, cfg, options.fetch);
  image = null;
  return result;
}

module.exports = {
  LEGACY_SCENES: LEGACY_SCENES,
  SCENES: LEGACY_SCENES,
  OBJECTS: OBJECTS,
  MAX_BYTES: MAX_BYTES,
  PROMPT: PROMPT,
  resolveModelConfig: resolveModelConfig,
  detectMime: detectMime,
  parseModelOutput: parseModelOutput,
  buildPayload: buildPayload,
  recognizeImage: recognizeImage,
};
