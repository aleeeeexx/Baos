import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import game from "../src/data/creatures.js";

const read = name => readFileSync(new URL("../../" + name, import.meta.url), "utf8");
const roster = JSON.parse(read("cloudfunctions/scan/roster.json"));
const book = read("design/characters/角色审稿册.html");

test("AI 候选与游戏普通角色、审稿册逐只对应", () => {
  const ordinary = game.CREATURES.filter(c => !c.isLimited);
  assert.deepEqual(roster.map(c => c.id).sort(), ordinary.map(c => c.id).sort());
  const cards = book.match(/<article .*?<\/article>/gs);
  assert.equal(cards.length, 60);
  const taxi = cards.find(card => card.includes('id="taxi-01"'));
  assert.ok(taxi.includes("<h3>冬日狐</h3>") && taxi.includes("未接入"));
  assert.equal(cards.filter(card => card.includes("<small>普通扫描</small>")).length, ordinary.length);
  for (const card of cards) assert.match(card, /class="habitat".*?<p>[^<]+<\/p>/s);
  for (const c of ordinary) {
    const profile = roster.find(row => row.id === c.id);
    assert.equal(profile.name, c.name);
    assert.equal(profile.series, c.series);
    assert.equal(profile.rarity, c.rarity);
    assert.deepEqual(profile.requires, c.triggerObjects);
    assert.ok(profile.story && profile.scene);
    const card = cards.find(row => row.includes("<h3>" + c.name + "</h3>"));
    assert.ok(card.includes(profile.scene) && card.includes("<small>普通扫描</small>"));
  }
});

test("完全定稿必须有六组确认、有效版本、角色图和明确的获取说明", () => {
  const required = ["profile", "body", "scene", "motion", "assets", "encounter"];
  const cards = book.match(/<article .*?<\/article>/gs);
  for (const card of cards) {
    const name = card.match(/<h3>(.*?)<\/h3>/)[1];
    const approved = card.match(/data-approved="([^"]+)"/)?.[1].split(" ") ?? [];
    const complete = card.includes('data-state="complete"');
    if (complete) {
      for (const key of required) assert.ok(approved.includes(key), name+" 缺少 "+key);
      assert.match(card, /<dt>稿次<\/dt><dd>[^<]+<\/dd>/);
      assert.match(card, /<dt>稀有度<\/dt><dd>(N|R|SR|SSR)<\/dd>/);
      assert.match(card, /class="setting".*?<p>[^<]+<\/p>/s);
      assert.match(card, /class="visual".*?<img src="/s);
      for (const [,file] of card.matchAll(/(?:href|src)="([^"]+\.(?:jpg|png|gif|json|html))"/g)) {
        const data=readFileSync(new URL("../../design/characters/"+file,import.meta.url));
        assert.ok(data.length && !data.toString("ascii",0,5).startsWith("%TSD"), name+" 文件异常 "+file);
        if(file.endsWith(".json")) JSON.parse(data);
      }
    }
    if (approved.includes("encounter")) {
      const habitat = card.match(/<section class="habitat">(.*?)<\/section>/s)?.[1] ?? "";
      assert.match(habitat, /<p>[^<]+<\/p>/);
      assert.doesNotMatch(habitat, /提案|待确认|仅存档/, name);
      if (habitat.includes("<small>普通扫描</small>")) {
        assert.ok(roster.some(c=>c.name===name && habitat.includes(c.scene)), name);
      }
    }
  }
});
