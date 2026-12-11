import {
  CATCH_ZONE_RATIO,
  CREATURES,
  RARITY_SPAWN_WEIGHT,
  type Creature,
  type Rarity,
  type Scene,
} from "../data/creatures";

export interface ScanResult {
  scene: Scene;
  confidence: number;
  objects: string[];
}

export interface Encounter {
  encounterId: string;
  creature: Creature;
  scene: Scene;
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

/** 按场景与关键目标建怪池，再按稀有度权重抽一只 */
export function spawnCreature(
  scan: ScanResult,
  rng: () => number = Math.random,
): Encounter | null {
  if (scan.scene === "unknown") return null;

  const hasRider = scan.objects.includes("delivery_rider");
  const pool = CREATURES.filter((c) => {
    if (c.isLimited) return false;
    if (c.triggerObjects?.includes("delivery_rider")) {
      return hasRider;
    }
    return c.scenes.includes(scan.scene);
  });

  if (pool.length === 0) return null;

  const wanted = weightedPickRarity(rng);
  const byRarity = pool.filter((c) => c.rarity === wanted);
  const chosen = byRarity.length > 0 ? pickFrom(byRarity, rng) : pickFrom(pool, rng);

  return {
    encounterId: "enc_" + Date.now() + "_" + Math.floor(rng() * 1e6),
    creature: chosen,
    scene: scan.scene,
    createdAt: Date.now(),
  };
}

export function catchZoneRatio(rarity: Rarity): number {
  return CATCH_ZONE_RATIO[rarity];
}
