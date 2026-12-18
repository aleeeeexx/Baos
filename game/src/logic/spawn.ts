import {
  CATCH_ZONE_RATIO,
  CREATURES,
  RARITY_SPAWN_WEIGHT,
  type Creature,
  type Rarity,
} from "../data/creatures";
import {
  isUnknownEnvironment,
  matchScore,
  normalizeTags,
  sceneDisplayLabel,
} from "../data/attributes";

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
  createdAt: number;
}

function weightedPickRarity(rng: () => number): Rarity {
  const entries = Object.entries(RARITY_SPAWN_WEIGHT) as [Rarity, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [rarity, w] of entries) {
    r -= w;
    if (r <= 0) return rarity;
  }
  return "N";
}

function pickFrom<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

function weightedPickByScore(items: { creature: Creature; score: number }[], rng: () => number): Creature {
  const total = items.reduce((s, i) => s + i.score, 0);
  if (total <= 0) return pickFrom(items, rng).creature;
  let r = rng() * total;
  for (const item of items) {
    r -= item.score;
    if (r <= 0) return item.creature;
  }
  return items[items.length - 1]!.creature;
}

function scanEnvironment(scan: ScanResult): string {
  if (typeof scan.environment === "string" && scan.environment.trim()) return scan.environment.trim();
  if (typeof scan.scene === "string" && scan.scene) {
    if (scan.scene === "unknown") return "无法判断";
    return sceneDisplayLabel(scan.scene) || scan.scene;
  }
  return "";
}

function scanTags(scan: ScanResult): string[] {
  if (Array.isArray(scan.tags)) return scan.tags;
  if (typeof scan.scene === "string" && scan.scene && scan.scene !== "unknown") {
    return [sceneDisplayLabel(scan.scene) || scan.scene];
  }
  return [];
}

export function isUnknownScan(scan: ScanResult | null | undefined): boolean {
  if (!scan) return true;
  if (scan.scene === "unknown") return true;
  return isUnknownEnvironment(scanEnvironment(scan), scanTags(scan));
}

export function buildScoredPool(scan: ScanResult): {
  items: { creature: Creature; score: number }[];
  fallback: boolean;
  tags: string[];
} {
  if (isUnknownScan(scan)) return { items: [], fallback: false, tags: [] };
  const env = scanEnvironment(scan);
  const tags = normalizeTags(scanTags(scan), env);
  const hasRider = Array.isArray(scan.objects) && scan.objects.includes("delivery_rider");
  const items: { creature: Creature; score: number }[] = [];
  for (const c of CREATURES) {
    if (c.isLimited) continue;
    if (c.triggerObjects?.includes("delivery_rider")) {
      if (!hasRider) continue;
      const riderScore = matchScore(c, tags);
      items.push({ creature: c, score: riderScore > 0 ? riderScore : 1 });
      continue;
    }
    const score = matchScore(c, tags);
    if (score > 0) items.push({ creature: c, score });
  }
  if (items.length > 0) return { items, fallback: false, tags };
  for (const d of CREATURES) {
    if (d.isLimited) continue;
    if (d.triggerObjects?.includes("delivery_rider") && !hasRider) continue;
    items.push({ creature: d, score: 1 });
  }
  return { items, fallback: true, tags };
}

export function buildPool(scan: ScanResult): Creature[] {
  return buildScoredPool(scan).items.map((x) => x.creature);
}

export function spawnCreature(scan: ScanResult, rng: () => number = Math.random): Encounter | null {
  if (isUnknownScan(scan)) return null;
  const built = buildScoredPool(scan);
  if (built.items.length === 0) return null;

  const wanted = weightedPickRarity(rng);
  const byRarity = built.items.filter((x) => x.creature.rarity === wanted);
  const pool = byRarity.length > 0 ? byRarity : built.items;
  const chosen = built.fallback ? pickFrom(pool, rng).creature : weightedPickByScore(pool, rng);
  const env = scanEnvironment(scan);

  return {
    encounterId: "enc_" + Date.now() + "_" + Math.floor(rng() * 1e6),
    creature: chosen,
    scene: env || sceneDisplayLabel(scan.scene) || "",
    environment: env,
    tags: built.tags,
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
