import test from "node:test";
import assert from "node:assert/strict";
import { bootGame } from "./mock-game.mjs";

function scan() {
  const ctx = bootGame();
  ctx.tap("scan");
  assert.equal(ctx.g.screen.id, "scan");
  return ctx;
}

test("拍照与相册按钮先请求微信隐私授权，授权完成后各自只发起一次选择", () => {
  for (const [button, source] of [["camera","camera"],["pick-album","album"]]) {
    const { g, tap, wx } = scan();
    let privacy, chooser, picked, count = 0;
    wx.requirePrivacyAuthorize = o => { privacy = o; };
    wx.chooseMedia = o => { chooser = o; count++; };
    g.startRecognize = (p, s) => { picked = [p.tempFilePath, s]; };
    tap(button);
    assert.ok(privacy);
    assert.equal(count, 0);
    tap(button);
    privacy.success({});
    privacy.success({});
    assert.equal(count, 1);
    assert.equal(chooser.sourceType[0], source);
    wx.hide();
    wx.show();
    chooser.success({tempFiles:[{tempFilePath:"wxfile://photo.jpg"}]});
    assert.deepEqual(picked, ["wxfile://photo.jpg",source]);
    assert.equal(g.pendingPicker,null);
  }
});

test("隐私声明缺失、系统拒绝或接口异常都能看到提示，不扣次数且可再次操作", () => {
  const { g, tap, wx } = scan();
  const remaining = g.services.remainingScans();
  wx.requirePrivacyAuthorize = o => o.fail({errno:112,errMsg:"api scope is not declared in the privacy agreement"});
  tap("camera");
  assert.match(g.dialog.message, /声明.*112/);
  g.onAction("dialog-ok");
  wx.requirePrivacyAuthorize = o => o.success({});
  wx.chooseMedia = o => o.fail({errMsg:"chooseMedia:fail auth deny"});
  wx.chooseImage = () => { throw new Error("拒绝授权不能降级"); };
  tap("pick-album");
  assert.match(g.dialog.message,/照片权限/);
  g.onAction("dialog-ok");
  wx.chooseMedia = () => { throw new Error("private-path"); };
  tap("camera");
  assert.match(g.dialog.message,/未能打开相机/);
  assert.doesNotMatch(g.dialog.message,/private-path/);
  assert.equal(g.pendingPicker,null);
  assert.equal(g.services.remainingScans(),remaining);
});

test("等待无回调后允许重试，旧授权不会在返回或重试后弹出相机", t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const {g,wx,tap} = scan();
  let auth = [], opens = 0;
  wx.requirePrivacyAuthorize = o => auth.push(o);
  wx.chooseMedia = () => { opens++; };
  tap("camera");
  t.mock.timers.tick(8000);
  tap("pick-album");
  assert.equal(auth.length,2);
  auth[0].success();
  g.onAction("back");
  auth[1].success();
  assert.equal(opens,0);
  assert.equal(g.pendingPicker,null);
});

test("微信明确不支持 chooseMedia 时使用 chooseImage，主动取消静默退出", () => {
  const {g,wx,tap} = scan();
  wx.canIUse = () => false;
  wx.chooseMedia = () => { throw new Error("unsupported"); };
  let calls = 0;
  wx.chooseImage = o => { calls++; o.fail({errMsg:"chooseImage:fail cancel"}); };
  tap("pick-album");
  assert.equal(calls,1);
  assert.equal(g.dialog,null);
  assert.equal(g.pendingPicker,null);
});

test("微信只通过 complete 报错时提示原因并解除等待", () => {
  const {g,wx,tap} = scan();
  wx.chooseMedia = o => o.complete({errMsg:"chooseMedia:fail access denied"});
  tap("camera");
  assert.match(g.dialog.message,/相机权限/);
  assert.equal(g.pendingPicker,null);
});

function privacyGame() {
  let listen;
  const events = [];
  const { g, wx, tap } = bootGame(undefined, {}, {
    onNeedPrivacyAuthorization(callback) { listen = callback; },
    requirePrivacyAuthorize(o) {
      listen(({ event }) => {
        events.push(event);
        if (event === "agree") o.success();
        if (event === "disagree") o.fail({ errMsg: "privacy denied" });
      });
    },
    chooseMedia(o) { events.push(o.sourceType[0]); o.fail({errMsg:"chooseMedia:fail cancel"}); },
  });
  tap("scan");
  return { g, wx, tap, events };
}

test("微信授权独立于本机隐私说明，真实触摸同意后才打开相机或相册", () => {
  for (const [button, source] of [["camera","camera"],["pick-album","album"]]) {
    const { g, wx, tap, events } = privacyGame();
    wx.openPrivacyContract = o => { events.push("read"); wx.hide(); wx.show(); o.success(); };
    tap(button);
    assert.deepEqual(events, ["exposureAuthorization"]);
    assert.equal(g.overlayButtons.length, 3);
    tap("wx-contract");
    assert.deepEqual(events, ["exposureAuthorization","read"]);
    tap("wx-agree");
    assert.deepEqual(events, ["exposureAuthorization","read","agree",source]);
    assert.equal(g.wxConsent, null);
    assert.equal(g.pendingPicker, null);
  }
});

test("拒绝授权不选图、不扣次、不重复打扰，并且可以下一次重新选择", () => {
  const { g, tap, events } = privacyGame();
  const before = g.services.remainingScans();
  tap("camera");
  tap("wx-decline");
  assert.deepEqual(events, ["exposureAuthorization", "disagree"]);
  assert.equal(g.dialog, null);
  assert.equal(g.pendingPicker, null);
  assert.equal(g.services.remainingScans(), before);
  tap("pick-album");
  tap("wx-agree");
  assert.deepEqual(events.slice(2), ["exposureAuthorization", "agree", "album"]);
});

test("微信指引未打开时允许重试或退出，不会触发选图", () => {
  const { g, tap, events, wx } = privacyGame();
  wx.openPrivacyContract = o => o.fail({});
  tap("camera");
  tap("wx-contract");
  tap("wx-agree");
  assert.deepEqual(events, ["exposureAuthorization"]);
  assert.equal(g.wxConsent.readFailed, true);
  tap("wx-decline");
  assert.deepEqual(events, ["exposureAuthorization", "disagree"]);
});

test("1026 明确提示平台接口受限，不把配置问题归于玩家", () => {
  const { g, tap, wx } = scan();
  wx.requirePrivacyAuthorize = o => o.fail({errno:1026, errMsg:"wxgame appid privacy api banned"});
  tap("camera");
  assert.match(g.dialog.message, /公众平台.*1026/);
  assert.equal(g.pendingPicker,null);
});
