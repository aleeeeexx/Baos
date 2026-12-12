# 小游戏 Phase 4：拍照与识别

## 流程

扫描页「拍照」/「从相册选一张」
→ `wx.chooseMedia`（不支持时退回 `wx.chooseImage`）；取消则留在扫描页
→ 压缩：长边 > 1024 时按比例缩小到长边 1024；长边 ≤ 1024 时保持原图，不放大
→ 识别交给后端（客户端不保存模型 Key）
→ 按 Phase 2 的 `handleRecognizeOutcome` 决定扣次数和去向：
  成功 → 相遇（扣 1 次）；`unknown` → 重拍（扣 1 次）；网络失败 / 超时 / 模型繁忙 / 其它错误 → 识别失败页（不扣次数）。

## 后端

| 模式 | 做法 | 状态 |
| --- | --- | --- |
| `local`（开发默认） | `wx.request` POST 压缩后的图片二进制到 `http://127.0.0.1:5173/api/scan`（`cd game && npm run dev`） | 本地可用 |
| `cloud`（正式） | `wx.cloud.uploadFile` → `wx.cloud.callFunction({ name: "scan" })`，云函数识别后删除照片 | 代码已写，**未部署到微信云开发** |

切换：启动前设置 `globalThis.__BAOS_OPTIONS__ = { scan: { backend: "cloud", cloudEnv: "..." } }`，或本地模式改 `endpoint`。

开发者工具里访问本地后端需要关闭域名校验（`project.config.json` 已设 `urlCheck: false`）。真机上 `127.0.0.1` 指向手机本身，需要改成开发电脑地址并配置合法域名。

`game.json` 的 `networkTimeout.request` 从 10000 改为 35000，与浏览器版客户端等待上限一致。

## 测试

```bash
node --test minigame/tests/phase4.test.mjs   # 压缩、取图、云函数输入输出规则、客户端调用、Key 检查
node minigame/tools/verify-phase4.mjs        # 模拟微信环境走通拍照识别流程，截图 phase4-*.png
```

两者都使用模拟的模型响应，不调用真实模型。

## 未实测

- 未部署到微信云开发。
- 未在微信开发者工具或真机中实测拍照、相册、压缩和网络请求。
