#!/usr/bin/env bash
#
# Writing Expression Upgrade（M0 建立、M1 修訂）資料層測試
#
#   bash supabase/tests/run-expression-upgrade.sh
#
# 🛑 只對本機 postgres 使用。會 createdb / dropdb，不連任何真實環境。
set -euo pipefail

cd "$(dirname "$0")/../.."
DB="${DB:-expr_$$}"
PSQL_USER="${PSQL_USER:-postgres}"
export PGHOST="${PGHOST:-/tmp}" PGPORT="${PGPORT:-55432}"
TMP="$(mktemp -d /tmp/expr.XXXXXX)"; chmod 755 "$TMP"

run_as() { su "$PSQL_USER" -c "PGHOST=$PGHOST PGPORT=$PGPORT $1"; }
cleanup() { [ "${KEEP_DB:-0}" = "1" ] || run_as "dropdb --if-exists $DB" >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT

# 虛構測試資料 → payload（與 API 落地時的形狀相同）
npx tsx -e '
import { MOCK_ESSAY, MOCK_EXPRESSION_OUTPUT } from "./src/lib/ai-teaching/mockExpressionData";
import { validateExpressionUpgrade } from "./src/lib/ai-teaching/expressionContract";
const v = validateExpressionUpgrade(MOCK_EXPRESSION_OUTPUT, MOCK_ESSAY.content);
if (!v.ok) throw new Error("mock 沒有通過驗證");
// 再加一個擋發布的旗標（E4-V1），測試事實確認流程
const flags = [...v.flags, { path: "items[3].variants[0].rewrite_en", kind: "POSSIBLE_NEW_PROPER_NOUN", detail: "測試：原文沒有的地名", blocks_publish: true }];
process.stdout.write(JSON.stringify({
  provenance: { provider: "deepseek", model: "deepseek-chat", prompt_version: "expr-v2-test", schema_version: MOCK_EXPRESSION_OUTPUT.schema_version,
                input_hash: "a".repeat(64), generated_at: "2026-12-26T02:00:00Z", attempts: 1 },
  output: MOCK_EXPRESSION_OUTPUT, flags }));
' > "$TMP/payload.json"

run_as "createdb $DB"
chmod -R a+rX supabase tests/sql 2>/dev/null || true
cp supabase/tests/writing_expression_test.sql "$TMP/"

for f in tests/sql/_writing_local_harness.sql \
         supabase/migrations/create_writing_submissions.sql \
         supabase/migrations/create_writing_texts.sql \
         tests/sql/_learn_feature_stub.sql \
         supabase/migrations/create_writing_expression_1_tables.sql \
         supabase/migrations/create_writing_expression_2_rpcs.sql; do
  run_as "psql -q -v ON_ERROR_STOP=1 -d $DB -f '$PWD/$f'" > "$TMP/setup.txt" 2>&1 || { echo "❌ 套用失敗：$f"; cat "$TMP/setup.txt" | tail -20; exit 1; }
done

if run_as "psql -q -v ON_ERROR_STOP=1 -d $DB -v payload=\"\$(cat $TMP/payload.json)\" -f $TMP/writing_expression_test.sql" > "$TMP/out.txt" 2>&1; then
  echo "✅ 全部通過（$(grep -c PASS "$TMP/out.txt") 條）"
  grep PASS "$TMP/out.txt" | sed 's/^.*PASS/  PASS/'
else
  echo "❌ 有未通過的："; grep -E "FAIL|ERROR" "$TMP/out.txt" | head -10
  grep PASS "$TMP/out.txt" | tail -3
  exit 1
fi

# 前後端契約：把真正的 RPC 輸出交給前端的轉換函式（labStateFromSetJson → studentView / learningList）
EX="$TMP/export"; mkdir -p "$EX"; chmod 777 "$EX"
dump() {  # $1 檔名  $2 email  $3 是否管理員  $4 SQL
  run_as "psql -tAq -d $DB -c \"SELECT set_config('test.feature_on','on',false), set_config('request.jwt.claim.sub',(SELECT id::text FROM auth.users WHERE email='$2'),false), set_config('test.is_admin','$3',false)\" -c \"$4\"" | tail -1 > "$EX/$1"
}
ESSAY="(SELECT id FROM writing_submissions WHERE title='Smartphones at School')"
dump admin.json teacher@test true "SELECT writing_expression_admin_get($ESSAY)"
dump student.json student@test false "SELECT writing_expression_student_get($ESSAY)"
dump bank.json student@test false "SELECT writing_expression_student_bank()"
if npx tsx scripts/verify-writing-coach-contract.ts "$EX"; then :; else echo "❌ 前後端契約測試失敗"; exit 1; fi
dump admin_list.json teacher@test true "SELECT writing_expression_admin_list(50)"
dump student_list.json student@test false "SELECT writing_expression_student_list()"
# EXPORT_DIR=... 時保留這些真實輸出，給 tests/ai-teaching/validate-coach.mjs 用
[ -n "${EXPORT_DIR:-}" ] && { mkdir -p "$EXPORT_DIR"; cp "$EX"/*.json "$EXPORT_DIR"/; echo "已匯出 RPC 輸出到 $EXPORT_DIR"; }

# 回滾也要能乾淨執行
for f in create_writing_expression_2_rpcs.rollback.sql create_writing_expression_1_tables.rollback.sql; do
  run_as "psql -q -v ON_ERROR_STOP=1 -d $DB -f '$PWD/supabase/migrations/$f'" > /dev/null
done
LEFT=$(run_as "psql -tAq -d $DB -c \"SELECT count(*) FROM pg_class WHERE relname LIKE 'writing_expression_%'\"")
[ "$LEFT" = "0" ] && echo "✅ 回滾乾淨（沒有殘留的 writing_expression_* 物件）" || { echo "❌ 回滾後仍有 $LEFT 個物件"; exit 1; }
