import test from "node:test";
import assert from "node:assert/strict";
import cloud from "../../cloudfunctions/scan/index.js";
import { bootGame } from "./mock-game.mjs";

const scan = { backend: "cloud", cloudEnv: "test-env", directPhoto: true };
const photo = Buffer.from([255, 216, 255, 224, 1]).toString("base64");
const decision = { environment: "办公室", tags: [], objects: [], confidence: 0.9,
  creatureId: "niu-ma", reason: "工位上有一摞文件。" };
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup(beforeModel) {
  const records = new Map();
  const cards = {
    from(table) {
      assert.equal(table, "friend_hunts");
      let filter = {}, patch, options, limit;
      return {
        async insert(data) {
          if (records.has(data.id)) return { error: { code: "23505" } };
          records.set(data.id, { ...data });
          return { error: null };
        },
        select(fields, opts) { options = opts; return this; },
        match(values) { filter = values; return this; },
        limit(size) { limit = size; return this; },
        update(values) { patch = values; return this; },
        then(resolve) {
          const rows = [...records.values()].filter(row =>
            Object.entries(filter).every(([key, value]) => row[key] === value));
          if (patch) rows.forEach(row => Object.assign(row, patch));
          resolve({ error: null, data: rows.slice(0, limit).map(row => ({ ...row })),
            count: options?.count === "exact" ? rows.length : null });
        }
      };
    }
  };
  const requests = [];
  function call(id, event, model = decision, app = "app") {
    requests.push({ id, event });
    return cloud.main(event, {}, {
      env: { SCAN_DIRECT_APPID: "app", VL_API_KEY: "fake" },
      cloud: { getWXContext: () => ({ OPENID: id, APPID: app }) },
      huntDb: cards,
      fetch: async () => {
        if (beforeModel) await beforeModel(id);
        return Response.json({ choices: [{ message: { content: JSON.stringify(model) } }] });
      }
    });
  }
  function player(id, opts = {}, wx = {}) {
    return bootGame({ t: Date.now() }, { scan, ...opts }, {
      cloud: { callFunction: async o => {
        assert.equal(o.name, "scan");
        assert.equal(o.config.env, "test-env");
        return { result: await call(id, o.data) };
      } },
      ...wx
    });
  }
  return { call, player, cards, records, requests };
}

const host = () => ({ friendAction: "host" });
const balance = { friendAction: "balance" };
const input = { photo, recentIds: [] };

// Drive both phases explicitly in tests that simulate a delivered scan without a game.
async function deliver(call, id, event) {
  const result = await call(id, event);
  if (!result.spendId) return result;
  const receipt = await call(id, result.friendCredit
    ? { friendAction: "spend", credit: result.friendCredit, spendId: result.spendId }
    : { friendAction: "confirm", spendId: result.spendId });
  return { ...result, huntResult: receipt.huntResult };
}

function scanPicture(p) {
  const jpg = Uint8Array.from(Buffer.from(photo, "base64")).buffer;
  p.wx.createImage = () => ({ width: 640, height: 480, set src(path) {
    if (path) queueMicrotask(() => this.onload?.());
  } });
  p.wx.createCanvas = () => ({
    getContext: () => ({ drawImage() {} }),
    toTempFilePath: o => o.success({ tempFilePath: "wxfile://converted.jpg" })
  });
  p.wx.getFileSystemManager = () => ({ readFile: o => o.success({ data: jpg }) });
  p.g.startRecognize({ tempFilePath: "wxfile://scene.jpg" }, "album");
  return tick();
}

