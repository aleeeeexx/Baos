import type { ScanResult } from "./spawn";
import type { Scene } from "../data/creatures";

/** 本地识别后端地址（Vite 开发 / 预览服务器的中间件）。正式版改为调用微信云函数。 */
export const SCAN_ENDPOINT = "/api/scan";

/** 客户端等待上限。PRD 初始设计值 5 秒，但免费测试模型实际常超过 5 秒，本地先放宽到 35 秒。 */
export const SCAN_TIMEOUT_MS = 35000;

const SCENES: Scene[] = ["subway", "office", "home", "street", "unknown"];
const MAX_EDGE = 1024;

export type RecognizeOutcome =
  | { ok: true; result: ScanResult }
  | { ok: false; reason: "timeout" | "network" | "server" | "bad_image"; message: string };

/** 上传前压缩：长边不超过 1024，转 JPEG，减少上传和模型耗时 */
export async function compressPhoto(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.85),
  );
  canvas.width = 0;
  canvas.height = 0;
  return blob ?? file;
}

function validResult(data: unknown): ScanResult | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (typeof d.scene !== "string" || !SCENES.includes(d.scene as Scene)) return null;
  return {
    scene: d.scene as Scene,
    confidence: typeof d.confidence === "number" ? d.confidence : 0,
    objects: Array.isArray(d.objects) ? d.objects.filter((o): o is string => typeof o === "string") : [],
  };
}

/**
 * 真实识别：把照片发给本地后端，由后端调用视觉模型。
 * API Key 只在后端，客户端不接触。失败时不回退到模拟结果。
 */
export async function recognizePhoto(image: Blob): Promise<RecognizeOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCAN_TIMEOUT_MS);
  try {
    let photo: Blob;
    try {
      photo = await compressPhoto(image);
    } catch {
      return { ok: false, reason: "bad_image", message: "这张照片无法读取，请换一张" };
    }
    const res = await fetch(SCAN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": photo.type || "image/jpeg" },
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
    clearTimeout(timer);
  }
}
