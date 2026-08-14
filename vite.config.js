import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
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
    setupFiles: "./src/test/setup.js"
  }
});
