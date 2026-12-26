/**
 * 需要逐人／逐班開放的功能。
 *
 * 🛑 代號與 learn_feature_access.feature 的值【必須一致】，
 *    而且資料 RPC 裡也要用同一個字串。三個地方打錯一個字，
 *    結果是「後台開放了、學生還是看不到」，而沒有任何錯誤訊息。
 *    所以字串只在這裡寫一次。
 */
export const GATED_FEATURES = [
  { feature: "speaking", label: "口說練習" },
  { feature: "reading",  label: "閱讀練習" },
  { feature: "course",   label: "影片課程" },
  { feature: "writing_coach", label: "寫作教練" },
] as const;

export type GatedFeature = (typeof GATED_FEATURES)[number]["feature"];

export const FEATURE_LABEL: Record<string, string> = Object.fromEntries(
  GATED_FEATURES.map((f) => [f.feature, f.label]),
);

/**
 * 給元件用的代號常數。
 *
 * 🛑 型別是 GatedFeature，所以哪天 GATED_FEATURES 裡少了 "reading"，
 *    這一行就編不過——而不是安靜地變成一個永遠回 false 的閘門。
 */
export const FEATURE_SPEAKING: GatedFeature = "speaking";
export const FEATURE_READING: GatedFeature = "reading";
export const FEATURE_COURSE: GatedFeature = "course";
export const FEATURE_WRITING_COACH: GatedFeature = "writing_coach";
