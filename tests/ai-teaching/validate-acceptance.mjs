/**
 * 寫作教練本機驗收預覽 —— 用真的瀏覽器點過整個流程並截圖
 *
 *   npx vite --config vite.writing-coach-acceptance.config.ts &
 *   node tests/ai-teaching/validate-acceptance.mjs [截圖資料夾]
 *
 * 老師：審核 → 推薦 3 項（1 項必學）→ LINE 草稿 → 發布
 * 學生 A：看到教材 → 收藏 → 寫筆記 → 寫作筆記
 * 學生 B／未登入：看到未開放畫面與本機資料庫的實測拒絕訊息
 * 手機寬度：沒有水平捲動
 */
import { chromium } from "playwright";

const OUT = process.argv[2] || "docs/ai-teaching/acceptance/screenshots";
const URL = process.env.ACCEPT_URL || "http://127.0.0.1:5313/";
let failed = 0;
const check = (name, cond) => { console.log(`  ${cond ? "✓" : "✗"} ${name}`); if (!cond) failed += 1; };

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, permissions: ["clipboard-read", "clipboard-write"] });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(URL);
await page.getByText("寫作教練・本機驗收").waitFor();

// ── 老師 ──
console.log("■ 老師");
const rows = page.locator("button", { hasText: "推薦 0 項" });
check("教材清單列出 15 份草稿", (await rows.count()) === 15);
await page.screenshot({ path: `${OUT}/01-teacher-list.png` });
await page.getByRole("button", { name: /My Best Friend/ }).click();
await page.getByText("教師推薦", { exact: true }).waitFor();
check("打開審核頁：教師推薦、學習單位、發布區都出現", await page.getByText("發布給學生").isVisible());
const publishBtn = page.getByRole("button", { name: "確認並發布" });
check("還沒推薦時不能發布", await publishBtn.isDisabled());
const recBtns = page.getByRole("button", { name: "推薦給學生" });
for (let i = 0; i < 3; i++) { await recBtns.first().click(); await page.waitForTimeout(150); }
check("推薦 3 項", await page.getByText("已推薦 3 項").isVisible());
await page.screenshot({ path: `${OUT}/02-teacher-review.png`, fullPage: false });
await page.getByRole("button", { name: "產生 LINE 訊息草稿" }).click();
await page.getByText("LINE 訊息草稿", { exact: true }).waitFor();
const draft = await page.locator("[role=dialog] textarea, [role=dialog] pre").first().inputValue().catch(async () => page.locator("[role=dialog]").innerText());
check("LINE 草稿有內容、不含 email", draft.length > 100 && !draft.includes("@"));
check("草稿視窗註明系統不會傳送", await page.getByText("系統不會自動傳送").isVisible());
await page.screenshot({ path: `${OUT}/03-line-draft.png` });
await page.keyboard.press("Escape");
await page.locator("#teacher-note").fill("這次的作文進步很多！");
check("推薦後可以發布", await publishBtn.isEnabled());
await publishBtn.click();
await page.getByText("已發布，學生現在看得到了").waitFor();
check("發布成功", await page.getByRole("button", { name: "取消發布" }).isVisible());

// ── 學生 A ──
console.log("■ 學生 A（已授權）");
await page.getByRole("tab", { name: "學生 A（已授權）" }).click();
await page.getByRole("button", { name: /My Best Friend/ }).click();
await page.getByRole("heading", { name: "老師推薦的學習清單" }).waitFor();
check("看到老師的話", await page.getByText("這次的作文進步很多！").isVisible());
check("看不到老師專用內容", (await page.getByText("請老師確認").count()) === 0 && (await page.getByText("AI 給老師").count()) === 0);
await page.getByRole("button", { name: "收藏這個表達" }).first().click();
await page.waitForTimeout(200);
await page.getByRole("button", { name: "寫入筆記" }).nth(1).click();
await page.locator("[role=dialog] textarea").fill("下次寫人物介紹可以用");
await page.locator("[role=dialog]").getByRole("button", { name: "寫入筆記" }).click();
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/04-student-a-essay.png` });
await page.getByRole("button", { name: "← 回到寫作教練" }).click();
await page.getByRole("tab", { name: /我的寫作筆記/ }).click();
check("寫作筆記有 2 筆、看得到個人筆記", (await page.getByText("來源作文：").count()) >= 2 && await page.getByText("下次寫人物介紹可以用").isVisible());
await page.screenshot({ path: `${OUT}/05-student-a-notebook.png` });

// ── 學生 B／未登入 ──
console.log("■ 學生 B（未授權）／未登入");
await page.getByRole("tab", { name: "學生 B（未授權）" }).click();
check("學生 B 看到未開放，並列出資料庫實測拒絕訊息", await page.getByText("寫作教練還沒有對你開放").isVisible() && await page.getByText("本機資料庫實測").first().isVisible());
await page.screenshot({ path: `${OUT}/06-student-b-denied.png` });
await page.getByRole("tab", { name: "未登入" }).click();
check("未登入看到請先登入", await page.getByText("請先登入").isVisible());

// ── 手機 ──
console.log("■ 手機寬度");
const m = await ctx.newPage(); await m.setViewportSize({ width: 390, height: 844 });
await m.goto(URL);
await m.getByRole("tab", { name: "學生 A（已授權）" }).click();
await m.getByRole("button", { name: /My Best Friend/ }).click();
await m.getByRole("heading", { name: "老師推薦的學習清單" }).waitFor();
check("手機寬度沒有水平捲動（學生頁）", !(await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
await m.screenshot({ path: `${OUT}/07-student-a-mobile.png` });
await m.getByRole("tab", { name: "老師（管理員）" }).click();
await m.getByRole("button", { name: /My Hometown/ }).click();
await m.getByText("教師推薦", { exact: true }).waitFor();
check("手機寬度沒有水平捲動（老師頁）", !(await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
await m.screenshot({ path: `${OUT}/08-teacher-mobile.png` });

check(`整個流程沒有 JavaScript 錯誤${errors.length ? "：" + errors[0] : ""}`, errors.length === 0);
await browser.close();
console.log(failed ? `\n❌ ${failed} 項失敗` : "\n✅ 全部通過");
process.exit(failed ? 1 : 0);
