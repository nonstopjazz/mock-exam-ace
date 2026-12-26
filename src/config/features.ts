/**
 * Feature Flags Configuration
 *
 * Phase 0 (MVP): Vocabulary practice only - public, no auth
 * Phase 1 (Future): Login, collections, achievements
 * Phase 2 (Future): Full exams, dashboard, essay
 */

export type FeatureStatus = 'enabled' | 'locked' | 'coming_soon' | 'hidden';
export type Phase = 0 | 1 | 2;

export interface FeatureConfig {
  status: FeatureStatus;
  phase: Phase;
  label: string;
  description?: string;
}

// Default phase fallback (used before database loads)
export const DEFAULT_PHASE: Phase = 0;

// Environment check for admin routes
export const IS_PRODUCTION = import.meta.env.PROD;

export const FEATURES: Record<string, FeatureConfig> = {
  // ═══════════════════════════════════════════
  // Phase 0: Public MVP (enabled now)
  // ═══════════════════════════════════════════
  vocabulary_hub: {
    status: 'enabled',
    phase: 0,
    label: '單字中心',
  },
  vocabulary_srs: {
    status: 'enabled',
    phase: 0,
    label: 'SRS 智慧複習',
  },
  vocabulary_flashcards: {
    status: 'enabled',
    phase: 0,
    label: '翻轉卡片',
  },
  vocabulary_quiz: {
    status: 'enabled',
    phase: 0,
    label: '快速測驗',
  },

  // ═══════════════════════════════════════════
  // Phase 1: Free Member (locked for now)
  // ═══════════════════════════════════════════
  vocabulary_collections: {
    status: 'locked',
    phase: 1,
    label: '詞彙收藏',
    description: '需要登入才能使用',
  },
  achievements: {
    status: 'locked',
    phase: 1,
    label: '成就系統',
  },
  profile: {
    status: 'locked',
    phase: 1,
    label: '個人檔案',
  },
  quests: {
    status: 'locked',
    phase: 1,
    label: '任務地圖',
  },

  // ═══════════════════════════════════════════
  // Phase 2: Premium (locked for now)
  // ═══════════════════════════════════════════
  exam_list: {
    status: 'locked',
    phase: 2,
    label: '學測模考',
    description: '即將推出',
  },
  exam_session: {
    status: 'locked',
    phase: 2,
    label: '模考測驗',
  },
  exam_result: {
    status: 'locked',
    phase: 2,
    label: '模考結果',
  },
  dashboard: {
    status: 'locked',
    phase: 2,
    label: '學習儀表板',
    description: '即將推出',
  },
  essay: {
    status: 'locked',
    phase: 2,
    label: 'AI 作文批改',
    description: '即將推出',
  },

  // ═══════════════════════════════════════════
  // 寫作系統（mock-native writing system）
  //
  // 每個階段一個開關，是回退的槓桿：關掉 writing_submission，
  // 路由就消失，資料表與既有資料原封不動。
  // AI 批改沿用上面既有的 `essay` 旗標，不另外開一個。
  // ═══════════════════════════════════════════
  // Writing Coach（作文進階表達法 M1）。
  // 程式層開關：只有建置時設定 VITE_FEATURE_WRITING_COACH=on 才會出現路由（預設關）。
  // 資料層開關：學生還要在 learn_feature_access 有 'writing_coach' 授權（見 gatedFeatures.ts），
  //            而且每一支學生端 RPC 會在資料庫裡再檢查一次。
  // 關掉這個旗標 = 路由消失，資料表與資料原封不動；與既有作文批改完全獨立。
  writing_coach: {
    status: import.meta.env.VITE_FEATURE_WRITING_COACH === 'on' ? 'enabled' : 'hidden',
    phase: 1,
    label: '寫作教練',
    description: '老師推薦的進階表達與個人寫作筆記',
  },
  writing_submission: {
    status: 'enabled',
    phase: 1,
    label: '作文提交',
    description: '目前僅支援文字作文',
  },
  writing_images: {
    // 🔴 打開這個旗標之前，五份 SQL 必須先在該環境跑完（見 docs/learn/writing-images.md）：
    //    ocr_runs → images → relax_checks → rpcs → buckets
    //    以及 GOOGLE_VISION_API_KEY 這個環境變數。
    //    沒跑完就打開，學生按下「拍照上傳」只會拿到錯誤。
    status: 'enabled',
    phase: 1,
    label: '作文拍照上傳',
    description: '拍照上傳、辨識文字、學生校對後送出',
  },

  // ═══════════════════════════════════════════
  // Future (hidden for now)
  // ═══════════════════════════════════════════
  courses: {
    status: 'hidden',
    phase: 2,
    label: '影片課程',
  },
  shop: {
    status: 'hidden',
    phase: 2,
    label: '商店',
  },
  recommended_packs: {
    status: 'hidden',
    phase: 1,
    label: '推薦主題包',
  },
};

// Helper functions - now phase-aware
// When currentPhase is provided, features are unlocked dynamically based on phase
export function isFeatureEnabled(featureId: string, currentPhase?: Phase): boolean {
  const feature = FEATURES[featureId];
  if (!feature) return false;
  if (currentPhase !== undefined) {
    return feature.phase <= currentPhase && feature.status !== 'hidden';
  }
  return feature.status === 'enabled';
}

export function isFeatureLocked(featureId: string, currentPhase?: Phase): boolean {
  const feature = FEATURES[featureId];
  if (!feature) return false;
  if (currentPhase !== undefined) {
    return feature.phase > currentPhase && feature.status !== 'hidden';
  }
  return feature.status === 'locked' || feature.status === 'coming_soon';
}

export function isFeatureHidden(featureId: string, currentPhase?: Phase): boolean {
  const feature = FEATURES[featureId];
  if (!feature) return true;
  return feature.status === 'hidden';
}

export function getFeature(featureId: string): FeatureConfig | undefined {
  return FEATURES[featureId];
}
