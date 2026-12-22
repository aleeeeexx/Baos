#!/usr/bin/env node
/**
 * AI 选角的边界条件。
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

function memDaily() {
  const store = M.storage.createMemoryStorage();
  return M.daily.createDaily({ storage: store });
}

const base = {environment: "咖啡馆", tags: ["桌面"], reason: "看到成摞文件", objects: []};

test("无效响应没有兜底角色，小游戏不扣次", () => {
  const daily = memDaily();
  const before = daily.remainingScans();
  for (const fields of [{}, {creatureId:"invalid"}, {creatureId:"shengdan-niuma"},
    {creatureId:"tiedan-jiche-xia", objects:["delivery_box"]}, {creatureId:"niu-ma", reason:""},
    {creatureId:"niu-ma", environment:"无法判断"}, {creatureId:"niu-ma", environment:"未知"}, {creatureId:null, reason:undefined}]) {
    const scan = {...base, ...fields};
    for (const {spawn} of [M,B]) assert.equal(spawn.spawnCreature(scan), null);
    const out = M.flow.handleRecognizeOutcome(daily, {ok:true, result:scan});
    assert.equal(out.next,"error");
    assert.equal(daily.remainingScans(),before);
  }
});

test("有配送标记可接受机车虾，也可接受其他角色，均采用 AI 的选择", () => {
  for (const creatureId of ["tiedan-jiche-xia", "niu-ma"]) {
    for (const {spawn} of [M,B]) {
      const enc = spawn.spawnCreature({...base, creatureId, objects:["delivery_rider"]});
      assert.equal(enc.creature.id,creatureId);
      assert.equal(enc.reason,base.reason);
    }
  }
});

test("清晰无匹配保留次数，无法判断扣一次，标签不改变结论", () => {
  for (const environment of ["咖啡馆","无法判断","未知"]) {
    const daily = memDaily();
    const before = daily.remainingScans();
    const result = {...base, environment, creatureId:null, reason:"线索不足"};
    for (const {spawn} of [M,B]) assert.equal(spawn.spawnCreature(result),null);
    const out = M.flow.handleRecognizeOutcome(daily,{ok:true,result});
    assert.equal(out.next,"unknown");
    const unclear = environment !== "咖啡馆";
    assert.equal(out.consumed,unclear);
    assert.equal(Boolean(out.clearPhoto),!unclear);
    assert.equal(daily.remainingScans(),before-Number(unclear));
  }
});