test("仅微信本人可创建和领取，自己点开、伪造、未匹配、错误均不发奖", async () => {
  const { call, records } = setup();
  assert.equal((await call("a", host(), decision, "other")).statusCode, 403);
  assert.equal((await call("", host())).statusCode, 403);
  assert.equal((await call("a", { friendAction: "grant", amount: 100 })).statusCode, 400);
  const [card, same] = await Promise.all([call("a", host()), call("a", host())]);
  assert.equal(card.code, same.code);
  assert.equal(records.size, 1);
  const friendCode = card.code;
  const check = { friendAction: "check", friendCode };
  assert.equal((await call("a", check)).state, "self");
  assert.equal(records.size, 1);
  assert.equal((await call("b", { ...check, friendCode: "0".repeat(32) })).state, "expired");
  assert.equal((await call("b", { ...check, friendCode: {} })).statusCode, 400);
  assert.equal((await call("b", check)).state, "join");
  assert.equal(records.size, 2);
  assert.equal([...records.values()].find(r => r.owner === friendCode).state, "opened");
  assert.equal((await call("b", { friendCode, ...decision, OPENID: "a" })).statusCode, 400);
  const input = { friendCode, photo, recentIds: [], OPENID: "someoneElse" };
  assert.equal((await call("a", input)).huntResult, "closed");
  assert.equal((await call("bad", input, {})).statusCode, 502);
  assert.equal((await call("noMatch", input, { ...decision, creatureId: null })).creatureId, null);
  assert.equal((await call("a", balance)).balance, 0);
});

test("多人从同一张邀请同时扫出宝贝，每位贡献一次，发起人可以继续邀请", async () => {
  const { call } = setup();
  const { code } = await call("host", host());
  const guests = Array.from({ length: 35 }, (_, i) => "group-" + i);
  const results = await Promise.all(guests.map(id => deliver(call, id, { ...input, friendCode: code })));
  assert.ok(results.every(r => r.huntResult === "completed"));
  assert.equal((await call("host", host())).state, "open");
  assert.equal((await call("host", balance)).balance, 35);
  const check = { friendAction: "check", friendCode: code };
  assert.equal((await call(guests[0], check)).state, "done");
  assert.equal((await call("another", check)).state, "join");
  const pending = await call("another", { ...input, friendCode: code });
  assert.equal((await call("host", balance)).balance, 35);
  const confirm = { friendAction: "confirm", spendId: pending.spendId };
  assert.equal((await call("someone-else", confirm)).state, "changed");
  const concurrent = await Promise.all([1, 2, 3].map(() => call("another", confirm)));
  assert.ok(concurrent.every(r => r.huntResult === "completed"));
  assert.equal((await call("host", balance)).balance, 36);
  assert.equal((await call(guests[1], balance)).balance, 0);
});

test("同一奖励仅本人能用，并发消费和重复提交不会扣掉下一次", async () => {
  const { call } = setup();
  const { code } = await call("debit", host());
  await deliver(call, "g1", { ...input, friendCode: code });
  await deliver(call, "g2", { ...input, friendCode: code });
  const result = await call("debit", { ...input, useFriendScan: true });
  const spend = { friendAction: "spend", credit: result.friendCredit, spendId: result.spendId };
  assert.equal((await call("g1", spend)).state, "changed");
  assert.equal((await call("debit", balance)).balance, 2);
  const other = { ...spend, spendId: "a".repeat(32) };
  const spent = await Promise.all([call("debit", spend), call("debit", other)]);
  assert.deepEqual(spent.map(r => r.state).sort(), ["changed", "spent"]);
  assert.equal((await call("debit", spent[0].state === "spent" ? spend : other)).state, "spent");
  assert.equal((await call("debit", balance)).balance, 1);
  assert.equal((await call("g1", { friendAction: "check", friendCode: code })).state, "done");
  assert.equal((await call("empty", { ...input, useFriendScan: true })).statusCode, 409);
});

test("云端记录异常不会丢掉已识别的宝贝", async () => {
  const { call, cards } = setup();
  cards.from = () => { throw new Error("private db error"); };
  assert.deepEqual(await call("db", host()), { statusCode: 503, error: "hunt_unavailable" });
  const result = await call("db", { photo, recentIds: [], friendCode: "a".repeat(32) });
  assert.equal(result.creatureId, "niu-ma");
  assert.equal(result.huntResult, "unavailable");
});

