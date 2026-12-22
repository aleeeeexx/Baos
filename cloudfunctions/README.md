# 微信云函数

正式环境把视觉模型 API Key、抽怪与收录都放在云函数里，**不要写进客户端**。

## AI 选角

浏览器与小游戏的本地 HTTP 请求通过 `X-Baos-Recent` 传 JSON 数组，云函数调用把 `recentIds` 和图片参数放在同一层。首次传空数组，后续最多带五次相遇的角色 ID，最新在前。旧客户端省略该字段时仅识别环境。

部署时先更新完整的 `scan/` 目录，包含 [候选名册](scan/roster.json) 和 [选角校验](scan/selection.js)，再更新小游戏。新协议返回原环境信息和 `creatureId`、`reason`。明确无匹配时 ID 为 JSON null。画面可辨认时给出环境名且不扣次，无法辨认时返回“无法判断”并扣一次。缺失选角字段、选择限定角色或未满足机车虾的配送员条件时返回错误。详见[分阶段验收](../docs/13-AI选角实施与验收.md)。

## scan 微信体验版

当服务端设置 `SCAN_DIRECT_APPID`、发版脚本设置 `BAOS_WECHAT_DIRECT_PHOTO=1` 时，客户端将最长边 1024 像素、大小不超过 720 KiB 的压缩照片编码到 `{ photo, recentIds }` 直接调用 `scan`，无需创建存储桶。服务端只接受匹配 AppID 且带微信 OPENID 的请求，忽略请求中自报的身份。每个运行实例对同一 OPENID 设 3 秒间隔，不能代替全局配额。照片不写入应用云存储，识别时会发送给已配置的视觉模型供应商。不要开启请求体日志。

使用事件云函数、Node.js 20.19、入口 `index.main`、256 MB 内存、32 秒超时。在独立部署目录从锁文件 `npm ci --ignore-scripts` 后连同依赖上传。体验环境使用 `SCAN_PROVIDER=qwen`、`SCAN_MODEL=qwen3.7-flash`、`SCAN_MODEL_TIMEOUT_MS=24000`，在云函数环境变量中配置 `DASHSCOPE_API_KEY`。回退时同时设置 `SCAN_PROVIDER=zhipu` 和 `SCAN_MODEL=glm-4.6v-flashx`，并保留云端的 `ZHIPU_API_KEY`。没有微信上下文的 CLI 调用预期返回 `403 wechat_required`。用真机测试拍照成功、失败不扣次数以及重试。

## scan 原有云存储模式（未设置 SCAN_DIRECT_APPID）

`scan/` 按本地识别后端 [`game/server/scan-api.mjs`](../game/server/scan-api.mjs) 的规则实现：

- 输入：`{ fileID, recentIds }`（小游戏先用 `wx.cloud.uploadFile` 上传压缩后的照片）；本地联调可用 `{ imageBase64 }`。
- 使用 `environment` 和 `tags` 描述环境，兼容旧 `scene` 值 `subway` / `office` / `home` / `street` / `unknown`。缺少有效环境和兼容场景时返回 `bad_model_output`。
- `objects` 只保留 `delivery_rider` / `delivery_bag` / `delivery_box`。
- 提示词与本地后端相同：只根据周围环境判断，忽略人脸，不做人脸分析。
- 照片识别后删除：无论成功或失败，都在 `finally` 中调用 `cloud.deleteFile` 删除 `fileID`；返回值 `deleted` 表示是否删除成功。
- 成功时返回 `{ statusCode: 200, environment, tags, objects, confidence, elapsedMs, deleted }`，可选附加 `anchors`。失败时返回 `{ statusCode, error, message, deleted }`。失败时客户端提示重试，不扣扫描次数。缺少 Key 时返回 `no_key`，不会伪装成 `unknown`。
- 模型：正式模型为通义 `qwen3-vl-flash`；开发测试可用智谱 `glm-4.6v-flashx`。
  - `SCAN_PROVIDER=qwen|zhipu` 指定；未指定时，有 `VL_API_KEY` / `DASHSCOPE_API_KEY` 用通义，否则有 `ZHIPU_API_KEY` 用智谱。
  - 可选：`SCAN_MODEL`、`SCAN_MODEL_URL`、`SCAN_MODEL_TIMEOUT_MS`（默认 30000）。
