import { CATCH_ZONE_RATIO, getCreature, type Creature, type Rarity } from "../data/creatures";
import { sceneDisplayLabel } from "../data/attributes";

export interface PhotoAnchor {
  kind: "keyboard" | "strap" | "sofa";
  /** 方向校正后上传图的归一化左、上、右、下边界。 */
  box: [number, number, number, number];
  confidence: number;
}

/** 新识别结果；保留 scene 以兼容旧 mock / 存档过渡 */
export interface ScanResult {
  environment?: string;
  tags?: string[];
  creatureId?: string | null;
  reason?: string;
  anchors?: PhotoAnchor[];
  scene?: string;
  confidence: number;
  objects: string[];
}

export interface Encounter {
  encounterId: string;
  creature: Creature;
  /** 展示用环境（可为 AI environment，或旧 scene 中文） */
  scene: string;
  environment?: string;
  tags?: string[];
  anchors?: PhotoAnchor[];
  reason: string;
  createdAt: number;
}

function scanEnvironment(scan: ScanResult): string {
  if (typeof scan.environment === "string" && scan.environment.trim()) return scan.environment.trim();
  if (typeof scan.scene === "string" && scan.scene) {
    if (scan.scene === "unknown") return "无法判断";
    return sceneDisplayLabel(scan.scene) || scan.scene;
  }
  return "";
}

export function isNoMatch(scan: ScanResult): boolean {
  return scan.creatureId === null && !!scanEnvironment(scan) &&
    typeof scan.reason === "string" && !!scan.reason.trim() && scan.reason.length <= 160;
}

export function spawnCreature(scan: ScanResult, rng: () => number = Math.random): Encounter | null {
  if (typeof scan.creatureId !== "string" || typeof scan.reason !== "string" ||
      !scan.reason.trim() || scan.reason.length > 160) return null;
  const chosen = getCreature(scan.creatureId);
  const env = scanEnvironment(scan);
  if (!chosen || chosen.isLimited || !env || env === "无法判断" || env === "未知" || env.toLowerCase() === "unknown") return null;
  if (chosen.triggerObjects?.some(flag => !Array.isArray(scan.objects) || !scan.objects.includes(flag))) return null;

  // 随机数只用于区分相遇记录。照片落点和捕捉结果均沿用 AI 返回的角色。
  return {
    encounterId: "enc_" + Date.now() + "_" + Math.floor(rng() * 1e6),
    creature: chosen,
    scene: env,
    environment: env,
    tags: scan.tags ?? [],
    reason: scan.reason.trim(),
    ...(scan.anchors?.length ? { anchors: scan.anchors } : {}),
    createdAt: Date.now(),
  };
}

export function catchZoneRatio(rarity: Rarity): number {
  return CATCH_ZONE_RATIO[rarity];
}

export function isCatchHit(pos: number, rarity: Rarity): boolean {
  const ratio = catchZoneRatio(rarity);
  const zoneStart = (1 - ratio) / 2;
  return pos >= zoneStart && pos <= zoneStart + ratio;
}
