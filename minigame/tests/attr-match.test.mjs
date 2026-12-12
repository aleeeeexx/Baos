#!/usr/bin/env node
/**
 * Phase 1：环境属性归一与匹配分。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { test, before } from "node:test";
import assert from "node:assert/strict";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
const REPO = path.resolve(MINIGAME, "..");
const GAME = path.join(REPO, "game");
const require = createRequire(path.join(GAME, "package.json"));
const esbuild = require("esbuild");
const requireMg = createRequire(import.meta.url);

const Mattr = requireMg(path.join(MINIGAME, "src/data/attributes.js"));
const Mdata = requireMg(path.join(MINIGAME, "src/data/creatures.js"));

let B = {};
before(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "baos-attr-"));
  const entry = path.join(tmpDir, "entry.ts");
  fs.writeFileSync(
    entry,
    [
      "export * as data from " + JSON.stringify(path.join(GAME, "src/data/creatures.ts")) + ";",
      "export * as attr from " + JSON.stringify(path.join(GAME, "src/data/attributes.ts")) + ";",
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

function plain(o) {
  return JSON.parse(JSON.stringify(o));
}

test("同义词归一：工位说法与 environment 合并去重", () => {
  const tags = Mattr.normalizeTags(["办公桌", "desk", "电脑", "文件", "工牌"], "办公室工位");
  assert.deepEqual(tags.slice().sort(), ["工位", "工牌", "文件"].sort());
  assert.ok(!tags.includes("电脑"), "未配置的标签丢掉");
  const b = B.attr.normalizeTags(["办公桌", "desk", "电脑", "文件", "工牌"], "办公室工位");
  assert.deepEqual(tags.slice().sort(), [...b].sort());
});

test("匹配分：工位上牛马/+1/+2 高于会议鸽/总裁/财务", () => {
  const tags = Mattr.normalizeTags(["办公室", "工位", "电脑", "文件", "工牌"], "办公室工位");
  const score = (id) => Mattr.matchScore(Mdata.getCreature(id), tags);
  assert.equal(score("niu-ma"), 9);
  assert.equal(score("plus-1"), 7);
  assert.equal(score("shangsi-gou"), 6);
  assert.equal(score("plus-2"), 5);
  assert.equal(score("caiwu"), 2);
  assert.equal(score("zongcai"), 1);
  assert.equal(score("huiyi-ge"), 1);
  assert.ok(score("niu-ma") > score("huiyi-ge"));
  assert.ok(score("plus-1") > score("zongcai"));
  assert.ok(score("plus-2") > score("caiwu"));
});

test("匹配分：会议室上会议鸽高于牛马", () => {
  const tags = Mattr.normalizeTags(["会议室", "投影幕布", "办公室"], "会议室");
  const ge = Mattr.matchScore(Mdata.getCreature("huiyi-ge"), tags);
  const niu = Mattr.matchScore(Mdata.getCreature("niu-ma"), tags);
  assert.ok(ge > niu, "会议鸽=" + ge + " 牛马=" + niu);
  assert.equal(ge, 4);
});

test("sceneDisplayLabel：旧键中文，新环境原样", () => {
  assert.equal(Mattr.sceneDisplayLabel("subway"), "地铁");
  assert.equal(Mattr.sceneDisplayLabel("office"), "办公室");
  assert.equal(Mattr.sceneDisplayLabel("home"), "家");
  assert.equal(Mattr.sceneDisplayLabel("street"), "马路");
  assert.equal(Mattr.sceneDisplayLabel("unknown"), "无法判断");
  assert.equal(Mattr.sceneDisplayLabel("办公室工位"), "办公室工位");
  assert.equal(Mattr.sceneDisplayLabel("咖啡馆"), "咖啡馆");
  assert.equal(B.attr.sceneDisplayLabel("subway"), "地铁");
});

test("isUnknownEnvironment", () => {
  assert.equal(Mattr.isUnknownEnvironment("无法判断", []), true);
  assert.equal(Mattr.isUnknownEnvironment("unknown", []), true);
  assert.equal(Mattr.isUnknownEnvironment("", []), true);
  assert.equal(Mattr.isUnknownEnvironment("咖啡馆", ["咖啡馆"]), false);
  assert.equal(Mattr.isUnknownEnvironment("咖啡馆", []), false);
  assert.equal(Mattr.isUnknownEnvironment("无法判断", ["地铁"]), false);
});

test("小游戏与浏览器版 CREATURES attributes 一致", () => {
  assert.equal(Mdata.CREATURES.length, B.data.CREATURES.length);
  for (const c of B.data.CREATURES) {
    const m = Mdata.getCreature(c.id);
    assert.ok(m, c.id);
    assert.equal(m.rarity, c.rarity);
    assert.deepEqual(plain(m.attributes || {}), plain(c.attributes || {}));
  }
});
