# 小游戏 Phase 5：存储、次数与占位能力收口

状态：实现完成，自测通过；**尚未经过独立测试和代码审核**。未提交、未推送。

## 存储（storage.js）

- 修复 Phase 2 记录的问题：wx 写入失败后，旧实现读取时先读 wx，可能读到旧值。现在写入失败（抛错，或写入后回读不一致）的 key 以内存中最近写入的值为准，同一次运行里扫描扣次、百宝册收录不会丢。
- 写入失败不再静默：存储对象提供 `getStatus()`；写入失败、读取失败、或环境没有 wx 存储接口而退回内存时，`degraded = true` 并带提示文案。界面在顶部显示提示条「本地存储写入失败：本次进度暂存在内存中，关闭游戏后可能丢失」。
- 存储恢复后，下一次写入成功时会把之前失败的 key 补写回 wx，全部补写成功后提示条消失。
- 如果写入一直失败，关闭游戏后这次进度仍会丢失；提示条已说明这一点。

## 次数与重新进入

- 百宝册和每日次数写入 wx 存储（`wx.setStorageSync`），重新进入游戏后仍在。
- 日期按北京时间计算，跨北京时间 0 点后每日次数重置，百宝册保留。回到前台（`wx.onShow`）时重新绘制，首页次数随之刷新。
- 次数上限与浏览器版 `game/src/logic/daily.ts` 一致：免费扫描 5 次、广告加次上限 5 次、免费再试 1 次、广告再试上限 3 次。测试直接从浏览器版源码读取这些常量进行对比。每日次数目前记在本地，正式版按文档应由云函数按 openid 记账。

## 分享与广告（后续已接入）

分享与激励视频已改为调用 `wx.shareAppMessage` / `wx.createRewardedVideoAd`（见 `src/platform/share.js`、`src/platform/ads.js`）。本周限定仍是占位。广告位 ID 需自行填写；未在微信开发者工具或真机验证。

## Phase 4 遗留问题

- 云模式客户端超时后：超时之后才完成的上传不再调用云函数，由客户端删除刚上传的照片；云函数调用在超时后才返回或失败时，客户端再删一次照片。
- 压缩过程加了超时（默认 15 秒），超时按「识别超时了」进入识别失败页，不扣次数。
- 云函数 `deleteFile` 返回结果没有 `fileList` 时不再算删除成功。
- Phase 3 验证的「重复收录」检查：仍通过真实抽怪和界面流程，只把随机源换成按首次收录角色反推的固定序列，保证再次抽到同一只；检查内容没有放宽。
- 云函数只处理 `scan/` 目录下符合上传命名的 fileID；`imageBase64` 默认关闭。部署时的其它限制见 `cloudfunctions/README.md`。

## 主包体积

`minigame/` 全部文件约 425 KB，不含 `tests/`、`tools/` 的运行文件约 260 KB，均小于 4MB。角色占位图以 base64 内嵌在 `src/data/images.js`（约 160 KB），没有超限，暂不需要远程加载。

## 测试

```bash
node --test minigame/tests/phase5.test.mjs      # 存储写入失败、重新进入、跨北京日期、次数上限、压缩超时、云模式超时、云函数收紧
TZ=UTC node --test minigame/tests/phase5.test.mjs
node minigame/tools/verify-phase5.mjs           # 模拟微信环境走界面流程，截图 phase5-*.png
```

回归：`node minigame/tools/verify-phase1.mjs`、`node minigame/tests/phase2.test.mjs`、`node minigame/tools/verify-phase3.mjs`、`node --test minigame/tests/phase4.test.mjs`、`node minigame/tools/verify-phase4.mjs`。

## 未实测

- 未在微信开发者工具或真机上运行；wx 存储、`wx.onShow`、拍照、网络都是本地模拟。
- 未部署到微信云开发；云函数的 fileID 限制、删除结果判断只在模拟云存储上测试。
- 分享与激励视频已接接口，但未在微信开发者工具或真机验证；广告位 ID 默认未配置。
- 开发默认识别地址 `127.0.0.1` 在真机上指向手机本身，正式环境应切换到云函数模式。
