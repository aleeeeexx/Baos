import type { ScanResult } from "./spawn";
import type { Scene } from "../data/creatures";

export type ScanMode = "mock" | "remote";

/** 开发用模拟识别：按按钮或样例返回场景。真实模型只应在云函数侧调用。 */
export async function mockRecognize(scene: Scene, withRider = false): Promise<ScanResult> {
  await delay(800 + Math.random() * 700);
  if (scene === "unknown") {
    return { scene: "unknown", confidence: 0.2, objects: [] };
  }
  return {
    scene,
    confidence: 0.75 + Math.random() * 0.2,
    objects: withRider ? ["delivery_rider"] : [],
  };
}

/**
 * 预留真实识别入口。没有后端 / 密钥时回退到 mock。
 * API Key 绝不能放进客户端。
 */
export async function recognizePhoto(
  _imageBlob: Blob | null,
  options: {
    mode: ScanMode;
    mockScene?: Scene;
    mockRider?: boolean;
    endpoint?: string;
  },
): Promise<ScanResult> {
  if (options.mode === "remote" && options.endpoint) {
    try {
      const form = new FormData();
      if (_imageBlob) form.append("photo", _imageBlob, "scan.jpg");
      const res = await fetch(options.endpoint, { method: "POST", body: form });
      if (!res.ok) throw new Error("scan HTTP " + res.status);
      return (await res.json()) as ScanResult;
    } catch (e) {
      console.warn("remote scan failed, falling back to mock", e);
    }
  }
  return mockRecognize(options.mockScene ?? "office", options.mockRider ?? false);
}

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
