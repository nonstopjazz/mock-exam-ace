/**
 * 作文進階表達法原型：用 Playwright 點過完整流程並截圖
 *
 *   npx vite --config vite.ai-teaching.config.ts &
 *   node tests/ai-teaching/validate.mjs [截圖輸出資料夾]
 *
 * 流程：老師一鍵挑選 → 編輯一則 → 刪除一則 → 推薦 3 項並標必學 → 編輯推薦說明 → 發布 → LINE 草稿
 *       → 學生展開解釋、比較版本、收藏、寫筆記 → 表達筆記 → 運用分析
 */
import { chromium } from "playwright";

const OUT = process.argv[2] || "docs/ai-teaching/screenshots";
const URL = "http://127.0.0.1:5312/preview.html";
let failed = 0;
const check = (name, cond) => { console.log(`  ${cond ? "✓" : "✗"} ${name}`); if (!cond) failed += 1; };

// 專案鎖定的 Playwright 版本與環境預裝的瀏覽器不同時，用 PW_CHROMIUM 指定瀏覽器路徑
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
// 資源載入失敗看實際網址：harness 沒有 favicon，那一個 404 不算錯
page.on("response", (r) => { if (r.status() >= 400 && !r.url().endsWith("/favicon.ico")) errors.push(`${r.status()} ${r.url()}`); });
page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text()); });

await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.getByRole("heading", { name: "作文進階表達法" }).waitFor();

// ── 老師 ──
check("初始是草稿", await page.getByText("草稿（學生看不到）").isVisible());
check("發布鍵在沒挑選時停用", await page.getByRole("button", { name: "確認並發布" }).isDisabled());
await page.screenshot({ path: `${OUT}/01-teacher-draft.png` });

await page.getByRole("button", { name: "一鍵挑選建議版本" }).click();
check("一鍵挑選後仍不能發布（還沒推薦）", await page.getByRole("button", { name: "確認並發布" }).isDisabled());

await page.getByRole("button", { name: "編輯" }).nth(3).click();
const dialog = page.getByRole("dialog");
await dialog.getByRole("textbox").first().fill("phones can be a truly valuable tool for students");
await dialog.getByRole("button", { name: "儲存" }).click();
check("編輯後顯示 AI 原本的寫法", await page.getByText("AI 原本：phones can be a valuable tool for students").isVisible());
await page.getByRole("button", { name: "刪除" }).nth(4).click();

// M1：推薦三個學習單位（從最後面點，避免影響前面改寫的挑選）
for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "推薦給學生" }).last().click();
check("推薦 3 項", await page.getByText("已推薦 3 項").isVisible());
await page.getByRole("button", { name: "必學", exact: true }).first().click();
await page.getByRole("button", { name: "編輯說明與例句" }).first().click();
await page.getByRole("dialog").getByLabel("繁中說明").fill("老師版：這個句型寫議論文開頭很好用，下一篇試試看。");
await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
check("推薦項目標示老師改過說明", await page.getByText("老師改過說明").isVisible());
await page.getByText("教師推薦", { exact: true }).scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/02a-teacher-recommend.png` });
await page.getByRole("button", { name: "預覽學生的學習清單" }).click();
check("預覽：必學出現在清單", await page.getByRole("dialog").getByText("必學").first().isVisible());
await page.screenshot({ path: `${OUT}/02b-learning-list-preview.png` });
await page.keyboard.press("Escape");

await page.getByLabel("給學生的一句話（選填）").fill("這次先把搭配詞和銜接練熟。");
await page.getByText("第 2 處").scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/02-teacher-edit-select.png` });
await page.getByRole("button", { name: "確認並發布" }).click();
check("發布後狀態變成已發布", await page.getByText("已發布", { exact: true }).isVisible());

await page.getByRole("button", { name: "產生 LINE 訊息草稿" }).click();
await page.getByRole("dialog").getByLabel(/稱呼/).fill("小安");
const lineText = await page.getByRole("dialog").locator("textarea").inputValue();
check("LINE 草稿含稱呼、老師的話與必學", lineText.includes("小安你好") && lineText.includes("這次先把搭配詞") && lineText.includes("【必學】"));
await page.screenshot({ path: `${OUT}/03-line-draft.png` });
await page.keyboard.press("Escape");

