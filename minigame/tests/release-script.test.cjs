const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const entry = path.join(__dirname, "../scripts/release.cjs");
const cleanEnv = { PATH: process.env.PATH };
const httpsScan = { BAOS_WECHAT_SCAN_URL: "https://baos.example.invalid/api/scan" };
const envId = { BAOS_WECHAT_CLOUD_ENV: "baos-experience-test" };

function run(args, options = {}, preload) {
  const nodeArgs = preload ? ["--require", preload, entry, ...args] : [entry, ...args];
  return spawnSync(process.execPath, nodeArgs, {
    env: { ...cleanEnv, ...options }, encoding: "utf8", timeout: 10000,
  });
}

test("发版预检查接受云开发或 HTTPS，拒绝本地地址、缺配置和双重配置", () => {
  for (const env of [httpsScan, envId]) assert.equal(run(["check"], env).status, 0);
  for (const env of [{}, { ...httpsScan, ...envId }, { BAOS_WECHAT_SCAN_URL: "http://127.0.0.1:5173/api/scan" },
    { BAOS_WECHAT_SCAN_URL: "https://localhost./api/scan" }]) {
    const result = run(["check"], env);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /后端|HTTPS/);
  }
});

test("线上上传缺密钥时在调用微信前终止", t => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "baos-ci-test-"));
  t.after(() => fs.rmdirSync(dir));
  const result = run(["upload"], { ...envId, BAOS_WECHAT_UPLOAD_KEY: path.join(dir, "missing.key") });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /代码上传密钥/);
});

test("上传只发送小游戏运行文件，并使用新 AppID、指定机器人和线上识别配置", t => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "baos-ci-test-"));
  const fakeKey = path.join(dir, "fixture.key");
  const modulePath = path.join(dir, "mock-ci.cjs");
  t.after(() => { fs.unlinkSync(modulePath); fs.unlinkSync(fakeKey); fs.rmdirSync(dir); });
  fs.writeFileSync(fakeKey, "mock-only");
  fs.writeFileSync(modulePath, `
    const assert = require("node:assert/strict");
    const fs = require("node:fs");
    const path = require("node:path");
    const Module = require("node:module");
    const load = Module._load;
    Module._load = function (request, ...args) {
      return request === "miniprogram-ci" ? module.exports : load.call(this, request, ...args);
    };
    exports.Project = function (fields) { Object.assign(this, fields); };
    exports.upload = async function ({project, version, robot, desc}) {
      setInterval(() => {}, 60000); // model the CI compiler worker keeping Node alive
      assert.equal(project.appid, "wx78d53a3549d21036");
      assert.equal(project.type, "miniGame");
      assert.equal(project.privateKeyPath, ${JSON.stringify(fakeKey)});
      assert.equal(version, "0.1.2");
      assert.equal(robot, 3);
      assert.equal(desc, "test note");
      const root = project.projectPath;
      assert.deepEqual(fs.readdirSync(root).sort(), ["game.js", "game.json", "project.config.json", "share-logo.jpg", "src"]);
      assert.equal(JSON.parse(fs.readFileSync(path.join(root,"project.config.json"),"utf8")).setting.urlCheck, true);
      const game = fs.readFileSync(path.join(root,"game.js"),"utf8");
      assert.match(game, /baos-experience-test/);
      assert.match(game, /cloud.init/);
      assert.match(game, /"directPhoto":true/);
    };
  `);
  const result = run(["upload", "0.1.2", "test note"], {
    ...envId, BAOS_WECHAT_DIRECT_PHOTO: "1", BAOS_WECHAT_UPLOAD_KEY: fakeKey, BAOS_WECHAT_CI_ROBOT: "3",
  }, modulePath);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /开发版 0\.1\.2 已上传到机器人 3/);
});
