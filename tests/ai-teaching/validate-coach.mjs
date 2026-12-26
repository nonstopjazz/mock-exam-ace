/**
 * 寫作教練（M1，接 RPC 的正式頁）冒煙測試
 *
 *   EXPORT_DIR=/某資料夾 bash supabase/tests/run-expression-upgrade.sh   # 先從本機 PostgreSQL 匯出真實 RPC 輸出
 *   npx vite --config vite.ai-teaching.config.ts &
 *   node tests/ai-teaching/validate-coach.mjs /某資料夾 [截圖輸出資料夾]
 *
 * 攔截瀏覽器對 Supabase 的請求：RPC 回傳匯出的 JSON，其他一律空值。不連任何真實環境。
 */
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const DATA = process.argv[2];
const OUT = process.argv[3] || "docs/ai-teaching/screenshots";
if (!DATA) { console.error("用法：validate-coach.mjs <RPC 匯出資料夾> [截圖資料夾]"); process.exit(2); }
const json = (f) => readFileSync(`${DATA}/${f}`, "utf8");
const RPC = {
  writing_expression_admin_list: json("admin_list.json"),
  writing_expression_admin_get: json("admin.json"),
  writing_expression_student_list: json("student_list.json"),
  writing_expression_student_get: json("student.json"),
  writing_expression_student_bank: json("bank.json"),
};
const essayId = JSON.parse(json("admin.json")).essay_id;
const BASE = "http://127.0.0.1:5312/preview.html?page=coach&path=";
let failed = 0;
const check = (name, cond) => { console.log(`  ${cond ? "✓" : "✗"} ${name}`); if (!cond) failed += 1; };
const calls = [];

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
async function open(path, viewport = { width: 1280, height: 900 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/supabase\.co\//, (route) => {
    const m = route.request().url().match(/\/rest\/v1\/rpc\/([a-z_]+)/);
    if (m) calls.push(m[1]);
    const body = m && RPC[m[1]] !== undefined ? RPC[m[1]] : m ? "{}" : "[]";
    return route.fulfill({ status: 200, contentType: "application/json", body });
  });
  await page.goto(BASE + encodeURIComponent(path));
  return { page, errors };
}

// 老師：清單 → 單篇
{
  const { page, errors } = await open("/admin/writing-coach");
  await page.getByText("Smartphones at School").first().waitFor();
  check("老師清單列出教材與推薦數", await page.getByText(/推薦 3 項/).first().isVisible());
  await page.screenshot({ path: `${OUT}/11-coach-admin-list.png` });
  await page.getByText("Smartphones at School").first().click();
  await page.getByText("教師推薦", { exact: true }).waitFor();
  check("單篇：教師推薦區與學習單位都出現", await page.getByText("可遷移的學習單位").isVisible());
  check("單篇：擋發布旗標顯示", await page.getByText("原文沒有的專有名詞").first().isVisible());
  check("單篇：接 RPC 的版本沒有「一鍵挑選」", (await page.getByRole("button", { name: "一鍵挑選建議版本" }).count()) === 0);
  await page.screenshot({ path: `${OUT}/12-coach-admin-review.png` });
  check(`老師頁沒有錯誤${errors.length ? "：" + errors[0] : ""}`, errors.length === 0);
}
// 學生：清單 → 單篇 → 收藏
{
  const { page, errors } = await open(`/learn/student/writing-coach/${essayId}`);
  await page.getByRole("heading", { name: "老師推薦的學習清單" }).waitFor();
  check("學生看到學習清單", true);
  check("學生頁沒有老師專用內容", (await page.getByText("原文沒有的專有名詞").count()) === 0 && (await page.getByText("AI 給老師的整體觀察").count()) === 0);
  await page.getByRole("button", { name: "收藏到寫作筆記" }).first().click();
  await page.waitForTimeout(300);
  check("收藏呼叫 student_save", calls.includes("writing_expression_student_save"));
  await page.screenshot({ path: `${OUT}/13-coach-student.png` });
  check(`學生頁沒有錯誤${errors.length ? "：" + errors[0] : ""}`, errors.length === 0);
}
{
  const { page, errors } = await open("/learn/student/writing-coach", { width: 390, height: 844 });
  await page.getByText("Smartphones at School").first().waitFor();
  await page.getByRole("tab", { name: /我的寫作筆記/ }).click();
  check("學生筆記顯示收藏（含推薦標記）", await page.getByText("來源作文：").first().isVisible());
  check("手機寬度沒有水平捲動", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await page.screenshot({ path: `${OUT}/14-coach-student-notebook-mobile.png` });
  check(`筆記頁沒有錯誤${errors.length ? "：" + errors[0] : ""}`, errors.length === 0);
}
check("沒有呼叫任何 writing_expression_* 以外的 RPC（除了登入相關）", calls.every((c) => c.startsWith("writing_expression_") || c === "is_admin" || c === "learn_feature_enabled"));
await browser.close();
console.log(failed ? `\n${failed} 項失敗` : "\n全部通過");
process.exit(failed ? 1 : 0);
