# Animate Skill v0.1

讓 Claude Code 依主題撰寫動畫程式並輸出 MP4。Claude 自行決定 2D、2.5D 或 3D 與美術風格；工具負責渲染、混音、編碼與檢查。

## 需求

Node.js 20 以上、FFmpeg（含 libx264 與 ffprobe）、Playwright 與 Chromium。
Claude Code 雲端若已內建，執行 `doctor` 確認即可。

## 安裝

**在這個專案使用：** 切換到含有 `.claude/skills/animate/` 的分支，再開新的 Claude Code 對話即可，不需另外安裝。目前只在 `skill/animate-v0.1` 分支；合併前，其他分支看不到它。

**在所有專案使用：** 複製到個人 Skill 資料夾。

macOS／Linux：

```bash
mkdir -p ~/.claude/skills && cp -R .claude/skills/animate ~/.claude/skills/
```

Windows PowerShell（未實測）：

```powershell
New-Item -ItemType Directory -Force "$HOME\.claude\skills" | Out-Null; Copy-Item -Recurse .claude\skills\animate "$HOME\.claude\skills\"
```

個人資料夾只對該台電腦有效，不會帶到雲端環境。

**檢查環境：**

```bash
node .claude/skills/animate/scripts/animate.mjs doctor
```

缺少 Playwright 時，在影片專案資料夾執行：

```bash
npm install --no-save playwright && npx playwright install chromium
```

## 使用

在 Claude Code 輸入：

```text
/animate 製作一支 30 秒直式影片，解釋複利，用手繪帳本風格
```

也可以直接說「幫我做一支解釋……的動畫」。可指定秒數、比例、風格、觀眾、語言、旁白檔案。

- 沒有提供旁白時，預設是字幕加自製配樂，不會自動使用任何語音模型。
- 不會呼叫付費 API，除非你同意。
- 成品和格圖在影片專案的 `out/`，不提交 Git。

## 內容

| 路徑 | 用途 |
|---|---|
| `SKILL.md` | Claude 的工作指示 |
| `references/` | 流程、技術、風格、影片類型、聲音、Benchmark |
| `scripts/animate.mjs` | 渲染與編碼工具，不綁定動畫引擎 |
| `assets/starter/` | 空白專案 |
| `tests/smoke.mjs` | 自動化測試 |
| `ROADMAP.md` | 已知限制與待開發項目 |

## 測試

```bash
node --test .claude/skills/animate/tests/smoke.mjs
```

## 授權

本 Skill 的原始碼尚未指定授權。影片使用的第三方素材須逐一記錄在該影片的 `NOTES.md`。
