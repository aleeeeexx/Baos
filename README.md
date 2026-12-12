# 宝的梦

一款在现实环境里捕捉“梗怪”的微信小游戏。玩家点一下“扫描”，AI 看一眼当前环境（地铁、办公室、家、马路……），根据场景刷出不同的原创梗怪，捕捉后收进百宝册。每周上新一批动物。

> 玩法借鉴现实捕捉类游戏，但名称、形象、道具和收集册样式全部原创，不使用“宝可梦”相关的名称和素材。
> 浏览器版和微信小游戏使用第 15 版彩色涂鸦美术。收集展示的是**角色形象本身**（参考现实捕捉收集），不是卡牌框；「百宝册」名称保留。

## 现在能玩什么（MVP）

主流程已在浏览器可玩：

**首页 → 扫描（拍照 / 选照片，真实识别）→ 识别中 → 刷怪 → 时机判定捕捉 → 成功收录 / 逃走 → 百宝册**

| 路径 | 说明 |
| --- | --- |
| [`game/`](game/) | Vite + TypeScript 浏览器可玩版（本机验收用） |
| [`cloudfunctions/`](cloudfunctions/) | 微信云函数骨架（scan/spawn 占位，Key 不进客户端） |
| [`minigame/`](minigame/) | 微信小游戏工程（原生 Canvas）。用微信开发者工具打开的方法见 [`minigame/README.md`](minigame/README.md) |
| [`cocos-skeleton/`](cocos-skeleton/) | 如何迁到 Cocos Creator / 微信小游戏的说明 |
| [`docs/`](docs/) | 策划、PRD、技术方案、线框图 |

### 本地预览

```bash
cd game
npm install
npm run dev
# 浏览器打开 http://127.0.0.1:5173/
```

#### 真实拍照识别（本地）

扫描已从模拟识别改为**真实拍照识别**：扫描页只有「拍照」和「从相册选一张」，没有场景按钮，也不能手动选场景。照片在浏览器里压缩到长边 1024 后发给本地后端 `POST /api/scan`，后端调用开发测试模型**智谱 GLM-4.6V-FlashX**（`glm-4.6v-flashx`，收费模型；之前试用的免费版 GLM-4.6V-Flash 经常返回 429 / 1305「访问量过大」，已弃用），校验返回结果只接受固定场景（`subway` / `office` / `home` / `street` / `unknown`），再按场景刷怪。

- 后端是 Vite 开发 / 预览服务器的中间件（[`game/server/scan-api.mjs`](game/server/scan-api.mjs)），`npm run dev` 或 `npm run build && npm run preview` 都会带上它。
- **API Key 只在后端读取**，顺序为：环境变量 `ZHIPU_API_KEY` → 仓库外文件 `ZHIPU_API_KEY_FILE`（默认 `~/.secrets/zhipu_api_key`）。不要把 Key 写进仓库或前端代码。

```bash
cd game
npm install
# 方式一：环境变量
ZHIPU_API_KEY=你的智谱Key npm run dev
# 方式二：Key 放在仓库外文件（默认 ~/.secrets/zhipu_api_key，权限建议 600）
npm run dev
# 浏览器打开 http://127.0.0.1:5173/
# 检查后端是否读到 Key：curl http://127.0.0.1:5173/api/scan/health
```

- 识别结果不需要玩家确认，AI 认定什么就是什么。返回 `unknown` 时提示重新拍一张。
- 网络失败、超时、模型繁忙 / 限流或模型输出不合法时，提示重试，**不扣扫描次数**；识别成功（包括 `unknown`）后才扣 1 次。
- 照片只在内存中处理，识别完成后不保存；照片里有人脸时只判断周围环境，不做人脸分析。
- 默认模型是 `glm-4.6v-flashx`。要换模型可用环境变量 `ZHIPU_MODEL`（例如 `ZHIPU_MODEL=glm-4.6v-flashx npm run dev`），另有 `ZHIPU_API_URL`、`SCAN_MODEL_TIMEOUT_MS`（默认 30000）。模型繁忙 / 限流（429）时页面提示识别服务忙、请重试，不扣次数。
- 后端成功响应里附带 `usage`（token 用量），服务端日志 `[scan]` 也会记录场景、token 用量和耗时，便于估算费用；不记录照片和 Key。
- 正式上线时识别应放在微信云函数里调用（正式模型已定为通义 qwen3-vl-flash），API Key 只放云开发环境变量；本地中间件只用于开发测试。