test("同一好友当天重复不加次，北京时间零点未用奖励清零，原邀请可再次参加", async t => {
  let now = Date.parse("2026-12-22T15:59:53Z");
  t.mock.method(Date, "now", () => now);
  const { call, player } = setup();
  const { code } = await call("old", host());
  const scan = { ...input, friendCode: code, date: "2050-01-01" };
  assert.equal((await deliver(call, "repeat", scan)).huntResult, "completed");
  now += 4000;
  assert.equal((await deliver(call, "repeat", scan)).huntResult, "closed");
  assert.equal((await call("old", balance)).balance, 1);
  now += 3000;
  assert.equal((await call("old", balance)).balance, 0);
  assert.equal((await call("old", host())).code, code);
  assert.equal((await call("repeat", { friendAction: "check", friendCode: code })).state, "join");
  assert.equal((await deliver(call, "repeat", scan)).huntResult, "completed");
  const a = player("old");
  await tick();
  assert.equal(a.g.services.remainingScans(), 6);
  a.tap("scan");
  await scanPicture(a);
  assert.equal(a.g.services.daily.loadDaily().scansUsed, 1);
  assert.equal((await call("old", balance)).balance, 1);
});

test("停留在游戏中跨过零点，旧余额、延迟回包和昨天的扣次凭据都失效", async t => {
  let now = Date.parse("2026-12-22T15:59:56Z");
  t.mock.method(Date, "now", () => now);
  const { call, player } = setup();
  const { code } = await call("midnight", host());
  await deliver(call, "night-guest", { ...input, friendCode: code });
  const a = player("midnight", { now: () => now });
  await tick();
  assert.equal(a.g.services.remainingScans(), 6);
  const receipt = await call("midnight", { ...input, useFriendScan: true });
  assert.ok(receipt.friendCredit);

  const original = a.wx.cloud.callFunction;
  let release;
  a.wx.cloud.callFunction = async o => {
    const response = await original(o);
    await new Promise(resolve => { release = resolve; });
    return response;
  };
  a.wx.show({});
  await tick();
  now += 4000;
  assert.equal(a.g.services.daily.friendBalance(), 0);
  assert.equal(a.g.services.remainingScans(), 5);
  release();
  await tick();
  assert.equal(a.g.services.remainingScans(), 5);
  assert.equal((await call("midnight", { ...input, useFriendScan: true })).statusCode, 409);
  const spend = { friendAction: "spend", credit: receipt.friendCredit, spendId: receipt.spendId };
  assert.equal((await call("midnight", spend)).state, "changed");
});

test("两位玩家从发起、微信冷启动、明确参加到直传相遇、同步与消费", async () => {
  const { player, requests, records } = setup();
  let message;
  const a = player("sender", {}, { shareAppMessage: o => { message = o; } });
  for (let i = 0; i < 5; i++) a.g.services.daily.consumeScan();
  a.tap("hunt");
  await tick();
  assert.ok(a.g.texts.some(t => t.includes("北京时间零点清零")));
  a.tap("hunt-send");
  assert.equal(message.imageUrl, "share-logo.jpg");
  assert.match(message.query, /^hunt=[a-f0-9]{32}$/);
  assert.equal(a.g.services.remainingScans(), 0);
  a.wx.hide();
  a.wx.show({});
  await tick();
  assert.equal(a.g.services.remainingScans(), 0, "仅唤起面板或取消不发放");
  const query = Object.fromEntries(new URLSearchParams(message.query));
  const b = player("friend", {}, { getLaunchOptionsSync: () => ({ query }) });
  await tick();
  assert.equal(b.g.screen.id, "hunt");
  assert.equal(b.g.services.remainingScans(), 5);
  assert.equal([...records.values()].some(r => r.state === "earned"), false, "点开不结算");
  b.tap("hunt-join");
  assert.equal(b.g.screen.id, "scan");
  assert.ok(b.g.texts.includes("好友寻宝"));
  await scanPicture(b);
  assert.equal(b.g.screen.id, "encounter");
  assert.equal(b.g.services.remainingScans(), 4);
  assert.equal(requests.filter(r => r.event.photo).length, 1);
  assert.equal(requests.find(r => r.event.photo).event.friendCode, query.hunt);
  assert.equal([...records.values()].filter(r => r.state === "earned").length, 1);
  a.tap("hunt-refresh");
  await tick();
  assert.equal(a.g.services.remainingScans(), 1);
  assert.equal(a.g.services.daily.loadDaily().adGranted, 0);
  assert.ok(a.g.buttons.some(b => b.id === "hunt-send"));
  a.tap("back");
  assert.ok(a.g.texts.some(t => t.includes("含好友奖励 1 次")));
  a.tap("scan");
  assert.equal(a.g.screen.id, "scan");
  await scanPicture(a);
  assert.equal(a.g.screen.id, "encounter");
  assert.equal(a.g.services.daily.loadDaily().scansUsed, 5);
  assert.equal(a.g.services.remainingScans(), 0);
  a.g.go({ id: "home" });
  a.wx.show({});
  await tick();
  assert.equal(a.g.services.remainingScans(), 0, "刷新不会再领一次");
  const restart = player("sender", {}, { getStorageSync: k => a.store.get(k) || "" });
  await tick();
  assert.equal(restart.g.services.remainingScans(), 0);
  assert.ok(a.g.services.daily.grantAdScan().ok);
  assert.equal(a.g.services.remainingScans(), 1);
});

