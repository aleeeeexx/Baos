import { test } from "node:test";
import assert from "node:assert/strict";
import { bootGame } from "./mock-game.mjs";

const tick = () => new Promise(resolve => setImmediate(resolve));
const photo = { tempFilePath: "wxfile://private-123.jpg" };
const success = { ok: true, result: { creatureId:"niu-ma", reason:"工位", environment: "办公室", tags: ["工位"] } };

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
      ? { ok: true, result: { creatureId:null, reason:"照片模糊", environment: "无法判断", tags: [] } }
      : { ok: false, reason, message: "重试" };
    g.startRecognize(photo, "album");
    await tick();
    assert.equal(g.screen.id, unknown ? "unknown" : "error");
    assert.equal(g.roundPhoto, null);
    assert.equal(g.services.remainingScans(), unknown ? 4 : 5);
  }
});

test("扫描只携带本次游戏最近五次有效相遇，失败或无匹配不写入", async t => {
  const {g, store} = bootGame(undefined, {}, {
    getAccountInfoSync: () => ({miniProgram:{envVersion:"trial"}})
  });
  t.after(() => g.go({id:"home"}));
  const ids = ["niu-ma","caiwu","plus-1","plus-2","huiyi-ge","zongcai"];
  const history = [];
  for (const id of [...ids, null, "invalid"]) {
    g.go({id:"scan"});
    let sent;
    g.recognizer = (_, source, control) => {
      sent = control.recentIds;
      return {ok:true, result:{environment:"会议室", creatureId:id, reason:"模拟选角"}};
    };
    g.startRecognize(photo,"camera");
    await tick();
    assert.deepEqual([...sent],history.slice(0,5));
    if (ids.includes(id)) {
      assert.equal(g.screen.encounter.creature.id,id);
      history.unshift(id);
    }
    assert.deepEqual([...g.recentIds],history.slice(0,5));
  }
  assert.doesNotMatch(JSON.stringify([...store]), /模拟选角|huiyi-ge/);
});

test("清晰照片未匹配时保留额度和历史，重新拍照选中后才扣一次", async t => {
  const {g} = bootGame();
  t.after(() => g.go({id:"home"}));
  g.recognizer = () => ({ok:true, result:{environment:"海滩", creatureId:null, reason:"只有海浪"}});
  g.startRecognize(photo,"album");
  await tick();
  assert.equal(g.screen.id,"unknown");
  assert.equal(g.screen.clearPhoto,true);
  assert.equal(g.roundPhoto,null);
  assert.equal(g.services.remainingScans(),5);
  assert.equal(g.recentIds.length,0);
  g.onAction("retry");
  g.recognizer = () => success;
  g.startRecognize(photo,"camera");
  await tick();
  assert.equal(g.services.remainingScans(),4);
  assert.deepEqual([...g.recentIds],["niu-ma"]);
});
