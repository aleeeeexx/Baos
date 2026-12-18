/**
 * 本地开发用识别后端（Vite 中间件）。
 *
 * POST /api/scan   body = 图片二进制（Content-Type: image/jpeg|png|webp），或 multipart/form-data 的 photo 字段
 *   成功：200 { environment, tags, objects, confidence, anchors?, elapsedMs }
 *   失败：4xx/5xx { error, message }   —— 客户端据此提示重试，不扣次数
 * GET  /api/scan/health  { ok, keyConfigured, model }
 *
 * Key 读取顺序：环境变量 ZHIPU_API_KEY → 仓库外文件（ZHIPU_API_KEY_FILE，默认 ~/.secrets/zhipu_api_key）。
 * Key 只在 Node 进程里使用，不会进入前端代码或打包产物。
 * 照片只在内存中处理，识别结束后不落盘、不保存。
 */
import anchors from "../../cloudfunctions/scan/anchors.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const LEGACY_SCENES = ["subway", "office", "home", "street", "unknown"];
const OBJECTS = ["delivery_rider", "delivery_bag", "delivery_box"];
const MAX_BYTES = 8 * 1024 * 1024;

const MODEL = process.env.ZHIPU_MODEL || "glm-4.6v-flashx";
const API_URL =
  process.env.ZHIPU_API_URL || "https://open.bigmodel.cn/api/paas/v4/chat/completions";
const MODEL_TIMEOUT_MS = Number(process.env.SCAN_MODEL_TIMEOUT_MS || 30000);

const PROMPT = [
  "你是一个游戏的环境识别器。请描述这张照片拍摄的环境，不要猜测或点名任何游戏角色。",
  "输出字段：",
  "- environment：简短中文环境名称，例如「办公室工位」「地铁车厢」「咖啡馆」「健身房」。不要限定在固定列表。若画面模糊、太近或无法判断环境，填「无法判断」。",
  "- tags：环境特征字符串数组，尽量包含地点、可见物件、可见状态（如拥挤、排队）。可用常见中文说法，不必与某词表完全一致。",
  "- objects：画面中出现的关键目标，只能从 delivery_rider（外卖员，如穿外卖服、骑电动车送餐、背外卖箱的人）、delivery_bag（外卖袋）、delivery_box（外卖盒/外卖箱）中选，没有则为空数组。",
  "- confidence：0.0 到 1.0。",
  "只根据周围环境判断。照片里如果有人的脸，忽略人脸，不要对人脸做任何分析，不要描述或识别任何人。",
  '只输出一个 JSON 对象，不要输出其他文字：{"environment":"环境名称或无法判断","tags":[],"objects":[],"confidence":0.0到1.0}',
].join("\n");

function loadKey() {
  const env = (process.env.ZHIPU_API_KEY || "").trim();
  if (env) return env;
  const file =
    process.env.ZHIPU_API_KEY_FILE || path.join(os.homedir(), ".secrets", "zhipu_api_key");
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

function detectMime(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)
    return "image/png";
  if (
    buf.length > 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  )
    return "image/webp";
  return null;
}