test("首次进入先同意隐私，热启动不打断原来的扫描，主动退出后不会悄悄带上邀请", async () => {
  const { call, player, requests } = setup();
  const { code } = await call("invite", host());
  const query = { hunt: code };
  const store = new Map();
  const guest = player("guest", {}, {
    getStorageSync: k => store.get(k) || "",
    setStorageSync: (k,v) => store.set(k,v),
    getLaunchOptionsSync: () => ({ query })
  });
  assert.equal(guest.g.drawnPrivacy, true);
  assert.equal(requests.length, 1);
  guest.tap("privacy-ok");
  await tick();
  assert.equal(guest.g.screen.result.state, "join");
  guest.tap("back");
  guest.wx.show({ query });
  await tick();
  assert.equal(guest.g.screen.result.state, "join", "主动再次打开相同邀请仍能参加");
  guest.tap("back");
  guest.tap("scan");
  assert.equal(guest.g.screen.friendCode, undefined);
  const b = player("hot");
  b.tap("scan");
  b.wx.show({ query });
  assert.equal(b.g.screen.id, "scan");
  assert.equal(b.g.screen.friendCode, undefined);
  b.tap("back");
  await tick();
  b.tap("hunt-join");
  assert.equal(b.g.screen.friendCode, code);
  b.tap("back");
  b.tap("scan");
  assert.equal(b.g.screen.friendCode, undefined);
});

test("普通分享与朋友圈不带邀请，好友入口可使用无照片的宝贝分享图", async () => {
  const { player } = setup();
  const sent = [];
  let timeline;
  const a = player("album", {}, {
    shareAppMessage: o => sent.push(o), onShareTimeline: cb => { timeline = cb; }
  });
  a.g.services.album.addCatch("niu-ma", "office");
  a.g.go({ id: "detail", creatureId: "niu-ma" });
  a.tap("share");
  a.g.shareCard = { status: "ready", path: "wxfile://card.jpg" };
  a.g.render();
  a.tap("share-send");
  assert.equal(sent[0].query, "");
  a.tap("hunt");
  await tick();
  a.tap("hunt-send");
  assert.match(sent[1].query, /^hunt=/);
  assert.equal(sent[1].imageUrl, "wxfile://card.jpg");
  assert.match(sent[1].title, /牛马/);
  assert.equal(timeline().query, "");
  a.tap("back");
  assert.equal(a.g.screen.id, "share");
});

test("不具备身份校验时隐藏入口，连接失败可重试且不影响普通玩法", async () => {
  assert.ok(!bootGame().g.buttons.some(b => b.id === "hunt"));
  const { player } = setup();
  const a = player("offline", {}, { cloud: { callFunction: o => o.fail({}) } });
  a.tap("hunt");
  await tick();
  assert.equal(a.g.screen.result.state, "failed");
  assert.equal(a.g.services.remainingScans(), 5);
  a.tap("back");
  a.tap("scan");
  assert.equal(a.g.screen.id, "scan");
});

test("奖励可在新设备同步，本地写入失败不会丢失云端余额", async () => {
  const { call, player } = setup();
  const { code } = await call("storage", host());
  await deliver(call, "g-storage", { ...input, friendCode: code });
  const a = player("storage", {}, { setStorageSync() { throw new Error("storage full"); } });
  const b = player("storage");
  await tick();
  assert.equal(a.g.services.daily.friendBalance(), 1);
  assert.equal(b.g.services.daily.friendBalance(), 1);
  assert.equal((await call("storage", balance)).balance, 1);
});

