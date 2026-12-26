import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

/**
 * 寫作教練本機驗收預覽。只給 tests/ai-teaching/acceptance/ 使用，不參與正式 build。
 *
 *   npm run coach:preview                       # 開發模式 http://127.0.0.1:5313
 *   npx vite build --config vite.writing-coach-acceptance.config.ts --outDir <資料夾>   # 打包成單一靜態頁
 */
const r = (p: string) => path.resolve(__dirname, p);

export default defineConfig({
  root: r("./tests/ai-teaching/acceptance"),
  base: "./",
  server: { host: "127.0.0.1", port: 5313 },
  preview: { host: "127.0.0.1", port: 5313 },
  plugins: [react()],
  resolve: { alias: [{ find: "@", replacement: r("./src") }] },
  build: { outDir: r("./dist-acceptance"), emptyOutDir: true },
});
