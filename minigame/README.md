# 宝的梦 · 微信小游戏（minigame/）

这是从浏览器版 `game/` 迁移过来的微信小游戏工程，使用原生 Canvas，不依赖 Cocos Creator。迁移方案见 [`docs/07-小游戏迁移方案.md`](../docs/07-小游戏迁移方案.md)。

**当前状态**　照片寻宝 Phase 1–5 已通过。Phase 6 已在微信开发者工具用合成工位图完成一次真实模型联调，Android、iOS 真机和对照试玩待验。Phase 7 的可选物件位置已通过模拟测试和独立审核，默认关闭。Phase 8 的物件落点已接入，合成样图已验证。正式启用前需完成实拍和真机验收，默认仍使用随机安全落点。详见[验收记录](../docs/11-照片寻宝开发方案.md)。

## 工程结构

| 文件 | 说明 |
| --- | --- |
| `game.js` | 入口，包含各页面的界面和流程 |
| `game.json` | 小游戏配置（竖屏） |
| `project.config.json` | 开发者工具项目配置，`compileType: "game"`，使用《宝的梦》个人主体小游戏 AppID `wx78d53a3549d21036` |
| `src/data/` | 角色内容表、内嵌的彩色涂鸦图 |
| `src/logic/` | 抽怪、捕捉、百宝册、每日次数、存储适配（从 `game/src` 移植，规则一致） |
| `src/platform/` | 拍照 / 选图、压缩、识别调用、分享与好友寻宝 |
| `tests/`、`tools/` | 本地自动化测试和验证脚本（发布时可以不打包） |
| `../cloudfunctions/scan/` | 识别云函数，**尚未部署** |

## 好友寻宝

微信云开发直传版的首页和「晒一下」页都能打开「好友寻宝」。点「发给朋友」生成邀请。同一张邀请可以发给多位朋友，跨天仍然有效。从「晒一下」进入会带上宝贝名称和已导出的分享图，图片不可用时使用游戏标志。邀请不会附带照片。原有的「发给好友/群」、右上角转发、朋友圈和合影分享不参与加次。

朋友从邀请进入后可以选「自己玩」或「一起寻宝」。参加后使用自己的扫描次数，拍照或选图扫出任意宝贝即可完成，无需捕捉成功。只打开、自己点开、照片无匹配或识别失败均不加次。

每位朋友扫出宝贝，发起人当天多 1 次扫描，人数不限。同一好友对同一发起人每天只计一次。**未使用的好友奖励在北京时间每天零点清零。**

奖励在云端保存，回到首页或点「刷新进度」可同步余额。优先使用当日免费和已获得的广告次数，再用好友奖励。首页展示的可扫描总数已包含好友奖励。

连续打开不同好友的邀请时，以最近打开并确认参加的邀请为准。正在选图、识别或捕捉时，新邀请留到回首页后展示。识别结果返回前退出不会扣次或发奖。收到有效结果后短暂显示「正在确认次数…」，断网时保留识别结果，当日重连后再次同步时自动核对，照片不会重复发送。云端开始识别后跨过北京时间零点，本轮不会扣除新一天的次数或占用新一天的邀请奖励。

