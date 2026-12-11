# Cocos Creator 工程说明（骨架）

本机当前**没有** Cocos Creator 编辑器，因此第一版可玩原型放在 `../game`（Vite + TypeScript），用浏览器验收主流程。

## 推荐迁移步骤

1. 本机安装 [Cocos Creator 3.8+](https://www.cocos.com/creator-download)。
2. 新建 **微信小游戏** 2D 项目，TypeScript。
3. 把 `game/src/data` 与 `game/src/logic` 拷入 Cocos 的 `assets/scripts/`（这两块不依赖 DOM，可直接复用）。
4. 用 Cocos UI 按 `docs/06-界面线框图.md` 搭页面，事件里调用同一套 `spawnCreature` / `catchZoneRatio` / 云函数。
5. 构建微信小游戏 → 用微信开发者工具打开构建目录。
6. 角色图放云存储远程加载，控制主包 < 4MB。

## 为什么先做浏览器版

- 无编辑器无法在此环境编译 Cocos 工程。
- 浏览器版已实现：首页 → 模拟扫描 → 识别 → 刷怪 → 时机捕捉 → 收录 → 百宝册。
- 玩法数值与内容表与文档一致，后续换皮与迁 Cocos 时逻辑可保留。
