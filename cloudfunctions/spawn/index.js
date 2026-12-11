/**
 * 占位：抽怪应在服务端完成，防止篡改稀有度。
 * 浏览器 MVP 暂在客户端 game/src/logic/spawn.ts 实现同规则，便于验收。
 */
exports.main = async (event) => {
  return {
    todo: true,
    message: "Deploy with creature table + rarity weights; see docs/05-技术方案.md",
    input: event,
  };
};