test("朋友在发起人离开期间完成，发起人回到首页后自动到账，体验版额度独立", async () => {
  const { player, call } = setup();
  const a = player("trial", {}, { getAccountInfoSync: () => ({ miniProgram: { envVersion: "trial" } }) });
  a.tap("hunt");
  await tick();
  const friendCode = a.g.screen.result.code;
  a.tap("back");
  await tick();
  a.wx.hide();
  assert.equal(a.g.services.remainingScans(), 30);
  await deliver(call, "visitor", { photo, recentIds: [], friendCode });
  a.wx.show({});
  await tick();
  assert.equal(a.g.services.remainingScans(), 31);
  assert.equal(a.g.remainingScans, 31);
});

test("好友次数只在应扣次的结果到达后消费，清晰无匹配和失败保留", async () => {
  for (const [id, model, expected, remaining] of [
    ["beach", { ...decision, creatureId: null, environment: "海滩" }, "unknown", 1],
    ["blurry", { ...decision, creatureId: null, environment: "无法判断" }, "unknown", 0],
    ["invalid", {}, "error", 1]
  ]) {
    const { call, player, requests } = setup();
    const { code } = await call(id, host());
    await deliver(call, "helper-" + id, { ...input, friendCode: code });
    const a = player(id, {}, { cloud: { callFunction: async o => ({ result: await call(id, o.data, model) }) } });
    await tick();
    for (let i = 0; i < 5; i++) a.g.services.daily.consumeScan();
    a.tap("scan");
    await scanPicture(a);
    assert.equal(a.g.screen.id, expected, id);
    assert.equal(a.g.services.remainingScans(), remaining, id);
    assert.equal((await call(id, balance)).balance, remaining, id);
    assert.equal(requests.filter(r => r.event.friendAction === "spend").length, 1 - remaining, id);
  }
});

test("识别中返回，迟到的结果不消耗好友奖励", async () => {
  const { call, player, requests } = setup();
  const { code } = await call("cancel", host());
  await deliver(call, "cancel-helper", { ...input, friendCode: code });
  let release;
  const a = player("cancel", {}, { cloud: { callFunction: async o => {
    const result = await call("cancel", o.data);
    if (o.data.photo) await new Promise(resolve => { release = resolve; });
    return { result };
  } } });
  await tick();
  for (let i = 0; i < 5; i++) a.g.services.daily.consumeScan();
  a.tap("scan");
  await scanPicture(a);
  assert.equal(a.g.screen.id, "recognizing");
  a.tap("back");
  release();
  await tick();
  assert.equal(a.g.services.remainingScans(), 1);
  assert.equal((await call("cancel", balance)).balance, 1);
  assert.ok(!requests.some(r => r.event.friendAction === "spend"));
});

test("旧的余额响应不能覆盖已确认的消费", async () => {
  const { call, player } = setup();
  const { code } = await call("latency", host());
  await deliver(call, "latency-helper", { ...input, friendCode: code });
  const a = player("latency");
  await tick();
  for (let i = 0; i < 5; i++) a.g.services.daily.consumeScan();
  const original = a.wx.cloud.callFunction;
  let release;
  a.wx.cloud.callFunction = async o => {
    const response = await original(o);
    if (o.data.friendAction === "balance") await new Promise(resolve => { release = resolve; });
    return response;
  };
  a.wx.show({});
  await tick();
  a.tap("scan");
  await scanPicture(a);
  assert.equal(a.g.services.remainingScans(), 0);
  release();
  await tick();
  assert.equal(a.g.services.remainingScans(), 0);
});

