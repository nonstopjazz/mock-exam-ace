# 工作流程與指令

以下 `ANIMATE` 代表 `node "<Skill 資料夾>/scripts/animate.mjs"`。加上 `--dir <專案>` 可從任何位置執行。

## 專案結構

```text
my-film/
  timeline.json      規格、場景、字幕、音效（唯一的時間來源）
  index.html film.js lib.js
  audio/voice/<cue id>.wav   旁白（選用）
  audio/music.wav            配樂（選用，也支援 mp3、m4a、aac、flac、ogg）
  NOTES.md           腳本、事實來源、素材授權
  out/               產生的檔案，不提交
```

`lib.js` 是選用的小工具（緩動、固定種子亂數、讀取時間軸），可修改或刪除。

## timeline.json

```json
{
  "width": 1080, "height": 1920, "fps": 30, "duration": 30,
  "scenes": [{ "id": "hook", "start": 0, "end": 6 }, { "id": "answer", "start": 6, "end": 30 }],
  "cues": [{ "id": "a1", "start": 0.8, "end": 3.2, "text": "字幕文字" }],
  "sfx": [{ "t": 6, "file": "audio/hit.wav", "gain": 0.3 }],
  "mix": { "musicGain": 0.5 }
}
```

- 場景必須從 0 開始、首尾相接，並在影片長度結束。`scenes` 可以是空陣列。
- 字幕不可重疊。可自行加欄位，例如 `speak`（給配音用的讀音）或每個場景的參數。
- `duration × fps` 必須是整數，寬高必須是偶數。

## 指令

| 指令 | 說明 |
|---|---|
| `doctor` | 環境檢查，每台新機器執行一次 |
| `init <資料夾>` | 建立專案；不會覆寫非空資料夾 |
| `validate` | 檢查時間軸 |
| `still --at 1,2.5` | 單張在 `out/stills/`，總覽圖是 `sheet.jpg` |
| `verify` | 確認畫面可重現；不通過就不能平行渲染 |
| `render` | 可中斷續傳；`--scale 0.5` 做低解析預覽 |
| `sync` | 依旁白實際長度更新字幕結束時間 |
| `mix` | 旁白時自動壓低配樂，並回報音量差 |
| `encode` | 輸出 `out/video.mp4`；同名檔案需 `--force` |
| `check` | 檢查尺寸、格數、長度、黑畫面、音量 |

- 格圖資料夾依程式內容命名，改過程式會自動重新渲染。舊的 `out/frames-*` 不會自動刪除，確認不需要後再清理。
- 音檔與影片檔不列入內容計算；若畫面會讀取音檔資料，換音檔後要手動清掉該格圖資料夾。
- `encode`、`check` 要沿用渲染時的 `--quality`、`--gpu`；預覽版的 `check` 要加相同的 `--scale`。
- `--workers` 預設最多 3。記憶體不足就調低。
- 有顯示卡時可加 `--gpu` 加速，但不同機器的像素可能略有差異。

## 疑難排解

| 狀況 | 處理 |
|---|---|
| 找不到 Playwright | 在專案執行 `npm install --no-save playwright`，再執行 `npx playwright install chromium` |
| 等候 60 秒逾時 | 沒有設定 `window.ready = true`，或載入時卡住 |
| 載入失敗 404 | 檔案不在專案內，或 `node_modules` 尚未安裝 |
| `verify` 不通過 | 檢查累加狀態、時鐘、未固定的亂數 |
| 中文變方框 | 字型沒有載入；見 techniques.md 的「字型」 |
