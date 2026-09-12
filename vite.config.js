import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // SEAM:assets —— 植物 glTF（models/*.glb）与可能的 HDR 环境贴图按静态资源打包（import.meta.glob ?url）
  assetsInclude: ["**/*.glb", "**/*.hdr"],
  build: {
    chunkSizeWarningLimit: 1400
  },
  server: {
    port: 5173,
    proxy: {
      "/api": process.env.VITE_API_PROXY || "http://127.0.0.1:8791",
      "/uploads": process.env.VITE_API_PROXY || "http://127.0.0.1:8791"
    }
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.js",
    // 并行 agent 的 worktree（.claude/worktrees/*）也带着整套测试，不能被主仓库的 vitest 收进来
    exclude: ["**/node_modules/**", "**/dist/**", "**/.claude/**"]
  }
});
