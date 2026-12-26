import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

/**
 * 只給 tests/ai-teaching/ 的原型預覽使用，不參與正式 build。
 *
 * 作文進階表達法原型頁本身不碰 Supabase，所以不需要任何 stub——
 * 這個 harness 只是讓人不登入、不需要管理員帳號也能打開它。
 *
 *   npx vite --config vite.ai-teaching.config.ts
 *   node tests/ai-teaching/validate.mjs        # 點過整個流程並截圖
 */
const r = (p: string) => path.resolve(__dirname, p);

export default defineConfig({
  root: r("./tests/ai-teaching"),
  server: { host: "127.0.0.1", port: 5312 },
  optimizeDeps: { entries: ["preview.html"] },
  plugins: [react()],
  resolve: { alias: [{ find: "@", replacement: r("./src") }] },
});
