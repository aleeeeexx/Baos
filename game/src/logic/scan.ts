import type { PhotoAnchor, ScanResult } from "./spawn";

/** 本地识别后端地址（Vite 开发 / 预览服务器的中间件）。正式版改为调用微信云函数。 */
export const SCAN_ENDPOINT = "/api/scan";

/** 客户端等待上限。PRD 初始设计值 5 秒，但免费测试模型实际常超过 5 秒，本地先放宽到 35 秒。 */
export const SCAN_TIMEOUT_MS = 35000;

const LEGACY_SCENES = ["subway", "office", "home", "street", "unknown"] as const;
const DELIVERY_OBJECTS = ["delivery_rider", "delivery_bag", "delivery_box"];
const MAX_EDGE = 1024;

export type RecognizeOutcome =
  | { ok: true; result: ScanResult }
  | { ok: false; reason: "timeout" | "network" | "server" | "bad_image"; message: string };

/** 上传前压缩：长边不超过 1024，转 JPEG，减少上传和模型耗时 */
export async function compressPhoto(file: Blob): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const w = canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    const h = canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法创建照片画布");
    ctx.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    // Never substitute the original file with its EXIF metadata and unverified axes.
    if (!blob || !blob.size) throw new Error("无法导出照片");
    return blob;
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

function withAnchors(result: ScanResult, raw: unknown): ScanResult {
  if (!Array.isArray(raw)) return result;
  const anchors: PhotoAnchor[] = [];
  for (const item of raw) {
    if (!item || !["keyboard", "strap", "sofa"].includes(item.kind)) continue;
    const { kind, box, confidence } = item;
    if (!Array.isArray(box) || box.length !== 4) continue;
    const [left, top, right, bottom] = box;
    if (![left, top, right, bottom, confidence].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) continue;
    if (right <= left || bottom <= top) continue;
    anchors.push({ kind, box: [left, top, right, bottom], confidence });
  }
  if (anchors.length) result.anchors = anchors;
  return result;
}

export function validResult(data: unknown): ScanResult | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const confidence = typeof d.confidence === "number" ? d.confidence : 0;
  const objects = Array.isArray(d.objects)
    ? d.objects.filter((o): o is string => typeof o === "string" && DELIVERY_OBJECTS.includes(o))
    : [];
  if (typeof d.environment === "string" && d.environment.trim()) {
    let environment = d.environment.trim();
    if (environment.toLowerCase() === "unknown" || environment === "未知") environment = "无法判断";
    const tags = Array.isArray(d.tags)
      ? d.tags.filter((t): t is string => typeof t === "string" && !!t.trim()).map((t) => t.trim())
      : [];
    const result: ScanResult = { environment, tags, confidence, objects };
    if (d.creatureId === null || typeof d.creatureId === "string") result.creatureId = d.creatureId;
    if (typeof d.reason === "string") result.reason = d.reason;
    return withAnchors(result, d.anchors);
  }
  if (typeof d.scene === "string" && (LEGACY_SCENES as readonly string[]).includes(d.scene)) {
    const scene = d.scene;
    const envMap: Record<string, string> = {
      subway: "地铁",
      office: "办公室",
      home: "家",
      street: "马路",
      unknown: "无法判断",
    };
    const env = envMap[scene]!;
    return withAnchors({
      environment: env,
      tags: scene === "unknown" ? [] : [env],
      confidence,
      objects,
      scene,
    }, d.anchors);
  }
  return null;
}

/**
 * 真实识别：把照片发给本地后端，由后端调用视觉模型。
 * API Key 只在后端，客户端不接触。失败时不回退到模拟结果。
 */
export async function recognizePhoto(image: Blob, signal?: AbortSignal, recentIds: string[] = []): Promise<RecognizeOutcome> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, SCAN_TIMEOUT_MS);
  try {
    let photo: Blob;
    try {
      photo = await compressPhoto(image);
    } catch {
      return { ok: false, reason: "bad_image", message: "这张照片无法读取，请换一张" };
    }
    if (controller.signal.aborted) return { ok: false, reason: "timeout", message: "识别已结束" };
    const res = await fetch(SCAN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": photo.type || "image/jpeg", "X-Baos-Recent": JSON.stringify(recentIds) },
      body: photo,
      signal: controller.signal,
    });
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const err = (data as { error?: string; message?: string } | null) ?? {};
      if (err.error === "bad_image") {
        return { ok: false, reason: "bad_image", message: "这张照片无法识别，请换一张" };
      }
      if (err.error === "model_timeout" || res.status === 504) {
        return { ok: false, reason: "timeout", message: "识别超时了" };
      }
      if (err.error === "model_busy") {
        return { ok: false, reason: "server", message: "识别服务有点忙" };
      }
      return { ok: false, reason: "server", message: "识别服务暂时不可用" };
    }
    const result = validResult(data);
    if (!result) {
      return { ok: false, reason: "server", message: "识别结果异常" };
    }
    return { ok: true, result };
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      return { ok: false, reason: "timeout", message: "识别超时了" };
    }
    return { ok: false, reason: "network", message: "网络连接失败" };
  } finally {
    signal?.removeEventListener("abort", cancel);
    clearTimeout(timer);
  }
}
