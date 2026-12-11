# 微信云函数（骨架）

正式环境把视觉模型 API Key、抽怪与收录都放在云函数里，**不要写进客户端**。

当前仓库里的浏览器 MVP 用本地 mock 识别 + localStorage 百宝册验收主流程。

## 计划中的函数

| 函数 | 作用 |
| --- | --- |
| `scan` | 接收压缩照片 → 调视觉模型 → 返回 scene/objects → 删除照片 |
| `spawn` | 按场景与稀有度权重抽怪，写入 encounters |
| `catch` | 校验 encounter，成功则写入 user_cards |
| `album` | 读取用户百宝册 |
| `dailyQuota` | 每日扫描 / 广告加次 |

## scan 伪代码

```js
// cloudfunctions/scan/index.js（未部署）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async (event) => {
  // 1. 从 event.fileID 取图
  // 2. 调用 qwen3-vl-flash / 测试用 GLM（Key 放云开发环境变量）
  // 3. 校验 JSON：scene in subway|office|home|street|unknown
  // 4. 删除云存储照片
  // 5. return { scene, confidence, objects }
}
```

没有密钥或未开通云开发时，客户端走 `game/src/logic/scan.ts` 的 `mock` 模式。