test("消费确认回包丢失时仅重试原凭据，保留识别结果且仅减一次", async () => {
  const { call, player, requests } = setup();
  const { code } = await call("ack", host());
  for (const id of ["ack-a", "ack-b"]) await deliver(call, id, { ...input, friendCode: code });
  let confirmations = 0;
  const a = player("ack", {}, { cloud: { callFunction: async o => {
    const result = await call("ack", o.data);
    if (o.data.friendAction === "spend" && ++confirmations === 1) throw new Error("offline");
    return { result };
  } } });
  await tick();
  for (let i = 0; i < 5; i++) a.g.services.daily.consumeScan();
  a.tap("scan");
  await scanPicture(a);
  assert.equal(a.g.screen.id, "encounter");
  assert.equal(confirmations, 2);
  assert.equal(requests.filter(r => r.id === "ack" && r.event.photo).length, 1);
  assert.equal(a.g.services.remainingScans(), 1);
  assert.equal((await call("ack", balance)).balance, 1);
});

function useAllFree(p) {
  for (let i = 0; i < 5; i++) assert.ok(p.g.services.daily.consumeScan());
}

test("收到识别结果前取消，受邀者不扣次，发起人也不会拿到奖励", async () => {
  const { call, player } = setup();
  const { code } = await call("early-host", host());
  let release;
  const p = player("early-guest", {}, {
    getLaunchOptionsSync: () => ({ query: { hunt: code } }),
    cloud: { callFunction: async o => {
      const result = await call("early-guest", o.data);
      if (o.data.photo) await new Promise(r => { release = r; });
      return { result };
    } }
  });
  await tick();
  p.tap("hunt-join");
  await scanPicture(p);
  p.tap("back");
  release();
  await tick();
  assert.equal(p.g.services.remainingScans(), 5);
  assert.equal((await call("early-host", balance)).balance, 0);
  assert.equal((await call("early-guest", { friendAction: "check", friendCode: code })).state, "join");
});

test("扣次已提交时点返回，确认后仍能看到宝贝，本地与云端各减一次", async () => {
  const { call, player } = setup();
  const { code } = await call("late-back", host());
  await deliver(call, "late-helper", { ...input, friendCode: code });
  let release;
  const p = player("late-back", {}, { cloud: { callFunction: async o => {
    const result = await call("late-back", o.data);
    if (o.data.friendAction === "spend") await new Promise(r => { release = r; });
    return { result };
  } } });
  await tick();
  useAllFree(p);
  p.tap("scan");
  await scanPicture(p);
  assert.equal((await call("late-back", balance)).balance, 0);
  p.tap("back");
  release();
  await tick();
  assert.equal(p.g.screen.id, "encounter");
  assert.equal(p.g.services.remainingScans(), 0);
});

test("两次扣次确认都丢失也保留识别结果，回首页只核对原凭据", async () => {
  for (const committed of [true, false]) {
    const { call, player, requests } = setup();
    const id = "offline-" + committed;
    const { code } = await call(id, host());
    await deliver(call, id + "-1", { ...input, friendCode: code });
    await deliver(call, id + "-2", { ...input, friendCode: code });
    let offline = true;
    const p = player(id, {}, { cloud: { callFunction: async o => {
      if (offline && o.data.friendAction === "spend") {
        if (committed) await call(id, o.data);
        throw new Error("offline");
      }
      return { result: await call(id, o.data) };
    } } });
    await tick();
    useAllFree(p);
    p.tap("scan");
    await scanPicture(p);
    assert.equal(p.g.screen.id, "encounter");
    assert.equal(p.g.services.remainingScans(), 1);
    offline = false;
    p.g.go({ id: "home" });
    await tick();
    assert.equal((await call(id, balance)).balance, 1);
    assert.equal(p.g.services.remainingScans(), 1);
    assert.equal(requests.filter(r => r.id === id && r.event.photo).length, 1);
  }
});

