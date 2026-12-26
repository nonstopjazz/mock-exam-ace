/**
 * 前端入口。唯一真實來源在 api/_lib/expressionContract.ts，
 * 理由與 src/lib/writing/taxonomy.ts 相同：Vercel 函式不能 import src/。
 */
export * from "../../../api/_lib/expressionContract.js";
