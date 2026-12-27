---
name: animate
description: 依主題企劃、撰寫程式並輸出 MP4 動畫短片（2D、2.5D、3D 皆可）。使用者要製作影片、解說動畫、科普或教學短片、Reels／Shorts、機械拆解、財經圖表動畫、歷史或故事動畫，或輸入 /animate 時使用。Create programmatic animated videos (explainers, documentaries, shorts) rendered to MP4. 不用於網站介面動效、剪輯既有影片或單張圖片。
argument-hint: <主題、秒數、風格、直式或橫式>
---

# Animate：用程式製作動畫影片

需求：$ARGUMENTS

你負責企劃和撰寫整支動畫的程式；工具只負責渲染、混音、編碼和檢查。
**畫面沒有模板。** 每個主題都重新決定視覺概念、維度（2D／2.5D／3D）、配色和鏡頭。starter 只是測試畫面，要整個改寫；EUV Benchmark 是品質參考，不要套用它的場景、配色或結構。

以下 `ANIMATE` 代表 `node "<本 Skill 資料夾>/scripts/animate.mjs"`。

## 不可違反

1. **不呼叫付費 API**，除非使用者在這次對話明確同意。
2. **沒有預設配音。** 不可自行使用 zhtts／Baker 或其他授權不明的語音模型。使用者沒提供聲音時，做字幕加自製配樂的版本，並說明如何補上旁白。見 [references/audio.md](references/audio.md)。
3. **事實要查證。** 數字、年代、因果要有來源；查不到就改寫、刪除或告知使用者。示意畫面要標示。
4. **素材要有明確授權**，逐項記錄在專案的 `NOTES.md`；查不到就寫「未查證」。
5. **不污染宿主專案。** 影片放獨立資料夾，套件只裝在該資料夾，不改網站的 `package.json`、原始碼或設定。MP4、格圖、語音檔預設不提交 Git。
6. **如實回報。** 你聽不到聲音，只能說檢查過數據；沒有驗證的事要說沒有。

## 流程

1. **定需求。** 缺少的項目用預設值並在回報時說明：60 秒、1920×1080、30fps、繁體中文；Reels／Shorts 用 1080×1920。只有答案會大幅改變成品時才發問。
2. **查證與腳本。** 先寫一句核心訊息，再寫旁白或字幕。中文旁白約每秒 4 到 4.5 字，並留呼吸空間。
3. **視覺概念。** 讀 [references/style-guide.md](references/style-guide.md) 和 [references/genres.md](references/genres.md) 的相關段落，為每一段決定「看到什麼就懂了」的畫面，再選維度與技術（[references/techniques.md](references/techniques.md)）。
4. **建立專案。** `ANIMATE doctor`，然後 `ANIMATE init <資料夾> --width … --height … --duration …`。需要的套件在該資料夾用 `npm install` 安裝。
5. **時間軸。** 場景、字幕、音效都寫進 `timeline.json`，程式一律讀它，不要另外寫死時間。有旁白就先放音檔並執行 `ANIMATE sync`。執行 `ANIMATE validate`。
6. **寫動畫。** 遵守下方約定。
7. **試拍並親眼檢查。** `ANIMATE still --at …`，每個場景至少一張，加上轉場和動作高點。用 Read 打開 `out/stills/sheet.jpg` 和可疑的單張原圖，修到沒有問題；通常需要兩輪以上。
8. **完整渲染。** `ANIMATE verify` 通過後執行 `ANIMATE render`。一分鐘 1080p 的 3D 影片可能要數分鐘，放背景執行，同時做聲音。
9. **聲音與輸出。** `ANIMATE mix` → `ANIMATE encode` → `ANIMATE check`。
10. **交付。** 抽看成品格圖，把 MP4 傳給使用者，回報內容、來源、授權、未驗證項目，並提醒暫存環境要備份原始檔。

指令細節見 [references/workflow.md](references/workflow.md)。

## 頁面約定

```js
const { width, height, fps, duration } = window.ANIMATE; // 工具注入
window.draw = (t) => { /* 畫出第 t 秒的完整畫面，可為 async */ };
window.ready = true; // 字型、模型、資料都載入後才設定
```

- `draw(t)` 只能依 `t` 計算：不累加狀態，不用 `Date.now()`、CSS transition 或自動播放。格圖會平行且不按順序渲染。
- 亂數使用固定種子，在載入時產生。
- 尺寸和字級依 `width`、`height` 計算，不寫死解析度。
- 所有素材放在專案內；工具會阻擋外部連線。
- 除此之外，技術、檔案結構和美術都由你決定。

## 試拍檢查

- 主體是否一眼看懂？靜音時看得懂嗎？
- 文字是否壓到主體、超出安全區、對比不足或停留太短？
- 有沒有過曝、破圖、穿模、空畫面、缺字？
- 每個場景的構圖和動態是否有變化？
- 畫面是否與旁白說的是同一件事？有沒有誤導？

## 參考

- [references/benchmark-euv.md](references/benchmark-euv.md)：已驗證的 60 秒 3D 案例與重現方式
- [ROADMAP.md](ROADMAP.md)：已知限制
