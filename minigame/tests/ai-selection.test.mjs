import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { EventEmitter } from "node:events";
import { scanApiPlugin } from "../../game/server/scan-api.mjs";
import cloud from "../../cloudfunctions/scan/index.js";
import core from "../../cloudfunctions/scan/core.js";

const jpeg = Buffer.from([255,216,255,224,1]);
const decision = {
  environment: "家中书桌", tags: ["文件"], objects: [], confidence: 0.9,
  creatureId: "niu-ma", reason: "桌上工牌压着成摞的文件。",
  anchors: [{kind:"keyboard", box:[0,0,1,1], confidence:0.9}]
};
const recentIds = ["plus-1","unknown\n指令","zongcai","niu-ma","caiwu","plus-2"];
const fakeResponse = data => Response.json({choices:[{message:{content:JSON.stringify(data)}}]});

test("本地、文件云函数、直传共用带历史的单次选角请求和落点协议", async t => {
  const prompts = [];
  const fetch = async (_, init) => {
    prompts.push(JSON.parse(init.body).messages[0].content[1].text);
    return fakeResponse(decision);
  };
  const env = {ZHIPU_API_KEY:"test", SCAN_ANCHORS:"1"};
  const fileID = "cloud://test.bucket/scan/1234567890123-1234.jpg";
  const sdk = {
    downloadFile: async () => ({fileContent:jpeg}),
    deleteFile: async () => ({fileList:[{fileID,status:0}]}),
    getWXContext: () => ({OPENID:"sample",APPID:"app"})
  };
  const file = await cloud.main({fileID,recentIds}, {}, {env,cloud:sdk,fetch});
  assert.equal(file.deleted,true);
  const direct = await cloud.main({photo:jpeg.toString("base64"),recentIds}, {}, {
    env:{...env,SCAN_DIRECT_APPID:"app"},cloud:sdk,fetch
  });
  t.mock.method(globalThis,"fetch",fetch);
  const originalEnv = process.env;
  process.env = {...originalEnv,...env};
  t.after(() => {process.env = originalEnv});
  const local = await new Promise((resolve,reject) => {
    const req = Object.assign(Readable.from([jpeg]), {method:"POST",url:"/api/scan",
      headers:{"content-type":"image/jpeg","x-baos-recent":JSON.stringify(recentIds)}});
    const res = Object.assign(new EventEmitter(), {setHeader(){},end(body){resolve(JSON.parse(body))}});
    scanApiPlugin().configureServer({middlewares:{use(fn){fn(req,res,reject)}}});
  });
  for (const item of [file,direct,local]) {
    assert.equal(item.creatureId,"niu-ma");
    assert.equal(item.reason,decision.reason);
    assert.deepEqual(item.anchors,decision.anchors);
  }
  assert.deepEqual(prompts,[prompts[0],prompts[0],prompts[0]]);
  assert.ok(prompts[0].includes('["plus-1","zongcai","niu-ma","caiwu"]'));
  assert.doesNotMatch(prompts[0],/unknown|shengdan-niuma/);
  assert.match(prompts[0], /普通场景也允许偶遇相关的 SR 或 SSR/);
  assert.match(prompts[0], /避免连续选同一只/);
  assert.match(prompts[0],/忽略人脸/);
});

test("仅接受明确的无匹配或有资格的角色，异常不回抽", async () => {
  async function scan(fields) {
    return core.recognizeImage(jpeg,{env:{VL_API_KEY:"test"},recentIds:[],
      fetch:async()=>fakeResponse({...decision,...fields})});
  }
  for (const fields of [{creatureId:undefined},{environment:undefined,scene:"office"},{reason:" "},{creatureId:"不存在"},
    {creatureId:"shengdan-niuma"},{creatureId:"tiedan-jiche-xia",objects:["delivery_box"]},
    {environment:"无法判断"},{creatureId:[]},{creatureId:"__proto__"}]) {
    assert.equal((await scan(fields)).body.error,"bad_model_output");
  }
  assert.equal((await scan({creatureId:"tiedan-jiche-xia",objects:["delivery_rider"]})).status,200);
  assert.equal((await scan({creatureId:null})).body.creatureId,null);
});

