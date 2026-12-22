import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createRecognizer, createScanControl } = require("../src/platform/recognize.js");
const { DIRECT_MAX_BYTES } = require("../src/platform/photo.js");
const jpg = Buffer.from([255,216,255,224,0,16,74,70,73,70,0,1,1,2,3,4]);
const source = { tempFilePath:"wxfile://camera.heic" };
function setup(config = {}) {
  const draws = [], calls = [], reads = [];
  const wx = {
    createImage() {
      return {width:3024, height:4032, set src(p) { queueMicrotask(() => this.onload()); }};
    },
    createCanvas() {
      return {
        getContext() { return {drawImage(img,x,y,w,h){draws.push([w,h]);}}; },
        toTempFilePath(o) {
          assert.equal(o.fileType,"jpg");
          o.success({tempFilePath:"wxfile://converted.jpg"});
        },
      };
    },
    getFileSystemManager() {
      return {readFile(o){reads.push(o.filePath);o.success({data:Uint8Array.from(jpg).buffer});}};
    },
    cloud: {
      callFunction(o) {calls.push(o); o.success({result:{statusCode:200,environment:"办公室",confidence:0.92}});},
    }
  };
  const rec = createRecognizer(wx, {backend:"cloud",directPhoto:true,cloudEnv:"test-env",...config});
  return {wx,rec,draws,calls,reads};
}

test("真机没有 getImageInfo 时，竖拍按解码尺寸缩放为 JPEG 后仅调用一次 scan", async () => {
  const {rec,draws,calls,reads} = setup();
  const result = await rec(source,"camera");
  assert.equal(result.ok,true);
  assert.deepEqual(draws,[[768,1024]]);
  assert.deepEqual(reads,["wxfile://converted.jpg"]);
  assert.equal(calls.length,1);
  assert.equal(calls[0].name,"scan");
  assert.equal(calls[0].config.env,"test-env");
  assert.deepEqual(calls[0].data,{photo:jpg.toString("base64"),recentIds:[]});
});

test("取图信息报错、临时文件无法读取时使用内存导出，大图继续缩小后只发送一次",async()=>{
  const {wx,rec,draws,calls} = setup();
  wx.getImageInfo = o => o.fail({});
  wx.getFileSystemManager = () => ({readFile(o) { o.fail({}); }});
  const canvas = wx.createCanvas();
  wx.createCanvas = () => canvas;
  const large = Buffer.alloc(DIRECT_MAX_BYTES + 1);
  jpg.copy(large);
  canvas.toDataURL = () => "data:image/jpeg;base64,"+(draws.length===1 ? large : jpg).toString("base64");
  const result = await rec(source,"album");
  assert.equal(result.ok,true);
  assert.deepEqual(draws,[[768,1024],[537,716]]);
  assert.equal(calls.length,1);
  assert.equal(calls[0].data.photo,jpg.toString("base64"));
});

test("首次解码失败可用微信压缩转换再试，无法解码时不请求云端", async()=>{
  const {wx,rec,calls} = setup();
  wx.createImage = () => ({width:600,height:800,set src(p){if(p.endsWith("heic")) this.onerror(); else this.onload();}});
  assert.equal((await rec(source)).reason,"bad_image");
  assert.equal(calls.length,0);
  wx.compressImage = o => o.success({tempFilePath:"wxfile://converted.jpg"});
  assert.equal((await rec(source)).ok,true);
  assert.equal(calls.length,1);
});

test("等待导出时取消或超时，不在回调到达后发出照片", async()=>{
  for(const cancel of [true,false]){
    const {wx,rec,calls} = setup({compressTimeoutMs:40});
    let finish;
    const canvas = wx.createCanvas();
    canvas.toTempFilePath = o => {finish = () => o.success({tempFilePath:"wxfile://late.jpg"});};
    wx.createCanvas = () => canvas;
    const ctrl = createScanControl();
    const pending = rec(source,"camera",ctrl);
    await new Promise(resolve=>setImmediate(resolve));
    if(cancel){ctrl.cancel();finish();}
    assert.equal((await pending).reason, cancel ? "cancelled" : "timeout");
    if(!cancel)finish();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(calls.length,0);
  }
});

test("直传请求控制在 100 KB 内，超过预算只在本地重绘，不重发", async () => {
  const {wx,rec,draws,calls} = setup();
  const file = Buffer.alloc(DIRECT_MAX_BYTES + 1, 42);
  jpg.copy(file);
  wx.getFileSystemManager = () => ({readFile(o) {
    const size = draws.length === 1 ? file.length : DIRECT_MAX_BYTES;
    o.success({data:Uint8Array.from(file.subarray(0,size)).buffer});
  }});
  assert.equal((await rec(source,"camera")).ok,true);
  assert.equal(draws.length,2);
  assert.equal(calls.length,1);
  assert.ok(Buffer.byteLength(JSON.stringify(calls[0])) < 100000);
  assert.equal(Buffer.from(calls[0].data.photo,"base64").length,DIRECT_MAX_BYTES);
});

test("微信云调用失败只显示阶段和安全错误码，区分鉴权、超时、网络和请求过大",async()=>{
  for(const [err,reason,expected] of [
    [{errCode:-404011,errMsg:"invalid env private-detail"},"server","云环境连接异常（-404011）"],
    [{errMsg:"errCode: -501000 permission denied private-detail"},"server","云端调用未获授权（-501000）"],
    [{errno:600001,errMsg:"request:fail network private-detail"},"network","网络连接失败（600001）"],
    [{errMsg:"payload too large private-detail"},"bad_image","发送的照片过大"],
    [{errMsg:"exceed rate limit"},"server","云端请求受限"],
    [{errMsg:"request exceeded quota limit"},"server","云端请求受限"],
    [{message:"timed out private-detail"},"timeout","云端调用超时"],
    [{code:"private-detail",errMsg:"private-detail"},"server","调用云函数失败（C01）"]
  ]){
    const {wx,rec} = setup();
    let n=0;
    wx.cloud.callFunction = o => {n++;o.fail(err);};
    assert.deepEqual(await rec(source),{ok:false,reason,message:expected});
    assert.equal(n,1);
  }
});

test("云调用兼容仅返回 Promise、同步抛错和微信身份失效",async()=>{
  const {wx,rec} = setup({timeoutMs:300});
  wx.cloud.callFunction = async () => ({result:{statusCode:200,environment:"办公室",confidence:0.92}});
  assert.equal((await rec(source)).ok,true);
  wx.cloud.callFunction = async () => ({result:{statusCode:403,error:"wechat_required"}});
  assert.equal((await rec(source)).message,"微信身份校验失败（403）");
  wx.cloud.callFunction = async () => {throw {errCode:-501005};};
  assert.equal((await rec(source)).message,"调用云函数失败（-501005）");
  wx.cloud.callFunction = () => {throw new Error("call wx.cloud.init first");};
  assert.equal((await rec(source)).message,"云环境连接异常");
});