- 在 scan 云函数环境变量中设置 `SCAN_ANCHORS=1` 后，原请求额外询问键盘（`keyboard`）、地铁吊环（`strap`）、沙发（`sofa`）的位置。仅在存在有效条目时返回 `anchors`，字段约定见[开发方案](../docs/11-照片寻宝开发方案.md)。未配置或设为 `0` 时沿用原提示词和响应。
- API Key 只放云开发环境变量。

文件：`scan/index.js`（云函数入口、下载和删除云存储照片）、`scan/core.js`（识别规则）、`scan/anchors.js`（与本地后端共用的定位提示词扩展和校验）。

本地测试：`node --test minigame/tests/phase4.test.mjs minigame/tests/photo-anchors.test.mjs`（使用模拟的云存储和模拟的模型响应，不调用真实模型）。

部署前需要开通云开发、上传 `scan` 云函数并安装 `wx-server-sdk`、在云开发环境变量中配置 Key、在小游戏里 `wx.cloud.init`。

## 其它计划中的函数

| 函数 | 作用 | 状态 |
| --- | --- | --- |
| `spawn` | 历史占位，当前由 scan 一次完成识别与选角 | 占位 |
| `catch` | 校验 encounter，成功则写入百宝册 | 未创建 |
| `album` | 读取用户百宝册 | 未创建 |
| `dailyQuota` | 每日扫描 / 广告加次 | 未创建 |

## 小游戏端如何调用识别

- 开发默认：小游戏用 `wx.request` 把压缩后的照片 POST 到本地识别后端 `http://127.0.0.1:5173/api/scan`（`cd game && npm run dev`）。Key 只在本地后端。
- 正式：设置 `__BAOS_OPTIONS__.scan = { backend: "cloud" }`，走云存储上传 + 云函数 `scan`（云存储模式）。

## Phase 5 收紧（云存储模式）

- `scan` 只处理小游戏上传到 `scan/` 目录、文件名形如 `<时间戳>-<随机数>.<扩展名>` 的 `fileID`（与客户端 `recognize.js` 生成的 `cloudPath` 一致）。其它 `fileID` 返回 `bad_request`，不下载也不删除，避免调用方借云函数删除任意云存储文件。
- `imageBase64` 默认关闭；仅本地联调时设置环境变量 `SCAN_ALLOW_BASE64=1` 才接受。正式部署不要设置它。
- `deleteFile` 只有返回的 `fileList` 中对应项 `status === 0` 才记为删除成功；没有 `fileList`、没有对应项、`status` 缺失或非 0 都记为 `deleted=false`。

部署时仍需做的限制（代码不能代替）：

1. 云存储权限：只允许用户上传到 `scan/` 目录，禁止客户端读取和删除；删除只由云函数执行。前缀校验只能限制目录，知道别人 `fileID` 的调用方仍可能让云函数删掉 `scan/` 下别人刚上传、尚未识别的照片，所以客户端不应有读取 `scan/` 的权限。
2. 部署前给 `scan/` 目录配置生命周期清理（例如 1 天），并验证生效。云函数最多尝试删除 3 次，失败时记录不包含照片路径的告警并返回 `deleted: false`。客户端收到未确认清理的响应时尝试补删。删除失败不会重新识别或扣次。若客户端无删除权限或上传中断，仍需存储生命周期规则兜底。
3. 给 `scan` 云函数配置频率限制 / 调用次数上限，防止刷模型调用。
4. 客户端超时后不再调用云函数；若上传在超时后才完成，由客户端 `wx.cloud.deleteFile` 删除。若客户端此时没有删除权限（按第 1 条配置），删除会失败，由第 2 条的生命周期清理兜底。
