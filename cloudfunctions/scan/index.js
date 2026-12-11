/**
 * 占位云函数：真实部署前不要使用。
 * API Key 只能放在云开发环境变量，例如 VL_API_KEY。
 */
const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { fileID, mockScene } = event || {};
  // 开发回退：允许云函数侧也 mock，便于联调
  if (process.env.SCAN_MODE === "mock" || mockScene) {
    return {
      scene: mockScene || "office",
      confidence: 0.9,
      objects: [],
      mock: true,
    };
  }

  if (!process.env.VL_API_KEY) {
    return {
      error: "VL_API_KEY missing",
      scene: "unknown",
      confidence: 0,
      objects: [],
    };
  }

  // TODO: 下载 fileID → 调视觉模型 → 删图
  void fileID;
  void cloud;
  return { scene: "unknown", confidence: 0, objects: [], todo: true };
};