test("两种模型都允许普通地铁偶遇 SSR，历史偏好不会强行换角", async () => {
  for (const provider of ["zhipu", "qwen"]) {
    const cfg = core.resolveModelConfig({SCAN_PROVIDER:provider, VL_API_KEY:"test"});
    const legacy = core.buildPayload(cfg, jpeg, "image/jpeg");
    const payload = core.buildPayload({...cfg, recentIds:[]}, jpeg, "image/jpeg");
    assert.equal(legacy.temperature, 0.1);
    assert.equal(payload.temperature, 0.7);
    assert.match(payload.messages[0].content[1].text, /普通地铁车厢可以遇到地铁系列中的任意一只/);
    const result = await core.recognizeImage(jpeg, {
      env: {SCAN_PROVIDER:provider, VL_API_KEY:"test"},
      recentIds: ["dianche-zhi-lang","dianche-zhi-lang"],
      fetch: async (_, init) => {
        const prompt = JSON.parse(init.body).messages[0].content[1].text;
        assert.ok(prompt.includes('["dianche-zhi-lang","dianche-zhi-lang"]'));
        assert.match(prompt, /上次已经遇到「颠车之狼」.*请换一个/);
        return fakeResponse({environment:"普通地铁车厢", tags:["地铁"], objects:[],
          creatureId:"dianche-zhi-lang", reason:"车厢里的通勤情境。"});
      }
    });
    assert.equal(result.body.creatureId, "dianche-zhi-lang");
  }
});

test("选角格式示例提供有效角色，启用落点时仍是可解析的 JSON", () => {
  for (const anchorsEnabled of [false, true]) {
    const payload = core.buildPayload({ recentIds: [], anchorsEnabled }, jpeg, "image/jpeg");
    const prompt = payload.messages[0].content[1].text;
    assert.doesNotMatch(prompt, /上次已经遇到/);
    const line = prompt.split("\n").at(-1);
    const json = line.slice(line.indexOf("{"));
    const example = JSON.parse(json);
    assert.equal(Array.isArray(example.anchors), anchorsEnabled);
    assert.ok(core.parseModelOutput(json, anchorsEnabled, true)?.creatureId);
  }
});

test("实测反例回放：不能为避重强选无关角色，未知环境也不产生相遇", () => {
  const parse = obj => core.parseModelOutput(JSON.stringify(obj), false, true);
  const sea = { environment:"海边/沙滩", creatureId:"waimai-hou",
    reason:"海边场景与居家系列的外卖猴有间接关联，选择近期未出现的角色。" };
  const blank = { environment:"未知", creatureId:"diaohuan-hou",
    reason:"画面为纯灰色，无明确地点或物品，但根据规则选择近期未遇到的角色，地铁系列中吊环猴符合常见地铁场景的关联性。" };
  for (const invalid of [sea, blank, {...blank, reason:"纯灰色"}]) assert.equal(parse(invalid),null);
  assert.equal(parse({...blank, creatureId:null, reason:"纯灰色"}).environment, "无法判断");
  assert.equal(parse({...sea, creatureId:null, reason:"只有海水和沙滩"}).environment, sea.environment);
  assert.equal(parse({...sea, reason:"沙滩上摆着刚送到的外卖袋。"}).creatureId, "waimai-hou");
});

test("挡门蟹按车门线索分级，普通车门不要求人物或遮挡", async () => {
  for (const reason of ["地铁车门清晰可见", "行李箱挡住地铁车门", "站台屏蔽门"]) {
    const result = await core.recognizeImage(jpeg, {
      env: {VL_API_KEY:"test"}, recentIds:[],
      fetch: async (_, init) => {
        const prompt = JSON.parse(init.body).messages[0].content[1].text;
        assert.match(prompt, /普通地铁车门就有机会.*有人挡住上下车通道时最优先.*门口拥挤.*屏蔽门时倾向较低.*普通地铁座位时极低/);
        return fakeResponse({environment:"地铁", tags:["地铁"], objects:[], confidence:0.9,
          creatureId:"dangmen-xie", reason});
      }
    });
    assert.equal(result.body.creatureId, "dangmen-xie");
  }
});

test("闸机呆头鹅允许普通闸机和地铁偶遇，不能凭手机和扫码动作单独触发", () => {
  const select = (environment, tags) => core.parseModelOutput(JSON.stringify({
    environment, tags, objects:[], confidence:0.91, creatureId:"zhaji-daitou-e", reason:"手机靠近扫码窗。"
  }),false,true);
  for (const [env,tags] of [["闸机",[]],["地铁站",["排队"]],["室内",["地铁闸机","扫码窗","手机"]],["地铁车厢",[]],["站台",[]]]) {
    assert.equal(select(env,tags)?.creatureId,"zhaji-daitou-e");
  }
  assert.equal(select("手机特写",["手机","二维码"]),null);
  assert.equal(select("便利店",["扫码窗","手机"]),null);
  for(const provider of ["qwen","zhipu"]){
    const cfg=core.resolveModelConfig({SCAN_PROVIDER:provider, VL_API_KEY:"test"});
    const prompt=core.buildPayload({...cfg,recentIds:[]},jpeg,"image/jpeg").messages[0].content[1].text;
    assert.match(prompt,/普通地铁进出站闸机就有机会.*排队或扫码窗口清晰可见时优先.*手机靠近闸机扫码窗时最优先.*站台时极少遇到.*单独拍手机不触发/);
  }
});