/** 从 multipart/form-data 中取出 photo 字段的二进制 */
function extractMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || "");
  if (!m) return null;
  const boundary = Buffer.from("--" + (m[1] || m[2]).trim());
  let start = buf.indexOf(boundary);
  while (start !== -1) {
    const headStart = start + boundary.length;
    const headEnd = buf.indexOf("\r\n\r\n", headStart);
    if (headEnd === -1) return null;
    const headers = buf.toString("latin1", headStart, headEnd);
    const next = buf.indexOf(boundary, headEnd + 4);
    if (next === -1) return null;
    if (/name="photo"/.test(headers)) {
      return buf.subarray(headEnd + 4, next - 2); // 去掉结尾的 \r\n
    }
    start = next;
  }
  return null;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BYTES) {
        reject(Object.assign(new Error("too large"), { code: "too_large" }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** 校验模型输出：environment + tags；兼容旧 scene 字段 */
export function parseModelOutput(text, anchorsEnabled = false) {
  if (typeof text !== "string") return null;
  let raw = text.trim();
  const fence = String.fromCharCode(96).repeat(3);
  if (raw.startsWith(fence)) {
    raw = raw.slice(3).replace(/^json\s*/i, "");
    if (raw.endsWith(fence)) raw = raw.slice(0, -3);
    raw = raw.trim();
  }
  const s = raw.indexOf("{");
  const e = raw.lastIndexOf("}");
  if (s === -1 || e === -1 || e <= s) return null;
  let obj;
  try {
    obj = JSON.parse(raw.slice(s, e + 1));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;

  let confidence = Number(obj.confidence);
  if (!Number.isFinite(confidence)) confidence = 0;
  confidence = Math.max(0, Math.min(1, confidence));

  const objects = Array.isArray(obj.objects)
    ? [...new Set(obj.objects.filter((o) => typeof o === "string").map((o) => o.trim().toLowerCase()))].filter(
        (o) => OBJECTS.includes(o),
      )
    : [];

  let environment = typeof obj.environment === "string" ? obj.environment.trim() : "";
  const tags = [];
  if (Array.isArray(obj.tags)) {
    for (const t of obj.tags) {
      if (typeof t !== "string") continue;
      const tv = t.trim();
      if (tv && !tags.includes(tv)) tags.push(tv);
    }
  }

  if (!environment && typeof obj.scene === "string") {
    const scene = obj.scene.trim().toLowerCase();
    if (!LEGACY_SCENES.includes(scene)) return null;
    environment = { subway: "地铁", office: "办公室", home: "家", street: "马路", unknown: "无法判断" }[scene];
    if (scene !== "unknown" && tags.length === 0) tags.push(environment);
  }

  if (!environment) return null;
  const low = environment.toLowerCase();
  if (low === "unknown" || environment === "无法判断") environment = "无法判断";

  const result = { environment, tags, objects, confidence };
  return anchorsEnabled ? anchors.withAnchors(result, obj.anchors) : result;
}

// 免费模型并发约 1：本地串行处理，避免并发触发限流
let chain = Promise.resolve();
function enqueue(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

async function callModel(imageBuf, mime, signal) {
  const anchorsEnabled = process.env.SCAN_ANCHORS === "1";
  const key = loadKey();
  if (!key) {
    return { status: 503, body: { error: "no_key", message: "后端未配置智谱 API Key" } };
  }
  const payload = {
    model: MODEL,
    messages: [
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: "data:" + mime + ";base64," + imageBuf.toString("base64") } },
          { type: "text", text: anchorsEnabled ? anchors.anchorPrompt(PROMPT) : PROMPT },
        ],
      },
    ],
    thinking: { type: "disabled" },
    temperature: 0.1,
  };
  const started = Date.now();
  let res, text;
  try {
    res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify(payload),
      signal,
    });
    text = await res.text();
  } catch (err) {
    const timeout = err && (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      status: timeout ? 504 : 502,
      body: {
        error: timeout ? "model_timeout" : "model_network",
        message: timeout ? "模型响应超时" : "无法连接模型服务",
        elapsedMs: Date.now() - started,
      },
    };
  }
  const elapsedMs = Date.now() - started;
  if (!res.ok) {
    let code = "";
    try {
      code = String(JSON.parse(text)?.error?.code ?? "");
    } catch {}
    const limited = res.status === 429;
    return {
      status: limited ? 503 : 502,
      body: {
        error: limited ? "model_busy" : res.status === 401 ? "model_auth" : "model_error",
        message: limited ? "模型繁忙或被限流" : "模型返回错误",
        upstreamStatus: res.status,
        upstreamCode: code,
        elapsedMs,
      },
    };
  }
  let content = "";
  let usage;
  try {
    const data = JSON.parse(text);
    usage = data?.usage;
    const c = data?.choices?.[0]?.message?.content;
    content = typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => p?.text || "").join("") : "";
  } catch {}
  const parsed = parseModelOutput(content, anchorsEnabled);
  if (!parsed) {
    return {
      status: 502,
      body: { error: "bad_model_output", message: "模型输出不符合约定格式", elapsedMs },
    };
  }
  return { status: 200, body: { ...parsed, elapsedMs, usage } };
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

async function handle(req, res) {
  const url = (req.url || "").split("?")[0];
  if (url === "/api/scan/health") {
    sendJson(res, 200, { ok: true, keyConfigured: Boolean(loadKey()), model: MODEL });
    return;
  }
  if (url !== "/api/scan") {
    sendJson(res, 404, { error: "not_found", message: "not found" });
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "method", message: "POST only" });
    return;
  }
  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    sendJson(res, err && err.code === "too_large" ? 413 : 400, {
      error: "bad_image",
      message: "图片过大或读取失败",
    });
    return;
  }
  const ct = String(req.headers["content-type"] || "");
  let image = body;
  if (ct.startsWith("multipart/form-data")) {
    image = extractMultipart(body, ct);
  }
  const mime = image ? detectMime(image) : null;
  if (!image || !mime) {
    sendJson(res, 400, { error: "bad_image", message: "请上传 JPEG / PNG / WebP 图片" });
    return;
  }
  if (res.destroyed) return;
  const controller = new AbortController();
  // Release queued photos on disconnect and abort any active model request.
  const cancel = () => {
    image = body = null;
    controller.abort();
  };
  res.once("close", cancel);
  let result;
  try {
    result = await enqueue(async () => {
      if (controller.signal.aborted || res.destroyed) return;
      const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
      try {
        return await callModel(image, mime, controller.signal);
      } finally {
        clearTimeout(timer);
      }
    });
  } finally {
    res.off("close", cancel);
    image = body = null;
  }
  if (!result || res.destroyed) return;
  // 只记录结果与耗时，不记录图片、不记录 Key
  const b = result.body;
  console.log(
    "[scan] " +
      new Date().toISOString() +
      " -> " +
      result.status +
      " " +
      (b.environment || b.scene
        ? "env=" +
          (b.environment || b.scene) +
          " objects=" +
          JSON.stringify(b.objects)
        : "error=" + b.error + (b.upstreamCode ? " upstream=" + b.upstreamStatus + "/" + b.upstreamCode : "")) +
      " " +
      (b.usage ? "tokens=" + b.usage.prompt_tokens + "/" + b.usage.completion_tokens + "/" + b.usage.total_tokens + " " : "") +
      (b.elapsedMs ?? "-") +
      "ms",
  );
  sendJson(res, result.status, result.body);
}

export function scanApiPlugin() {
  const attach = (server) => {
    server.middlewares.use((req, res, next) => {
      if (!(req.url || "").startsWith("/api/scan")) return next();
      handle(req, res).catch(() => {
        if (!res.headersSent) sendJson(res, 500, { error: "server_error", message: "后端内部错误" });
      });
    });
  };
  return {
    name: "baos-scan-api",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
