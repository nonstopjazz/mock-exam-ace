/**
 * 本機臨時 PostgreSQL 的共用工具（只用於本機驗收與測試，不連正式環境）。
 * 以 Unix socket 連 PGHOST:PGPORT；以 root 執行時透過 su postgres。
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

export const PGHOST = process.env.PGHOST ?? "/tmp";
export const PGPORT = process.env.PGPORT ?? "55432";
const asRoot = process.getuid?.() === 0;

export function makePg(db: string) {
  function psql(sql: string): { ok: boolean; out: string; err: string } {
    const cmd = `psql -X -tAq -v ON_ERROR_STOP=1 -h ${PGHOST} -p ${PGPORT} -d ${db}`;
    const r = asRoot
      ? spawnSync("su", ["postgres", "-c", cmd], { input: sql, encoding: "utf8", maxBuffer: 64 << 20 })
      : spawnSync("sh", ["-c", cmd], { input: sql, encoding: "utf8", maxBuffer: 64 << 20 });
    return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").replace(/^.*ERROR:\s*/s, "").split("\n")[0].trim() };
  }
  function admin(cmd: string) {
    const full = `${cmd} -h ${PGHOST} -p ${PGPORT}`;
    const r = asRoot ? spawnSync("su", ["postgres", "-c", full], { encoding: "utf8" }) : spawnSync("sh", ["-c", full], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`${cmd} 失敗：${r.stderr}`);
  }
  function applyFile(path: string) {
    const r = psql(readFileSync(path, "utf8"));
    if (!r.ok) throw new Error(`套用失敗 ${path}：${r.err}`);
  }
  /** 回傳單一值（第一列第一欄） */
  function one(sql: string): string {
    const r = psql(sql);
    if (!r.ok) throw new Error(`${sql.slice(0, 80)}…：${r.err}`);
    return r.out.split("\n").filter(Boolean).pop() ?? "";
  }
  type Who = { role: "anon" | "authenticated" | "service_role"; uid?: string; admin?: boolean };
  /** 以某個身分呼叫一個運算式（SET LOCAL ROLE；auth.uid()／is_admin() 由測試用 GUC 決定） */
  function as(who: Who, expr: string): { ok: boolean; value: unknown; err: string } {
    const r = psql(`BEGIN;
SET LOCAL ROLE ${who.role};
SELECT set_config('request.jwt.claim.sub', ${lit(who.uid ?? "")}, true), set_config('test.is_admin', ${lit(who.admin ? "true" : "")}, true) \\g /dev/null
SELECT (${expr})::text;
COMMIT;`);
    if (!r.ok) return { ok: false, value: null, err: r.err };
    const line = r.out.split("\n").pop() ?? "";
    let value: unknown = line;
    try { value = line === "" ? null : JSON.parse(line); } catch { /* 純文字 */ }
    return { ok: true, value, err: "" };
  }
  /** 以某個身分執行一個陳述，並且 COMMIT（例如學生刪除自己的草稿作文） */
  function asCommit(who: Who, stmt: string): { ok: boolean; err: string } {
    const r = psql(`BEGIN;
SET LOCAL ROLE ${who.role};
SELECT set_config('request.jwt.claim.sub', ${lit(who.uid ?? "")}, true), set_config('test.is_admin', ${lit(who.admin ? "true" : "")}, true) \\g /dev/null
${stmt};
COMMIT;`);
    return { ok: r.ok, err: r.err };
  }
  return { psql, admin, applyFile, one, as, asCommit };
}

export const lit = (s: string | null) => (s === null ? "NULL" : `'${s.replace(/'/g, "''")}'`);
export const jlit = (o: unknown) => `${lit(JSON.stringify(o))}::jsonb`;
