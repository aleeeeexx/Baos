/**
 * Phase 6 单元测试：Phase 5 第二次审核记下的存储遗留问题，以及读取失败期间 / 恢复后的次数判断。
 * 用法：node --test minigame/tests/phase6.test.mjs
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const storageMod = require(path.join(MINIGAME, "src/logic/storage.js"));
const dailyMod = require(path.join(MINIGAME, "src/logic/daily.js"));
const servicesMod = require(path.join(MINIGAME, "src/platform/services.js"));

const PRIVACY = "baos_privacy_ok_v1";
const today = () => dailyMod.shanghaiDate(Date.now());

function fakeWx(data = {}, opts = {}) {
  const log = { sets: [] };
  return {
    data,
    opts,
    log,
    getStorageSync(k) {
      if (opts.getThrows || (opts.failKeys && opts.failKeys[k])) throw new Error("getStorageSync:fail");
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : "";
    },
    setStorageSync(k, v) {
      log.sets.push(k);
      if (opts.setThrows) throw new Error("setStorageSync:fail");
      if (opts.silentDrop) return;
      data[k] = String(v);
    },
    removeStorageSync(k) {
      delete data[k];
    },
  };
}

function saved(scansUsed = 3) {
  return {
    baos_daily_v1: JSON.stringify({ date: today(), scansUsed, adGranted: 0, freeRetryUsed: 0, adRetryUsed: 0 }),
    baos_album_v1: JSON.stringify({ "niu-ma": { creatureId: "niu-ma", count: 2, firstCaughtAt: 1, firstCaughtScene: "office" } }),
  };
}

// ---------- 1. 隐私同意在读取恢复后补写 ----------

test("隐私同意：启动读取失败期间同意，读取恢复后补写回 wx，提示条消失；重新进入不再显示隐私说明", () => {
  const data = saved();
  const wx = fakeWx(data, { getThrows: true });
  const st = storageMod.createWxStorage(wx);
  st.registerPlainKey(PRIVACY);
  const svc = servicesMod.createServices(wx, { storage: st });
  svc.daily.loadDaily();
  assert.equal(st.getItem(PRIVACY), null);
  st.setItem(PRIVACY, "1");
  assert.equal(st.getItem(PRIVACY), "1", "失败期间本次运行视为已同意");
  assert.equal(data[PRIVACY], undefined, "失败期间不写 wx");
  assert.match(st.getStatus().message, /读取失败/);

  wx.opts.getThrows = false;
  // 界面每次重绘都会读 getStatus；恢复后应补写隐私同意
  const after = st.getStatus();
  assert.equal(data[PRIVACY], "1", "恢复后隐私同意补写回 wx");
  assert.equal(after.degraded, false, "恢复后提示条状态恢复正常");
  assert.equal(after.message, "");

  const again = storageMod.createWxStorage(fakeWx(data));
  assert.equal(again.getItem(PRIVACY), "1", "重新进入后已同意");
  const svc2 = servicesMod.createServices(fakeWx(data));
  assert.equal(svc2.remainingScans(), 2, "原来的当日次数仍在");
  assert.equal(svc2.album.loadAlbum()["niu-ma"].count, 2);
});

test("隐私同意：只有隐私 key 读取失败、期间同意；恢复后通过 readItem 也能补写", () => {
  const data = { ...saved(), [PRIVACY]: "1" };
  const wx = fakeWx(data, { failKeys: { [PRIVACY]: true } });
  const st = storageMod.createWxStorage(wx);
  st.registerPlainKey(PRIVACY);
  assert.equal(st.readItem(PRIVACY).ok, false);
  st.setItem(PRIVACY, "1");
  wx.opts.failKeys = {};
  assert.equal(st.getItem(PRIVACY), "1");
  assert.equal(st.getStatus().degraded, false);
  assert.deepEqual(st.getStatus().deferredKeys, []);
});

test("隐私同意：恢复后若补写时写入失败，按写入失败处理，内存里仍是已同意", () => {
  const data = saved();
  const wx = fakeWx(data, { getThrows: true });
  const st = storageMod.createWxStorage(wx);
  st.registerPlainKey(PRIVACY);
  st.setItem(PRIVACY, "1");
  wx.opts.getThrows = false;
  wx.opts.setThrows = true;
  const s = st.getStatus();
  assert.equal(st.getItem(PRIVACY), "1");
  assert.equal(s.degraded, true);
  assert.match(s.message, /写入失败/);
  wx.opts.setThrows = false;
  st.setItem("other", "x");
  assert.equal(data[PRIVACY], "1", "写入恢复后补写");
});

// ---------- 2. 已读到过数据后读取再次失败，提示原因 ----------

test("提示原因：已经成功读到过数据后读取再次失败，只读取时提示「读取失败」", () => {
  const wx = fakeWx({ k: "v1" });
  const st = storageMod.createWxStorage(wx);
  assert.equal(st.getItem("k"), "v1");
  wx.opts.getThrows = true;
  assert.equal(st.getItem("k"), "v1");
  assert.match(st.getStatus().message, /读取失败/);
});

test("提示原因：已经成功读到过数据后读取再次失败，随后写入没抛错但回读失败，提示「读取失败」而不是「写入失败」", () => {
  const wx = fakeWx({ k: "v1" });
  const st = storageMod.createWxStorage(wx);
  assert.equal(st.getItem("k"), "v1");
  wx.opts.getThrows = true;
  st.setItem("k", "v2");
  assert.equal(st.getItem("k"), "v2", "本次运行读到刚写入的值");
  const s = st.getStatus();
  assert.equal(s.degraded, true);
  assert.match(s.message, /读取失败/);
  assert.doesNotMatch(s.message, /写入失败/);
  assert.equal(s.writeFailed, false);
  // 读取恢复后，下一次写入把新值写入
  wx.opts.getThrows = false;
  assert.equal(st.getItem("k"), "v2");
  st.setItem("k", "v3");
  assert.equal(wx.data.k, "v3");
});

test("提示原因：写入本身抛错仍提示「写入失败」", () => {
  const wx = fakeWx({ k: "v1" });
  const st = storageMod.createWxStorage(wx);
  st.getItem("k");
  wx.opts.setThrows = true;
  wx.opts.getThrows = true;
  st.setItem("k", "v2");
  assert.match(st.getStatus().message, /写入失败/);
  assert.equal(st.getStatus().writeFailed, true);
});

test("提示原因：回读不一致仍提示「写入失败」", () => {
  const wx = fakeWx({ k: "v1" }, { silentDrop: true });
  const st = storageMod.createWxStorage(wx);
  st.getItem("k");
  st.setItem("k", "v2");
  assert.match(st.getStatus().message, /写入失败/);
});

// ---------- 3. 读取失败期间多用次数，恢复合并后的显示与判断 ----------

test("读取失败期间从 0 开始可用 5 次；恢复合并后已用超过上限时，剩余显示 0，不能再扣次、不能开始识别", () => {
  const data = saved(4);
  const wx = fakeWx(data, { getThrows: true });
  const svc = servicesMod.createServices(wx);
  let used = 0;
  for (let i = 0; i < 8; i++) if (svc.daily.consumeScan()) used++;
  assert.equal(used, 5, "失败期间本次运行最多 5 次");
  wx.opts.getThrows = false;
  assert.equal(svc.daily.loadDaily().scansUsed, 9, "合并后已用 4 + 5");
  assert.equal(svc.remainingScans(), 0);
  assert.equal(svc.daily.consumeScan(), false);
  assert.equal(svc.canStartRecognize().ok, false);
  assert.equal(JSON.parse(data.baos_daily_v1).scansUsed, 9);
  const again = servicesMod.createServices(fakeWx(data));
  assert.equal(again.remainingScans(), 0, "重新进入后剩余仍为 0");
  assert.equal(again.canStartRecognize().ok, false);
});

test("读取失败期间用掉免费再试和广告再试，恢复合并后不超过上限，判断不会出错", () => {
  const data = saved(0);
  const wx = fakeWx(data, { getThrows: true });
  const svc = servicesMod.createServices(wx);
  for (let i = 0; i < 6; i++) {
    const r = svc.daily.canRetry();
    if (r.ok) svc.daily.consumeRetry(r.kind);
  }
  wx.opts.getThrows = false;
  const d = svc.daily.loadDaily();
  assert.ok(d.freeRetryUsed <= 1 && d.adRetryUsed <= 3, JSON.stringify(d));
  assert.equal(svc.daily.canRetry().ok, false);
});

// ---------- 4. 没有存储接口 ----------

test("没有存储接口：退回内存存储，隐私同意本次运行有效，但新的运行里没有（无法持久化）", () => {
  const st = storageMod.createDefaultStorage(null);
  assert.equal(st.kind, "memory");
  st.setItem(PRIVACY, "1");
  assert.equal(st.getItem(PRIVACY), "1");
  assert.equal(st.getStatus().degraded, true);
  const next = storageMod.createDefaultStorage(null);
  assert.equal(next.getItem(PRIVACY), null);
});

// ---------- 5. 回读失败的待确认 key 在读取恢复后重新确认 ----------

test("回读失败：已经读到过数据后读取又失败、写入没抛错但回读失败；读取恢复后只查状态（不写入）就重新确认，提示条消失，存储里是写入的新值", () => {
  const wx = fakeWx({ k: "v1" });
  const st = storageMod.createWxStorage(wx);
  assert.equal(st.getItem("k"), "v1");
  wx.opts.getThrows = true;
  st.setItem("k", "v2");
  assert.equal(wx.data.k, "v2", "写入本身成功");
  assert.match(st.getStatus().message, /读取失败/);
  assert.deepEqual(st.getStatus().pendingKeys, ["k"]);

  wx.opts.getThrows = false;
  const setsBefore = wx.log.sets.length;
  const s = st.getStatus();
  assert.deepEqual(s.pendingKeys, [], "读取恢复后待确认状态被重新确认并清除");
  assert.equal(s.degraded, false);
  assert.equal(s.message, "");
  assert.equal(wx.log.sets.length, setsBefore, "重新确认只读不写");
  assert.equal(wx.data.k, "v2");
  assert.equal(st.getItem("k"), "v2");
});

test("回读失败：读取恢复后存储里的值与内存不一致时，不清除待确认状态，也不覆盖存储里的值", () => {
  const wx = fakeWx({ k: "v1" });
  const st = storageMod.createWxStorage(wx);
  st.getItem("k");
  wx.opts.getThrows = true;
  st.setItem("k", "v2");
  wx.opts.getThrows = false;
  wx.data.k = "other"; // 模拟存储里不是这次写入的值
  const s = st.getStatus();
  assert.deepEqual(s.pendingKeys, ["k"]);
  assert.equal(s.degraded, true);
  assert.equal(st.getItem("k"), "v2", "本次运行仍以内存中的新值为准");
  assert.equal(wx.data.k, "other", "不覆盖存储");
});

test("写入本身失败的 key 不因读取成功而被清除，仍等下一次写入成功时补写", () => {
  const wx = fakeWx({ k: "v1" });
  const st = storageMod.createWxStorage(wx);
  st.getItem("k");
  wx.opts.setThrows = true;
  st.setItem("k", "v2");
  assert.match(st.getStatus().message, /写入失败/);
  st.getStatus();
  assert.deepEqual(st.getStatus().pendingKeys, ["k"]);
  assert.equal(wx.data.k, "v1");
  assert.equal(st.getItem("k"), "v2");
  wx.opts.setThrows = false;
  st.setItem("k", "v3");
  assert.equal(wx.data.k, "v3");
  assert.equal(st.getStatus().degraded, false);
});
