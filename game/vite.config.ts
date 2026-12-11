import { defineConfig } from "vite";
// @ts-expect-error 纯 JS 插件，无类型声明
import { scanApiPlugin } from "./server/scan-api.mjs";

export default defineConfig({
  base: "./",
  plugins: [scanApiPlugin()],
  server: { host: "127.0.0.1", port: 5173 },
  preview: { host: "127.0.0.1", port: 5173 },
});
