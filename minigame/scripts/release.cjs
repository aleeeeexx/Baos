const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const net = require("node:net");
const { spawnSync } = require("node:child_process");
const { version } = require("../package.json");

const APP_ID = "wx78d53a3549d21036";
const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".ci-output");
const expectedGameEntry = "  var OPTIONS = global.__BAOS_OPTIONS__ || {};";

function readScanConfig(env) {
  const cloudEnv = env.BAOS_WECHAT_CLOUD_ENV?.trim();
  const endpoint = env.BAOS_WECHAT_SCAN_URL?.trim();
  if (Boolean(cloudEnv) === Boolean(endpoint)) {
    throw new Error("请通过 BAOS_WECHAT_CLOUD_ENV 或 BAOS_WECHAT_SCAN_URL 配置一个线上识别后端");
  }
  if (cloudEnv) {
    if (!/^[a-z0-9][a-z0-9-]+$/i.test(cloudEnv)) throw new Error("云环境 ID 格式不正确");
    return { backend: "cloud", cloudEnv, directPhoto: env.BAOS_WECHAT_DIRECT_PHOTO === "1" };
  }
  const url = new URL(endpoint);
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      net.isIP(host) || !host.includes(".") || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new Error("识别接口应使用微信后台已配置的 HTTPS 域名和接口路径");
  }
  return { backend: "local", endpoint: url.href };
}

function buildProject(projectPath, scan) {
  const config = JSON.parse(fs.readFileSync(path.join(root, "project.config.json"), "utf8"));
  if (config.appid !== APP_ID || config.compileType !== "game") {
    throw new Error("工程 AppID 或类型与《宝的梦》小游戏不一致");
  }
  config.setting.urlCheck = true;
  fs.writeFileSync(path.join(projectPath, "project.config.json"), JSON.stringify(config, null, 2) + "\n");
  for (const name of ["game.json", "share-logo.jpg"]) {
    fs.copyFileSync(path.join(root, name), path.join(projectPath, name));
  }
  const source = path.join(root, "src");
  fs.cpSync(source, path.join(projectPath, "src"), {
    recursive: true,
    filter: file => {
      const stat = fs.lstatSync(file);
      return stat.isDirectory() || (stat.isFile() && path.extname(file) === ".js");
    },
  });
  let game = fs.readFileSync(path.join(root, "game.js"), "utf8");
  if (game.split(expectedGameEntry).length !== 2) {
    throw new Error("小游戏启动代码已变更，请检查线上识别配置的插入位置");
  }
  const startup = [
    expectedGameEntry,
    "  OPTIONS.scan = " + JSON.stringify(scan) + ";",
  ];
  if (scan.backend === "cloud") {
    startup.push(
      "  var releaseWx = getWx();",
      '  if (releaseWx && releaseWx.cloud && typeof releaseWx.cloud.init === "function") {',
      "    releaseWx.cloud.init({ env: OPTIONS.scan.cloudEnv });",
      "  }",
    );
  }
  game = game.replace(expectedGameEntry, () => startup.join("\n"));
  const entry = path.join(projectPath, "game.js");
  fs.writeFileSync(entry, game);
  const check = spawnSync(process.execPath, ["--check", entry], { encoding: "utf8" });
  if (check.error) throw check.error;
  if (check.status !== 0) throw new Error("打包后的 game.js 语法检查失败\n" + check.stderr);
}

function readPrivateKeyPath(env) {
  const filename = `private.${APP_ID}.key`;
  const projectKey = path.join(root, ".wechat-local", filename);
  const defaultKey = fs.existsSync(projectKey) ? projectKey : path.join(os.homedir(), ".secrets", filename);
  const file = path.resolve(env.BAOS_WECHAT_UPLOAD_KEY || defaultKey);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile() || fs.statSync(file).size === 0) {
    throw new Error("缺少《宝的梦》的代码上传密钥文件，请设置 BAOS_WECHAT_UPLOAD_KEY 为其本机路径");
  }
  return file;
}

async function main([action = "check", releaseVersion = version, description = "宝的梦真机内测"]) {
  if (!["check", "preview", "upload"].includes(action)) {
    throw new Error("用法：node scripts/release.cjs check|preview|upload [版本号] [版本备注]");
  }
  if (!/^\d+\.\d+\.\d+$/.test(releaseVersion)) throw new Error("版本号应为 x.y.z");
  const robot = Number(process.env.BAOS_WECHAT_CI_ROBOT || 1);
  if (!Number.isInteger(robot) || robot < 1 || robot > 30) throw new Error("机器人编号应为 1 至 30");
  const scan = readScanConfig(process.env);
  const privateKeyPath = action === "check" ? undefined : readPrivateKeyPath(process.env);
  const temporaryRoot = fs.realpathSync(os.tmpdir());
  const projectPath = fs.mkdtempSync(path.join(temporaryRoot, "baos-wechat-"));
  try {
    buildProject(projectPath, scan);
    console.log(`打包检查通过。小游戏 ${APP_ID}，版本 ${releaseVersion}，后端 ${scan.backend}`);
    if (action === "check") return;

    // WSL may advertise IPv6 without an IPv6 route. Limit this to the CI process.
    if (os.release().toLowerCase().includes("microsoft")) {
      require("node:dns").setDefaultResultOrder("ipv4first");
      if (net.setDefaultAutoSelectFamily) net.setDefaultAutoSelectFamily(false);
    }
    const ci = require("miniprogram-ci");
    const project = new ci.Project({ appid: APP_ID, type: "miniGame", projectPath, privateKeyPath });
    const options = { project, version: releaseVersion, desc: description, robot };
    if (action === "preview") {
      fs.mkdirSync(outputDir, { recursive: true });
      const codePath = path.join(outputDir, `preview-${Date.now()}.jpg`);
      await ci.preview({ ...options, qrcodeFormat: "image", qrcodeOutputDest: codePath });
      if (fs.statSync(codePath).size === 0) throw new Error("微信未返回有效的预览码");
      console.log(`预览码 ${codePath}`);
      return;
    }
    await ci.upload(options);
    console.log(`开发版 ${releaseVersion} 已上传到机器人 ${robot}。请在微信公众平台版本管理中选为体验版。`);
  } finally {
    if (path.dirname(projectPath) === temporaryRoot && path.basename(projectPath).startsWith("baos-wechat-")) {
      fs.rmSync(projectPath, { recursive: true, force: true });
    }
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => {
  // SDK 2.1.31 may leave its compiler worker running even after upload settles.
  // Give stdout/stderr time to drain, without delaying normal process exit.
  setTimeout(() => process.exit(process.exitCode || 0), 1000).unref();
});