// ── 學生 ──
await page.getByRole("tab", { name: "學生頁面" }).click();
check("學生看到老師的話", await page.getByText("這次先把搭配詞和銜接練熟。").isVisible());
check("學生看到老師推薦的學習清單", await page.getByRole("heading", { name: "老師推薦的學習清單" }).isVisible());
check("學生看到老師改過的說明", await page.getByText("老師版：這個句型寫議論文開頭很好用").isVisible());
await page.getByRole("button", { name: "收藏到寫作筆記" }).first().click();
await page.screenshot({ path: `${OUT}/04a-student-learning-list.png` });
check("學生看得到老師編輯過的版本", await page.getByText("phones can be a truly valuable tool for students").isVisible());
await page.getByRole("button", { name: /看解釋/ }).first().click();
await page.getByRole("button", { name: "收藏這個表達" }).nth(1).click();
await page.getByRole("button", { name: "寫入筆記" }).nth(2).click();
await page.getByRole("dialog").getByRole("textbox").fill("寫科技題目的開頭可以用");
await page.getByRole("dialog").getByRole("button", { name: "寫入筆記" }).click();
await page.getByRole("button", { name: "收藏句型" }).first().click();
await page.screenshot({ path: `${OUT}/04-student-view.png` });

// 比較版本（老師只挑一則時不顯示；先回老師端多挑一則）
await page.getByRole("tab", { name: "老師審核" }).click();
await page.getByRole("button", { name: "取消發布" }).click();
await page.getByRole("checkbox", { name: "挑選給學生" }).nth(1).click();
await page.getByRole("checkbox", { name: "挑選給學生" }).nth(2).click();
await page.getByRole("button", { name: "確認並發布" }).click();
await page.getByRole("tab", { name: "學生頁面" }).click();
await page.getByRole("button", { name: "比較版本" }).first().click();
check("比較表格出現", await page.getByRole("dialog").getByRole("table").isVisible());
await page.screenshot({ path: `${OUT}/05-student-compare.png` });
await page.keyboard.press("Escape");

// ── 筆記與運用分析 ──
await page.getByRole("tab", { name: /表達筆記/ }).click();
const cards = await page.getByText("來源作文：").count();
check(`表達筆記有 ${cards} 則（≥3）`, cards >= 3);
check("筆記顯示個人註記", await page.getByText("寫科技題目的開頭可以用").isVisible());
await page.getByRole("button", { name: "我練習過了" }).first().click();
await page.screenshot({ path: `${OUT}/06-expression-bank.png` });

await page.getByRole("tab", { name: "新作文運用分析" }).click();
check("四種運用情況都出現", (await Promise.all(["自主正確使用", "用了但不正確", "在提示下使用", "曾經看過"].map((t) => page.getByText(t, { exact: true }).first().isVisible()))).every(Boolean));
await page.screenshot({ path: `${OUT}/07-usage-analysis.png` });

// ── 手機寬度 ──
const m = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await m.goto(URL);
await m.getByRole("tab", { name: "學生頁面" }).click();
const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
check("手機寬度沒有水平捲動", !overflow);
await m.screenshot({ path: `${OUT}/08-mobile-student.png` });
await m.getByRole("tab", { name: "老師審核" }).click();
check("手機寬度老師端沒有水平捲動", !(await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
await m.screenshot({ path: `${OUT}/09-mobile-teacher.png` });

// ── 教師 AI 秘書：訊息審核佇列 ──
const c = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
c.on("pageerror", (e) => errors.push(e.message));
await c.goto(URL + "?page=concierge");
await c.getByRole("heading", { name: "訊息審核佇列" }).waitFor();
check("傳送鍵永遠停用", (await c.getByRole("button", { name: "傳送（M0 停用）" }).evaluateAll((bs) => bs.every((b) => b.disabled))));
check("家長訊息提到別的學生被擋", await c.getByText("家長訊息提到其他學生：陳宇翔").isVisible());
check("沒證據的訊息被擋", await c.getByText("個人化訊息必須附上資料證據").isVisible());
await c.getByRole("button", { name: "核准" }).first().click();
check("核准後顯示已核准", await c.getByText("已核准").first().isVisible());
await c.screenshot({ path: `${OUT}/10-concierge-queue.png`, fullPage: true });

check(`沒有 console 錯誤${errors.length ? "：" + errors.slice(0, 3).join(" | ") : ""}`, errors.length === 0);
await browser.close();
console.log(failed ? `\n${failed} 項失敗` : "\n全部通過");
process.exit(failed ? 1 : 0);
