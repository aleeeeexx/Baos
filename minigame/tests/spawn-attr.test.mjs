#!/usr/bin/env node
/**
 * Phase 2：按环境属性抽怪。
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import { test, before } from "node:test";
import assert from "node:assert/strict";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
const REPO = path.resolve(MINIGAME, "..");
const GAME = path.join(REPO, "game");
const require = createRequire(path.join(GAME, "package.json"));
const esbuild = require("esbuild");
const requireMg = createRequire(import.meta.url);

const M = {
  spawn: requireMg(path.join(MINIGAME, "src/logic/spawn.js")),
  data: requireMg(path.join(MINIGAME, "src/data/creatures.js")),
  flow: requireMg(path.join(MINIGAME, "src/logic/recognizeFlow.js")),
  daily: requireMg(path.join(MINIGAME, "src/logic/daily.js")),
  storage: requireMg(path.join(MINIGAME, "src/logic/storage.js")),
};

let B = {};
before(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "baos-spawn-attr-"));
  const entry = path.join(tmpDir, "entry.ts");
  fs.writeFileSync(
    entry,
    [
      "export * as data from " + JSON.stringify(path.join(GAME, "src/data/creatures.ts")) + ";",
      "export * as spawn from " + JSON.stringify(path.join(GAME, "src/logic/spawn.ts")) + ";",
    ].join("\n"),
  );
  const out = path.join(tmpDir, "browser.mjs");
  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    outfile: out,
    format: "esm",
    platform: "neutral",
    logLevel: "silent",
  });
  B = await import(pathToFileURL(out).href);
});

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function memDaily() {
  const store = M.storage.createMemoryStorage();
  return M.daily.createDaily({ storage: store });
}

test("工位标签：牛马匹配进入候选且权重大于会议鸽", () => {
  const scan = {
    environment: "办公室工位",
    tags: ["办公室", "工位", "文件", "工牌"],
    confidence: 0.9,
    objects: [],
  };
  const scored = M.spawn.buildScoredPool(scan);
  assert.equal(scored.fallback, false);
  const byId = Object.fromEntries(scored.items.map((x) => [x.creature.id, x.score]));
  assert.ok(byId["niu-ma"] > byId["huiyi-ge"]);
  assert.ok(byId["plus-1"] > byId["zongcai"]);
  assert.ok(!scored.items.some((x) => x.creature.isLimited));
});

test("同稀有度内匹配高者更常出现，但不是每次同一只", () => {
  const scan = {
    environment: "办公室工位",
    tags: ["办公室", "工位", "文件", "工牌"],
    confidence: 0.9,
    objects: [],
  };
  const counts = {};
  for (let seed = 1; seed <= 2000; seed++) {
    const e = M.spawn.spawnCreature(scan, mulberry32(seed));
    assert.ok(e);
    counts[e.creature.id] = (counts[e.creature.id] || 0) + 1;
  }
  // N 档牛马应明显多于会议鸽
  assert.ok(counts["niu-ma"] > counts["huiyi-ge"], JSON.stringify(counts));
  // 会议鸽仍应出现
  assert.ok((counts["huiyi-ge"] || 0) > 0, "会议鸽应有小概率");
  assert.ok(Object.keys(counts).length > 1, "不应每次同一只");
});

test("咖啡馆无属性命中：兜底抽取，不含限定", () => {
  const scan = {
    environment: "咖啡馆",
    tags: ["咖啡馆", "咖啡机"],
    confidence: 0.8,
    objects: [],
  };
  const scored = M.spawn.buildScoredPool(scan);
  assert.equal(scored.fallback, true);
  assert.ok(scored.items.length > 10);
  assert.ok(!scored.items.some((x) => x.creature.isLimited));
  assert.ok(!scored.items.some((x) => x.creature.id === "tiedan-jiche-xia"));
  const e = M.spawn.spawnCreature(scan, mulberry32(42));
  assert.ok(e);
  assert.equal(e.scene, "咖啡馆");
});

test("无法判断：不刷怪；flow 扣次数并 unknown", () => {
  assert.equal(M.spawn.spawnCreature({ environment: "无法判断", tags: [], confidence: 0.1, objects: [] }), null);
  assert.equal(M.spawn.spawnCreature({ scene: "unknown", confidence: 0, objects: [] }), null);
  const daily = memDaily();
  const before = daily.remainingScans();
  const out = M.flow.handleRecognizeOutcome(daily, {
    ok: true,
    result: { environment: "无法判断", tags: [], confidence: 0.2, objects: [] },
  });
  assert.equal(out.next, "unknown");
  assert.equal(out.consumed, true);
  assert.equal(daily.remainingScans(), before - 1);
});

test("铁胆机车虾：仅 delivery_rider 进入候选", () => {
  const baseScan = {
    environment: "马路",
    tags: ["马路"],
    confidence: 0.9,
    objects: [],
  };
  const withRider = { ...baseScan, objects: ["delivery_rider"] };
  const idsN = M.spawn.buildPool(baseScan).map((c) => c.id);
  const idsR = M.spawn.buildPool(withRider).map((c) => c.id);
  assert.ok(!idsN.includes("tiedan-jiche-xia"));
  assert.ok(idsR.includes("tiedan-jiche-xia"));
  let hit = 0;
  let other = 0;
  for (let seed = 1; seed <= 3000; seed++) {
    const e = M.spawn.spawnCreature(withRider, mulberry32(seed));
    if (e.creature.id === "tiedan-jiche-xia") hit++;
    else other++;
  }
  assert.ok(hit > 0 && other > 0);
});

test("小游戏与浏览器版相同序列一致", () => {
  const scans = [
    { environment: "办公室工位", tags: ["工位", "文件", "工牌", "办公室"], confidence: 0.9, objects: [] },
    { environment: "会议室", tags: ["会议室"], confidence: 0.9, objects: [] },
    { environment: "咖啡馆", tags: ["咖啡馆"], confidence: 0.7, objects: [] },
    { environment: "马路", tags: ["马路"], confidence: 0.8, objects: ["delivery_rider"] },
    { environment: "无法判断", tags: [], confidence: 0.1, objects: [] },
  ];
  for (const scan of scans) {
    for (let seed = 1; seed <= 50; seed++) {
      const em = M.spawn.spawnCreature(scan, mulberry32(seed));
      const eb = B.spawn.spawnCreature(scan, mulberry32(seed));
      assert.equal(em && em.creature.id, eb && eb.creature.id, JSON.stringify(scan) + " seed=" + seed);
      assert.equal(em && em.scene, eb && eb.scene);
    }
  }
});
