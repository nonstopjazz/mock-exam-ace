// 選用的小工具。所有函式都只依輸入計算，不保存狀態。
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const progress = (t, a, b) => clamp((t - a) / (b - a));
export const smooth = (k) => k * k * (3 - 2 * k);
export const easeOut = (k) => 1 - (1 - k) ** 3;
export const easeInOut = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
/** 固定種子亂數；在載入時產生資料，不要在 draw(t) 裡逐格取用。 */
export const seeded = (s = 1) => () => { s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
export const loadTimeline = async () => (await fetch('timeline.json')).json();
export const sceneAt = (tl, t) => tl.scenes.find((s) => t >= s.start && t < s.end) ?? tl.scenes.at(-1);
export const cueAt = (tl, t) => tl.cues.find((c) => t >= c.start && t < c.end);
