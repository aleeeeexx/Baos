# 微信云函数

正式环境把视觉模型 API Key、抽怪与收录都放在云函数里，**不要写进客户端**。

## AI 选角

浏览器与小游戏的本地 HTTP 请求通过 `X-Baos-Recent` 传 JSON 数组，云函数调用把 `recentIds` 和图片参数放在同一层。首次传空数组，后续最多带五次相遇的角色 ID，最新在前。旧客户端省略该字段时仅识别环境。

部署时先更新完整的 `scan/` 目录，包含 [候选名册](scan/roster.json) 和 [选角校验](scan/selection.js)，再更新小游戏。新协议返回原环境信息和 `creatureId`、`reason`。明确无匹配时 ID 为 JSON null。画面可辨认时给出环境名且不扣次，无法辨认时返回“无法判断”并扣一次。缺失选角字段、选择限定角色或未满足机车虾的配送员条件时返回错误。详见[分阶段验收](../docs/13-AI选角实施与验收.md)。

## scan 微信体验版

当服务端设置 `SCAN_DIRECT_APPID`、发版脚本设置 `BAOS_WECHAT_DIRECT_PHOTO=1` 时，客户端将最长边 1024 像素、大小不超过 720 KiB 的压缩照片编码到 `{ photo, recentIds }` 直接调用 `scan`，无需创建存储桶。服务端只接受匹配 AppID 且带微信 OPENID 的请求，忽略请求中自报的身份。每个运行实例对同一 OPENID 设 3 秒间隔，不能代替全局配额。照片不写入应用云存储，识别时会发送给已配置的视觉模型供应商。不要开启请求体日志。

使用事件云函数、Node.js 20.19、入口 `index.main`、256 MB 内存、32 秒超时。在独立部署目录从锁文件 `npm ci --ignore-scripts` 后连同依赖上传。体验环境使用 `SCAN_PROVIDER=qwen`、`SCAN_MODEL=qwen3.7-flash`、`SCAN_MODEL_TIMEOUT_MS=24000`，在云函数环境变量中配置 `DASHSCOPE_API_KEY`。回退时同时设置 `SCAN_PROVIDER=zhipu` 和 `SCAN_MODEL=glm-4.6v-flashx`，并保留云端的 `ZHIPU_API_KEY`。没有微信上下文的 CLI 调用预期返回 `403 wechat_required`。用真机测试拍照成功、失败不扣次数以及重试。

### 好友寻宝

只接入上述微信直传模式，使用当前云环境的 PostgreSQL。首次部署时先确认 `public.friend_hunts` 尚不存在，在目标 PostgreSQL 执行一次 [friend-hunts.sql](friend-hunts.sql)。脚本会在同一事务内建表、创建索引、启用行级安全并收紧权限。`anon`、`authenticated` 无直接读写权限，只有云函数使用的 `service_role` 获得查询、插入和更新权限。已有表的环境先核对结构，无需重复执行建表脚本。

确认数据库权限后，在独立目录按锁文件安装生产依赖，把完整的 `scan/` 连同依赖更新到现有事件云函数，最后上传小游戏。`wx-server-sdk` 校验 AppID 并取得微信身份，`@cloudbase/node-sdk` 从事件云函数所在环境初始化 `rdb()`。沿用事件函数运行身份和模型配置，无需新增密钥、公开 HTTP 接口或额外的模型调用。数据库不可用时好友页可重试，普通扫描仍可用。

| 请求 | 行为 |
| --- | --- |
| `{ friendAction: "host" }` | 根据微信上下文派生发起人专属邀请编号。重复进入、再次分享或跨日均可继续使用同一编号。 |
| `{ friendAction: "check", friendCode }` | 排除本人、无效邀请，按发起人、参与者和服务端北京时间日期去重，返回能否参与。 |
| `{ friendAction: "balance" }` | 只返回当前账号当天未使用的好友奖励。发起人获得的次数不限，北京时间零点清零。 |
| `{ photo, recentIds, friendCode?, useFriendScan? }` | 云函数收到扫描请求时确定北京日期。使用好友奖励时先查当天余额。同一实例遇到间隔不足 3 秒的第二次好友奖励扫描，最多等待一个 3 秒时段。模型返回后只生成结算凭据，尚未发奖或扣次。 |
| `{ friendAction: "confirm", spendId }` | 使用免费或广告次数参加寻宝时，客户端收到并验证宝贝后确认。只按凭据中绑定的当日参与记录发奖。 |
| `{ friendAction: "spend", credit, spendId }` | 使用好友次数时，先按凭据扣次，有有效邀请且遇见宝贝时再发奖。返回最新余额。另一设备已经用掉选定奖励时，自动改用同一账号当天的其他可用奖励。 |

PostgreSQL 表 `public.friend_hunts` 有三类记录。

- `invite` 是长期有效的邀请。
- 每位参与者每天对同一邀请只产生一条参与记录。主键 `id` 是发起人编号、参与者微信身份和北京日期的摘要，另存发起人编号 `owner` 和日期 `day`。状态从 `opened` 变为 `earned` 时记录发奖凭据编号 `granted_by`，从 `earned` 变为 `spent` 时记录消费凭据编号 `spend_id`。
- `receipt` 是云端生成的结算凭据。随机编号绑定扫描人、扫描日期、受邀参与记录和要扣的奖励。多设备发生冲突时，只有确认其他凭据已消费原奖励后才允许有条件地更新所选奖励。重试同一凭据不会重复扣次或发奖。若确认时已过零点，保留游戏中的识别结果，不动新一天的次数或邀请进度。

客户端在识别返回前取消，不提交凭据。确认回包丢失时只重试原凭据，不重传照片。连续两次未收到确认时先展示识别结果，本地暂存当天未确认的编号、操作和日期，下次同步时自动补交。确认成功或跨日后清除。云端不保存照片或明文 OPENID。余额查询使用 `(owner, day, state)` 联合索引。`spend_id` 和 `granted_by` 各有一个非空值唯一索引。每日重置无需定时删除历史记录。原有免费次数和广告次数仍在本地记账，不能用作云端成本上限。

本地验证运行 `node --test minigame/tests/friend-hunt.test.mjs`。上线前用至少三个微信账号验证多人同时完成、连续打开不同邀请、识别中返回、断网恢复、跨零点和同账号双设备扣次。真机还需核对分享传参、数据库权限和微信平台审核要求。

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
