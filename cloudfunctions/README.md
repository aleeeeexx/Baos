# 微信云函数

正式环境把视觉模型 API Key、抽怪与收录都放在云函数里，**不要写进客户端**。

## scan（Phase 4 已实现，尚未部署）

`scan/` 按本地识别后端 [`game/server/scan-api.mjs`](../game/server/scan-api.mjs) 的规则实现：

- 输入：`{ fileID }`（小游戏先用 `wx.cloud.uploadFile` 上传压缩后的照片）；本地联调可用 `{ imageBase64 }`。
- 场景只接受 `subway` / `office` / `home` / `street` / `unknown`；其它模型输出按失败处理（`bad_model_output`）。
- `objects` 只保留 `delivery_rider` / `delivery_bag` / `delivery_box`。
- 提示词与本地后端相同：只根据周围环境判断，忽略人脸，不做人脸分析。
- 照片识别后删除：无论成功或失败，都在 `finally` 中调用 `cloud.deleteFile` 删除 `fileID`；返回值 `deleted` 表示是否删除成功。
- 输出：成功 `{ statusCode: 200, scene, confidence, objects, elapsedMs, deleted }`；失败 `{ statusCode, error, message, deleted }`。失败时客户端提示重试，不扣扫描次数。缺少 Key 时返回 `no_key`，不会伪装成 `unknown`。
- 模型：正式模型为通义 `qwen3-vl-flash`；开发测试可用智谱 `glm-4.6v-flashx`。
  - `SCAN_PROVIDER=qwen|zhipu` 指定；未指定时，有 `VL_API_KEY` / `DASHSCOPE_API_KEY` 用通义，否则有 `ZHIPU_API_KEY` 用智谱。
  - 可选：`SCAN_MODEL`、`SCAN_MODEL_URL`、`SCAN_MODEL_TIMEOUT_MS`（默认 30000）。
- API Key 只放云开发环境变量。

文件：`scan/index.js`（云函数入口、下载和删除云存储照片）、`scan/core.js`（识别规则，与运行环境无关，可本地测试）。

本地测试：`node --test minigame/tests/phase4.test.mjs`（使用模拟的云存储和模拟的模型响应，不调用真实模型）。

**状态：未部署到微信云开发。** 当前开发环境没有云开发环境，也没有微信开发者工具。部署前需要：开通云开发、上传 `scan` 云函数并安装 `wx-server-sdk`、在云开发环境变量中配置 Key、在小游戏里 `wx.cloud.init`。

## 其它计划中的函数

| 函数 | 作用 | 状态 |
| --- | --- | --- |
| `spawn` | 按场景与稀有度权重抽怪，写入 encounters | 占位 |
| `catch` | 校验 encounter，成功则写入百宝册 | 未创建 |
| `album` | 读取用户百宝册 | 未创建 |
| `dailyQuota` | 每日扫描 / 广告加次 | 未创建 |

## 小游戏端如何调用识别

- 开发默认：小游戏用 `wx.request` 把压缩后的照片 POST 到本地识别后端 `http://127.0.0.1:5173/api/scan`（`cd game && npm run dev`）。Key 只在本地后端。
- 正式：设置 `__BAOS_OPTIONS__.scan = { backend: "cloud" }`，走云存储上传 + 云函数 `scan`（尚未部署）。

## Phase 5 收紧（尚未部署）

- `scan` 只处理小游戏上传到 `scan/` 目录、文件名形如 `<时间戳>-<随机数>.<扩展名>` 的 `fileID`（与客户端 `recognize.js` 生成的 `cloudPath` 一致）。其它 `fileID` 返回 `bad_request`，不下载也不删除，避免调用方借云函数删除任意云存储文件。
- `imageBase64` 默认关闭；仅本地联调时设置环境变量 `SCAN_ALLOW_BASE64=1` 才接受。正式部署不要设置它。
- `deleteFile` 只有返回的 `fileList` 中对应项 `status === 0` 才记为删除成功；没有 `fileList`、没有对应项、`status` 缺失或非 0 都记为 `deleted=false`。

部署时仍需做的限制（代码不能代替）：

1. 云存储权限：只允许用户上传到 `scan/` 目录，禁止客户端读取和删除；删除只由云函数执行。前缀校验只能限制目录，知道别人 `fileID` 的调用方仍可能让云函数删掉 `scan/` 下别人刚上传、尚未识别的照片，所以客户端不应有读取 `scan/` 的权限。
2. 给 `scan/` 目录配置生命周期清理（例如 1 天），兜底删除异常情况下残留的照片。
3. 给 `scan` 云函数配置频率限制 / 调用次数上限，防止刷模型调用。
4. 客户端超时后不再调用云函数；若上传在超时后才完成，由客户端 `wx.cloud.deleteFile` 删除。若客户端此时没有删除权限（按第 1 条配置），删除会失败，由第 2 条的生命周期清理兜底。