启用前见[PostgreSQL 建表和发布顺序](../cloudfunctions/README.md#好友寻宝)。浏览器、本地 HTTP 和旧版云存储模式没有微信直传身份校验，不展示该入口。

## 脚本上传线上体验版

脚本使用微信 `miniprogram-ci`。它会从当前小游戏工程生成临时包、设置线上识别配置、检查 AppID 并只打包运行文件。

1. 在微信公众平台选择《宝的梦》，在「开发管理 → 开发设置」找到代码上传密钥，默认放在项目下的 `minigame/.wechat-local/private.wx78d53a3549d21036.key`，此目录已被 Git 忽略且不会打包。也可以用 `BAOS_WECHAT_UPLOAD_KEY` 指定文件路径，或放到 `~/.secrets/private.wx78d53a3549d21036.key`。按微信后台提示配置上传机的公网 IP 白名单。
2. 《宝的梦》微信体验环境使用直传。进入 `minigame/` 后，在运行脚本的同一个 WSL 终端执行以下命令。

   ```sh
   export BAOS_WECHAT_CLOUD_ENV="$(node -p "require('../.cloudbase/project.json').envId")"
   export BAOS_WECHAT_DIRECT_PHOTO=1
   ```

   其他环境需要按后端类型配置。旧版云存储模式请取消设置 `BAOS_WECHAT_DIRECT_PHOTO`。设置 `BAOS_WECHAT_CLOUD_ENV` 为已部署 `scan` 的微信云环境 ID，或者设置 `BAOS_WECHAT_SCAN_URL` 为已添加到微信后台请求合法域名的 HTTPS 扫描接口完整地址。云函数部署见 [cloudfunctions/README.md](../cloudfunctions/README.md)。
3. 在 `minigame/` 运行 `npm install`，再执行 `npm run release:check`。本地预检查无需上传密钥，实际预览和上传均需要。
4. `npm run release:preview -- 0.1.3` 可生成开发预览码。要给体验成员扫码，执行 `npm run release:upload -- 0.1.3 "好友寻宝体验"`，然后在微信后台「版本管理」找到上传的开发版，设为体验版并获取二维码。

默认上传机器人为 1，可通过 `BAOS_WECHAT_CI_ROBOT` 指定另一编号。如果该机器人已有开发版，先核对是否会更新正在使用的体验版。

## 用微信开发者工具打开（需要在你自己的电脑上做）

1. 在 Windows 或 macOS 上安装微信开发者工具（没有 Linux 版）。
2. 把整个仓库放到这台电脑上。
3. 打开微信开发者工具，选择「小游戏」，点「导入项目」：
   - 目录选择仓库里的 **`minigame/`** 文件夹（不是仓库根目录，也不是 `game/`）。
   - AppID 填 `wx78d53a3549d21036`，使用已获该小游戏开发权限的微信账号登录。
   - 后端服务选「不使用云服务」（开发默认走本地识别后端）。
4. 打开后，开发者工具会编译并在模拟器里运行 `game.js`，应该看到首页「宝 的 梦」。

## 识别服务

- **开发默认（`local`）**：照片压缩后 POST 到 `http://127.0.0.1:5173/api/scan`。需要先在电脑上启动浏览器版后端：`cd game && npm install && npm run dev`。开发者工具里访问本地地址，需要关闭域名校验（`project.config.json` 已设 `urlCheck: false`）。
- **真机预览**：手机上的 `127.0.0.1` 指手机本身，要把地址改成开发电脑的局域网地址，见 `README-phase4.md`。
- **正式（`cloud`）**：上传到云存储，再调用云函数 `scan`。需要先部署云开发，见 [`../cloudfunctions/README.md`](../cloudfunctions/README.md)。
- API Key 只放在后端或云开发环境变量里，不写进小游戏客户端，也不要写进仓库。

## 必须由你在自己的电脑上完成的步骤

1. 安装微信开发者工具，按上面的方法导入 `minigame/`。
2. 在模拟器里走一遍主流程和失败路径，确认界面、触摸和动画正常。
3. 用开发者工具的「预览」生成二维码，在真机上测试拍照、相册选图、存储和前后台切换。
4. 开通微信云开发，部署 `cloudfunctions/scan`，配置模型 Key 的环境变量和云存储权限，然后把识别切到 `cloud` 模式。
5. 开通流量主，在 `minigame/src/platform/ads.js` 的 `AD_UNIT_ID`（或启动前 `__BAOS_OPTIONS__.ads.adUnitId`）填入激励视频广告位 ID，再用开发者工具 / 真机验证广告能播。

## 本地自动化测试（在开发环境运行，用模拟的微信对象，不调用真实模型）

```bash
cd game && npm install && cd ..          # 测试脚本用到 game/ 里的依赖（puppeteer-core、esbuild）
node minigame/tools/verify-phase1.mjs
node minigame/tests/phase2.test.mjs
node minigame/tools/verify-phase3.mjs
node --test minigame/tests/phase4.test.mjs
node minigame/tools/verify-phase4.mjs
node --test minigame/tests/phase5.test.mjs
node minigame/tools/verify-phase5.mjs
node --test minigame/tests/phase6.test.mjs
node minigame/tools/verify-phase6.mjs
node --test minigame/tests/share-ads.test.mjs   # 分享与激励视频（模拟 wx）
node --test minigame/tests/weekly.test.mjs      # 本周限定：北京时间周一 0 点切换、倒计时、入口展示
node minigame/tools/verify-weekly.mjs
cd game && npm run build                # 确认浏览器版仍可构建
```

截图默认输出到 `/workspace/baos-minigame-preview/`。

## 已知限制和说明

- 开发者工具已验证识别、点选、捕捉、合影临时文件导出和异常重试，输入图像由测试入口提供，使用内存存档；系统取图与保存仍需真机验证。
- 云函数 `scan` 没有部署到微信云开发。通义模型的请求格式没有真实调用过。
- 分享与激励视频已接入微信接口（`wx.shareAppMessage` / `wx.createRewardedVideoAd`），但**尚未在微信开发者工具或真机上验证**。广告位 ID 默认未配置，未配置时点击会提示不可用，不会假装看完。朋友圈只能通过右上角菜单分享，游戏内「晒一下」走转发好友/群。
- 本周限定（F10）：首页入口显示本周限定宝贝和到下周一 0 点（北京时间）的倒计时，点击进入「本周限定」页；每周一 0 点（北京时间）切换。没有云端配置，使用本地已有的限定宝贝（目前只有圣诞牛马）和 `src/logic/weekly.js` 里的本地排期；未排期的周按周序号在已有限定宝贝中轮换。只做展示，每周限定仍不进入普通扫描的候选，暂时无法通过扫描获得。尚未在微信开发者工具或真机上验证。测试：`node --test minigame/tests/weekly.test.mjs`、`node minigame/tools/verify-weekly.mjs`。
- 真实广告需要：已认证的小游戏 AppID、开通流量主、在后台创建激励视频广告位，并把广告位 ID 填进 `src/platform/ads.js` 的 `AD_UNIT_ID` 或 `__BAOS_OPTIONS__.ads.adUnitId`。
- 百宝册里未获得的宝贝显示各自的涂鸦剪影，收录后显示彩色原画并开放详情。
- 角色与界面素材源文件见 `game/public/doodle/`，在仓库根目录运行 `node minigame/tools/sync-doodles.mjs --silhouettes` 同步。
- 存储读取失败期间，本次运行的次数从 0 开始算，可能比当日剩余次数多用几次。读取恢复并合并后，已用次数可能超过当日上限；此时首页剩余显示 0，直接点扫描不会进入扫描页。但按钮此时是「看视频 +1 次（占位）」，按原有公式「剩余 = 5 + 广告加次 − 已用」计算：如果已用次数小于 5 + 广告加次上限（5 + 5 = 10），广告加次累计到 5 + 广告加次 > 已用次数后，剩余会重新大于 0，可以再扫描；已用次数达到 10 及以上时，广告加次用满也仍为 0。浏览器版 game/ 在已用次数超过上限时的行为相同。这里没有在读取失败期间禁止扫描，因为那样会让存储临时读不到时完全不能玩。
- 如果运行环境没有 `wx.getStorageSync` / `wx.setStorageSync`，会退回内存存储，并在顶部提示。这种情况下隐私同意和进度在关闭游戏后都会丢失，因为没有地方可以保存。
- 读取失败期间的新进度只保存在内存里。如果读取一直没有恢复就关闭游戏，这部分新进度会丢失，但原来保存的数据不会被覆盖。
