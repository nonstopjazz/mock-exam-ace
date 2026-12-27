/**
 * 「新教材」提示：學生還沒打開過的已發布教材。
 *
 * 記在這台裝置的 localStorage（作文 id → 看過的那一份的發布時間）。
 * 老師重新發布（published_at 改變）會再亮一次。換裝置會再亮一次，這是可以接受的代價：
 * 這只是提示，不是紀錄，所以不為它新增資料表。
 * localStorage 不能用（隱私模式等）時一律不顯示提示，而不是一直顯示。
 */
const KEY = (essayId: string) => `wc-seen:v1:${essayId}`;

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function isNewMaterial(essayId: string, publishedAt: string | null | undefined): boolean {
  if (!publishedAt) return false;
  const s = storage();
  if (!s) return false;
  try {
    return s.getItem(KEY(essayId)) !== publishedAt;
  } catch {
    return false;
  }
}

export function markMaterialSeen(essayId: string, publishedAt: string | null | undefined): void {
  if (!publishedAt) return;
  try {
    storage()?.setItem(KEY(essayId), publishedAt);
  } catch {
    /* 寫不進去就算了：只是提示 */
  }
}