### 微信小游戏

`minigame/` 是可以导入微信开发者工具的小游戏工程。打开方法、需要你在自己电脑上完成的步骤，以及尚未验证的事项，见 [`minigame/README.md`](minigame/README.md)。目前还没有在微信开发者工具或真机上运行过。

### Cocos

本构建环境没有 Cocos Creator 编辑器。请在本机用 Cocos 新建微信小游戏工程，复用 `game/src/data` 与 `game/src/logic`，详见 [`cocos-skeleton/README.md`](cocos-skeleton/README.md)。

## 文档目录

| 文档 | 内容 | 状态 |
| --- | --- | --- |
| [docs/00-立项一页纸.md](docs/00-立项一页纸.md) | 定位、卖点、平台、第一版范围 | 初稿 |
| [docs/01-游戏策划稿.md](docs/01-游戏策划稿.md) | 核心玩法、场景刷怪、稀有度、捕捉、百宝册、每周上新、广告 | 初稿 |
| [docs/02-内容设定表.md](docs/02-内容设定表.md) | 每个梗怪的形象、场景、稀有度、文案、审核风险 | 初稿 |
| [docs/03-合规与资质清单.md](docs/03-合规与资质清单.md) | 软著、备案、隐私、名称避雷、个人主体限制 | 初稿 |
| [docs/04-产品需求文档PRD.md](docs/04-产品需求文档PRD.md) | 第一版功能清单、页面流程、异常处理、验收标准 | 初稿 |
| [docs/05-技术方案.md](docs/05-技术方案.md) | 引擎、后端、视觉模型、成本、数据、分享实现 | 初稿 |
| [docs/06-界面线框图.md](docs/06-界面线框图.md) | 13 个页面的低保真线框图和页面说明 | 初稿 |

## 彩色涂鸦美术

`game/public/doodle/` 收录 21 只宝贝与手绘界面素材。角色图按 `<角色 id>.jpg` 命名，白纸底，完整展示。
替换素材后在项目根目录运行 `node minigame/tools/sync-doodles.mjs --silhouettes`，生成百宝册未收录剪影并同步微信小游戏内嵌资源。该命令使用浏览器版的 Puppeteer 和本地 Chromium，可用 `CHROME_PATH` 指定浏览器路径。
两端样式分别在 `game/src/styles.css` 和 `minigame/src/doodle.js`，微信分享图也使用这套画笔和配色。

## 完整开发流程

1. **立项定位**：一页纸说清楚做什么、给谁玩、在哪个平台。
2. **游戏策划稿**：玩法、内容、规则。
3. **玩法原型验证**：用几十张真实照片测试 AI 能不能稳定判断场景。（2026-12-10 用户已自行测试，可行）
4. **产品需求文档（PRD）**：把策划拆成功能、页面和验收标准。
5. **美术与交互**：界面线框图、美术风格、角色设定。
6. **技术方案**：引擎、后端、视觉模型、成本、数据存储。
7. **开发第一版（MVP）**：只做“扫描 → 识别 → 刷怪 → 捕捉 → 收进百宝册”。← **进行中（浏览器可玩）**
8. **测试调优**：识别准确率、捕捉手感、机型兼容。
9. **资质与上线**：软著、自审自查报告、适龄提示、小游戏备案、版本审核。
10. **上线运营**：每周上新、分享裂变，累计访客超过 500 后开通广告。
