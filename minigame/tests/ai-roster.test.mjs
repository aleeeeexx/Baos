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
  assert.equal(cards.length, 59);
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
