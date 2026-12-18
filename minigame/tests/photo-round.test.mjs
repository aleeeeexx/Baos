import { test } from "node:test";
import assert from "node:assert/strict";
import { bootGame } from "./mock-game.mjs";

const tick = () => new Promise(resolve => setImmediate(resolve));
const photo = { tempFilePath: "wxfile://private-123.jpg" };
const success = { ok: true, result: { environment: "办公室", tags: ["工位"] } };

test("取消、拒权、重入选图和旧选择器回调都不会发出额外请求", async () => {
  const { g } = bootGame();
  const pick = [];
  let calls = 0;
  g.picker = (_, done) => pick.push(done);
  g.recognizer = () => { calls++; return success; };
  g.go({ id: "scan" });
  g.pickPhoto("camera");
  g.pickPhoto("camera");
  assert.equal(pick.length, 1);
  pick[0](null);
  g.pickPhoto("camera");
  g.onAction("back");
  g.go({ id: "scan" });
  g.pickPhoto("album");
  pick[1](photo);
  assert.equal(calls, 0);
  pick[2](photo);
  pick[2](photo);
  await tick();
  assert.equal(calls, 1);
  assert.equal(g.screen.id, "encounter");
  assert.equal(g.services.remainingScans(), 4);
});

test("两轮结果交错时只接收当前请求，退回选图、回首页和进入百宝册均清理照片", async () => {
  const { g, store } = bootGame();
  const pending = [];
  g.recognizer = () => new Promise(resolve => pending.push(resolve));
  g.go({ id: "scan" });
  g.startRecognize(photo, "camera");
  const old = g.roundPhoto;
  g.onAction("back");
  assert.equal(g.roundPhoto, null);
  assert.equal(old.onload, null);
  g.startRecognize(photo, "album");
  const current = g.roundPhoto;
  assert.notEqual(old, current);
  g.render();
  g.render();
  assert.equal(pending.length, 2);
  pending[0](success);
  await tick();
  assert.equal(g.screen.id, "recognizing");
  assert.equal(g.services.remainingScans(), 5);
  pending[1](success);
  await tick();
  assert.equal(g.screen.id, "encounter");
  assert.equal(g.roundPhoto, current);
  assert.equal(g.services.remainingScans(), 4);
  assert.doesNotMatch(JSON.stringify([g.screen, ...store]), /private-123/);
  g.onAction("album");
  assert.equal(g.roundPhoto, null);
  g.go({ id: "scan" });
  g.startRecognize(photo, "album");
  g.go({ id: "home" });
  assert.equal(g.roundPhoto, null);
  pending[2](success);
  await tick();
  assert.equal(g.services.remainingScans(), 4);
});

test("识别失败不扣次，无法判断扣一次，均清理本轮照片", async () => {
  const { g } = bootGame();
  for (const reason of ["bad_image", "timeout", "network", "server", "unknown"]) {
    g.go({ id: "scan" });
    const unknown = reason === "unknown";
    g.recognizer = () => unknown
      ? { ok: true, result: { environment: "无法判断", tags: [] } }
      : { ok: false, reason, message: "重试" };
    g.startRecognize(photo, "album");
    await tick();
    assert.equal(g.screen.id, unknown ? "unknown" : "error");
    assert.equal(g.roundPhoto, null);
    assert.equal(g.services.remainingScans(), unknown ? 4 : 5);
  }
});
