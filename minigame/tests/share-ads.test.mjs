import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const share = require(path.join(__dirname, "../src/platform/share.js"));
const ads = require(path.join(__dirname, "../src/platform/ads.js"));
const dailyMod = require(path.join(__dirname, "../src/logic/daily.js"));

function memoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

function mockRewardedAd(behavior) {
  const closeHandlers = [];
  const errorHandlers = [];
  return {
    onClose(cb) {
      closeHandlers.push(cb);
    },
    offClose(cb) {
      const i = closeHandlers.indexOf(cb);
      if (i >= 0) closeHandlers.splice(i, 1);
    },
    onError(cb) {
      errorHandlers.push(cb);
    },
    offError(cb) {
      const i = errorHandlers.indexOf(cb);
      if (i >= 0) errorHandlers.splice(i, 1);
    },
    onLoad() {},
    load() {
      return Promise.resolve();
    },
    show() {
      if (behavior.kind === "failShow") return Promise.reject({ errMsg: "show:fail" });
      if (behavior.kind === "failLoad") {
        queueMicrotask(() => errorHandlers.slice().forEach((cb) => cb({ errMsg: "load:fail" })));
        return Promise.reject({ errMsg: "load:fail" });
      }
      return Promise.resolve().then(() => {
        queueMicrotask(() => {
          let res;
          if (behavior.kind === "old") res = undefined;
          else if (behavior.kind === "close") res = { isEnded: false };
          else res = { isEnded: true };
          closeHandlers.slice().forEach((cb) => cb(res));
        });
      });
    },
  };
}

function watch(wx, options) {
  return new Promise((resolve) => {
    ads.watchRewardedVideo(wx, options, resolve);
  });
}

test("分享文案含场景、稀有度和角色名", () => {
  assert.equal(
    share.buildShareTitle({ sceneLabel: "地铁", rarity: "SSR", name: "颠车之狼" }),
    "我在地铁抓到了 SSR 颠车之狼！"
  );
});

test("分享：调用 wx.shareAppMessage", () => {
  const calls = [];
  const wx = {
    shareAppMessage(opts) {
      calls.push(opts);
    },
  };
  const r = share.shareAppMessage(wx, { title: "我在地铁抓到了 SSR 颠车之狼！" });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].title, "我在地铁抓到了 SSR 颠车之狼！");
});

test("分享：接口不存在时明确失败，不假装成功", () => {
  const r = share.shareAppMessage(null, { title: "x" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /不支持分享/);
});

test("分享菜单：启用转发与朋友圈入口", () => {
  const menus = [];
  const wx = {
    showShareMenu(opts) {
      menus.push(opts);
    },
    onShareAppMessage() {},
    onShareTimeline() {},
  };
  const r = share.enableShareMenu(wx, {
    getShareInfo: () => ({ title: "t" }),
  });
  assert.equal(r.ok, true);
  assert.equal(menus.length, 1);
  assert.deepEqual(menus[0].menus, ["shareAppMessage", "shareTimeline"]);
});

test("激励视频：完整看完（isEnded true）才成功", async () => {
  const wx = {
    createRewardedVideoAd() {
      return mockRewardedAd({ kind: "ended" });
    },
  };
  const r = await watch(wx, { adUnitId: "test-unit" });
  assert.equal(r.ok, true);
});

test("激励视频：旧基础库 onClose(undefined) 视为看完", async () => {
  const wx = {
    createRewardedVideoAd() {
      return mockRewardedAd({ kind: "old" });
    },
  };
  const r = await watch(wx, { adUnitId: "test-unit" });
  assert.equal(r.ok, true);
});

test("激励视频：中途关闭不发放", async () => {
  const wx = {
    createRewardedVideoAd() {
      return mockRewardedAd({ kind: "close" });
    },
  };
  const r = await watch(wx, { adUnitId: "test-unit" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /完整观看/);
});

test("激励视频：加载/展示失败不发放", async () => {
  const wx = {
    createRewardedVideoAd() {
      return mockRewardedAd({ kind: "failShow" });
    },
  };
  const r = await watch(wx, { adUnitId: "test-unit" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /不可用|失败/);
});

test("激励视频：未配置广告位时不可用", async () => {
  const wx = {
    createRewardedVideoAd() {
      throw new Error("should not create");
    },
  };
  const r = await watch(wx, { adUnitId: "" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /广告位/);
});

test("激励视频：接口不存在时不可用", async () => {
  const r = await watch({}, { adUnitId: "test-unit" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /不支持激励视频/);
});

test("次数上限：广告加次每天最多 5，看完才 grantAdScan，中途关闭不突破", async () => {
  const storage = memoryStorage();
  const daily = dailyMod.createDaily({ storage, now: () => Date.UTC(2026, 11, 12, 4, 0, 0) });
  // 用完免费 5 次
  for (let i = 0; i < 5; i++) assert.equal(daily.consumeScan(), true);
  assert.equal(daily.remainingScans(), 0);

  const wxOk = {
    createRewardedVideoAd() {
      return mockRewardedAd({ kind: "ended" });
    },
  };
  for (let i = 0; i < 5; i++) {
    const ar = await watch(wxOk, { adUnitId: "test-unit" });
    assert.equal(ar.ok, true);
    const g = daily.grantAdScan();
    assert.equal(g.ok, true);
    assert.equal(daily.consumeScan(), true);
  }
  assert.equal(daily.remainingScans(), 0);
  assert.equal(daily.grantAdScan().ok, false);

  // 中途关闭：不调用 grantAdScan
  const before = daily.loadDaily().adGranted;
  const wxClose = {
    createRewardedVideoAd() {
      return mockRewardedAd({ kind: "close" });
    },
  };
  const closed = await watch(wxClose, { adUnitId: "test-unit" });
  assert.equal(closed.ok, false);
  assert.equal(daily.loadDaily().adGranted, before);
});

test("次数上限：广告再试每天最多 3，失败不消耗", async () => {
  const storage = memoryStorage();
  const daily = dailyMod.createDaily({ storage, now: () => Date.UTC(2026, 11, 12, 4, 0, 0) });
  assert.equal(daily.canRetry().kind, "free");
  daily.consumeRetry("free");
  assert.equal(daily.canRetry().kind, "ad");

  const wxFail = {
    createRewardedVideoAd() {
      return mockRewardedAd({ kind: "failShow" });
    },
  };
  const fail = await watch(wxFail, { adUnitId: "test-unit" });
  assert.equal(fail.ok, false);
  assert.equal(daily.loadDaily().adRetryUsed, 0);

  const wxOk = {
    createRewardedVideoAd() {
      return mockRewardedAd({ kind: "ended" });
    },
  };
  for (let i = 0; i < 3; i++) {
    const ar = await watch(wxOk, { adUnitId: "test-unit" });
    assert.equal(ar.ok, true);
    daily.consumeRetry("ad");
  }
  assert.equal(daily.canRetry().ok, false);
  assert.equal(daily.loadDaily().adRetryUsed, 3);
});

test("isEndedClose 兼容规则", () => {
  assert.equal(ads.isEndedClose(undefined), true);
  assert.equal(ads.isEndedClose({ isEnded: true }), true);
  assert.equal(ads.isEndedClose({ isEnded: false }), false);
  assert.equal(ads.isEndedClose({}), false);
});