test("好友扫描跨北京时间零点，保留宝贝，不扣今天次数也不发今天的奖励", async t => {
  let now = Date.parse("2026-12-21T15:59:59Z");
  t.mock.method(Date, "now", () => now);
  for (const stage of ["model", "confirm", "free"]) {
    now = Date.parse("2026-12-21T15:59:59Z");
    const guest = "rollover-" + stage;
    let release;
    const pause = () => new Promise(resolve => { release = resolve; });
    const { call, player } = setup(id => id === guest && stage !== "confirm" ? pause() : undefined);
    const { code } = await call(guest + "-host", host());
    const { code: myCode } = await call(guest, host());
    await deliver(call, guest + "-1", { ...input, friendCode: myCode });
    const p = player(guest, { now: () => now }, {
      getLaunchOptionsSync: () => ({ query: { hunt: code } }),
      cloud: { callFunction: async o => {
        if (o.data.friendAction === "spend" && stage === "confirm") await pause();
        return { result: await call(guest, o.data) };
      } }
    });
    await tick();
    if (stage !== "free") useAllFree(p);
    p.tap("hunt-join");
    await scanPicture(p);
    now += 2000;
    await deliver(call, guest + "-2", { ...input, friendCode: myCode });
    release();
    await tick();
    assert.equal(p.g.screen.id, "encounter", stage);
    assert.equal(p.g.services.daily.regularScans(), 5);
    assert.equal((await call(guest, balance)).balance, 1);
    assert.equal((await call(guest + "-host", balance)).balance, 0);
    assert.equal((await call(guest, { friendAction: "check", friendCode: code })).state, "join");
  }
});

test("连续打开两个邀请时，旧页面及晚到的查询都不能把奖励给第一人", async () => {
  for (const slow of [true, false]) {
    const { call, player } = setup();
    const { code: a } = await call("first", host());
    const { code: b } = await call("second", host());
    const guest = "two-invites-" + slow;
    let release;
    const p = player(guest, {}, {
      getLaunchOptionsSync: () => ({ query: { hunt: a } }),
      cloud: { callFunction: async o => {
        const result = await call(guest, o.data);
        if (slow && o.data.friendCode === a) await new Promise(r => { release = r; });
        return { result };
      } }
    });
    await tick();
    p.wx.hide();
    p.wx.show({ query: { hunt: b } });
    await tick();
    if (release) release();
    await tick();
    assert.equal(p.g.screen.invite, b);
    p.tap("hunt-join");
    await scanPicture(p);
    assert.equal((await call("first", balance)).balance, 0);
    assert.equal((await call("second", balance)).balance, 1);
    p.g.go({ id: "home" });
    assert.equal(p.g.screen.id, "home");
  }
});

test("两设备选中同一奖励，仍有余额时自动换用另一条，多次确认都只扣一次", async t => {
  let now = Date.parse("2026-12-22T12:00:00Z");
  t.mock.method(Date, "now", () => now);
  const { call, player, requests } = setup();
  const { code } = await call("both", host());
  for (const g of ["device-a", "device-b"]) await deliver(call, g, { ...input, friendCode: code });
  let release;
  const a = player("both", { now: () => now }, { cloud: { callFunction: async o => {
    const result = await call("both", o.data);
    if (o.data.photo) await new Promise(r => { release = r; });
    return { result };
  } } });
  const b = player("both", { now: () => now });
  await tick();
  for (const p of [a, b]) {
    useAllFree(p);
    p.tap("scan");
    await scanPicture(p);
    now += 4000;
  }
  release();
  await tick();
  assert.equal(b.g.screen.id, "encounter");
  assert.equal(a.g.screen.id, "encounter");
  assert.equal(a.g.services.remainingScans(), 0);
  assert.equal((await call("both", balance)).balance, 0);
  const spends = requests.filter(r => r.event.friendAction === "spend");
  assert.equal(spends.length, 2);
  assert.equal(requests.filter(r => r.id === "both" && r.event.photo).length, 2);
  await deliver(call, "device-c", { ...input, friendCode: code });
  for (const r of spends) assert.equal((await call("both", r.event)).state, "spent");
  assert.equal((await call("both", balance)).balance, 1);
});

test("同一秒两台设备发起奖励扫描，保留三秒间隔，并发重试也不会多扣", async t => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  t.mock.method(Date, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let models = 0;
  const { call } = setup(id => { if (id === "same-time") models++; });
  const { code } = await call("same-time", host());
  for (const guest of ["same-a", "same-b", "same-c"]) await deliver(call, guest, { ...input, friendCode: code });
  const first = call("same-time", { ...input, useFriendScan: true });
  const second = call("same-time", { ...input, useFriendScan: true });
  const a = await first;
  t.mock.timers.tick(2999);
  assert.equal(models, 1);
  t.mock.timers.tick(1);
  const b = await second;
  assert.equal(b.statusCode, 200);
  assert.equal(models, 2);
  assert.equal(a.friendCredit, b.friendCredit);
  const spend = row => call("same-time", { friendAction: "spend", credit: row.friendCredit, spendId: row.spendId });
  assert.equal((await spend(a)).state, "spent");
  const results = await Promise.all([spend(b), spend(b), spend(b)]);
  assert.ok(results.every(r => r.state === "spent"));
  assert.equal((await call("same-time", balance)).balance, 1);
});

