# Benchmark #001 — EUV Documentary v0.1

60 秒科技紀錄片風格動畫，解釋半導體產業為什麼需要 EUV 微影（1920×1080、30fps、繁中字幕、中文旁白）。
獨立於網站，不會進入前端建置。

| 項目 | 值 |
|---|---|
| 成品 | `EUV_60s.mp4`，53,607,019 bytes（不在版控內） |
| SHA-256 | `b743409cf3833f940c661df65da016f60e602585df0acf524d98fcc190df18c4` |
| 製作日期 | 2026-12-27 |

> **授權警告：** 旁白使用以 Baker 資料訓練的模型，商用授權**尚未確認**。
> 模型、旁白音檔、混音檔與 MP4 都不提交。詳見 [LICENSE_NOTES.md](LICENSE_NOTES.md)。

## 文件

- [TECHNICAL_REPORT.md](TECHNICAL_REPORT.md)：技術製作報告
- [REPRODUCE.md](REPRODUCE.md)：雲端與 Windows 重現流程
- [LICENSE_NOTES.md](LICENSE_NOTES.md)：第三方授權狀態
- [history/CHANGES.md](history/CHANGES.md)：製作過程的修正紀錄

## 檔案

| 檔案 | 用途 |
|---|---|
| `index.html` | 頁面、全部 CSS、字型載入 |
| `film.js` | 3D 場景、GLSL 著色器（內嵌）、運鏡、字幕與標籤 |
| `voice.py` | 旁白與字幕文字，輸出 `n_*.npy`、`lines.json` |
| `cues.py` | 每句開始時間，輸出 `cues.json`（字幕與混音共用） |
| `mix.py` | 合成配樂、音效並混音 |
| `shoot.js` | Playwright 逐格截圖 |
| `lines.json`、`cues.json` | 旁白長度與時間軸 |
| `package.json`、`package-lock.json`、`requirements.txt` | 套件版本 |
| `zhtts-tts.patch` | zhtts 0.0.1 相容性修正，未套用時輸出是雜訊 |
| `sheet.sh`、`chk.py` | 輔助：試拍總覽圖、語音頻譜檢查 |
| `history/` | 已套用的修改腳本與修正紀錄 |
