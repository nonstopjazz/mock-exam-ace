# Benchmark #001 — EUV Documentary v0.1

60 秒、1920×1080、30fps 的 3D 科技紀錄片，用來證明流程可行並作為品質參考。
**不是模板**：新影片不要沿用它的晶片城市、暗色背景、琥珀與紫色配色或九段結構。

| 項目 | 值 |
|---|---|
| Repository | `nonstopjazz/mock-exam-ace` |
| 分支 | `benchmark/euv-v0.1` |
| Commit | `2c9e2ca6f22c68f627cd652fda1a110effad8d5a` |
| 路徑 | `scripts/euv-video/` |
| 原片 SHA-256 | `b743409cf3833f940c661df65da016f60e602585df0acf524d98fcc190df18c4`（MP4 不在版控） |

## 值得學習

- 光波與線寬使用相同比例，畫面本身就能說明問題。
- 每一格只由時間決定，可平行渲染與續傳。
- 試拍抓到標籤重疊、過曝；音量量測抓到配樂蓋過旁白。

## 已知缺點

- 場景與音效時間寫死在三個檔案；新專案改用 `timeline.json`。
- 解析度寫死為 1920×1080。
- 旁白模型授權未查證。

## 重現

**完整原始流程：** 依該分支的 `scripts/euv-video/REPRODUCE.md`。旁白步驟會下載授權未確認的模型，請先看同資料夾的 `LICENSE_NOTES.md`。

**只重現畫面：** 用本 Skill 的工具，在複本上執行，不改動 Benchmark。

```bash
mkdir euv-copy
git archive 2c9e2ca6f22c68f627cd652fda1a110effad8d5a scripts/euv-video | tar -x -C euv-copy --strip-components=2
npm ci --prefix euv-copy
node .claude/skills/animate/scripts/animate.mjs still --dir euv-copy --width 1920 --height 1080 --fps 30 --duration 60 --at 1.5,18,33,46,57
```

2026-12-27 在原始雲端環境以相同方式試拍 8 個時間點，與原片格圖的 SSIM 都是 1.000000。沒有用新工具重跑整支影片。