test("最后一条奖励被另一台设备使用时，不给未成功的邀请发奖，也不追扣新到账的奖励", async t => {
  let now = Date.parse("2026-12-22T12:00:00Z");
  t.mock.method(Date, "now", () => now);
  const { call } = setup();
  const { code } = await call("last-credit", host());
  const { code: friendCode } = await call("last-inviter", host());
  await deliver(call, "last-helper", { ...input, friendCode: code });
  const a = await call("last-credit", { ...input, useFriendScan: true, friendCode });
  now += 4000;
  const b = await call("last-credit", { ...input, useFriendScan: true });
  const confirm = row => call("last-credit", { friendAction: "spend", credit: row.friendCredit, spendId: row.spendId });
  assert.equal((await confirm(b)).state, "spent");
  assert.equal((await confirm(a)).state, "changed");
  await deliver(call, "later-helper", { ...input, friendCode: code });
  assert.equal((await confirm(a)).state, "changed");
  assert.equal((await call("last-credit", balance)).balance, 1);
  assert.equal((await call("last-inviter", balance)).balance, 0);
});

test("已扣次但发奖时断网，重启后仅补原凭据，邀请奖励只发一次", async () => {
  const { call, player, cards, requests } = setup();
  const { code } = await call("restart-guest", host());
  const { code: invite } = await call("restart-host", host());
  await deliver(call, "restart-helper", { ...input, friendCode: code });
  const original = cards.from;
  let offline = true;
  cards.from = function (table) {
    const q = original(table);
    const update = q.update;
    q.update = function (values) {
      if (offline && values.state === "earned") throw new Error("database interrupted");
      return update.call(q, values);
    };
    return q;
  };
  const a = player("restart-guest", {}, { getLaunchOptionsSync: () => ({ query: { hunt: invite } }) });
  await tick();
  useAllFree(a);
  a.tap("hunt-join");
  await scanPicture(a);
  assert.equal(a.g.screen.id, "encounter");
  assert.equal((await call("restart-guest", balance)).balance, 0);
  assert.equal((await call("restart-host", balance)).balance, 0);
  const key = "baos_hunt_receipts_v1";
  const saved = JSON.parse(a.store.get(key));
  assert.deepEqual(Object.keys(saved[0]).sort(), ["credit", "date", "friendAction", "spendId"]);
  offline = false;
  const b = player("restart-guest", {}, {
    getStorageSync: k => a.store.get(k) || "",
    setStorageSync: (k,v) => a.store.set(k, v)
  });
  await tick();
  assert.equal(b.g.services.remainingScans(), 0);
  assert.deepEqual(JSON.parse(a.store.get(key)), []);
  assert.equal((await call("restart-host", balance)).balance, 1);
  assert.equal(requests.filter(r => r.id === "restart-guest" && r.event.photo).length, 1);
  assert.equal(new Set(requests.filter(r => r.event.friendAction === "spend").map(r => r.event.spendId)).size, 1);
});

test("已进入旧邀请的选图页，再点新邀请要重新选择参加，无需先回首页", async () => {
  const { call, player } = setup();
  const { code: first } = await call("old-picker", host());
  const { code: second } = await call("new-picker", host());
  const p = player("picker-guest", {}, { getLaunchOptionsSync: () => ({ query: { hunt: first } }) });
  await tick();
  p.tap("hunt-join");
  p.wx.show({ query: { hunt: second } });
  await tick();
  assert.equal(p.g.screen.id, "hunt");
  assert.equal(p.g.screen.invite, second);
  p.tap("back");
  assert.equal(p.g.screen.id, "home");
});
