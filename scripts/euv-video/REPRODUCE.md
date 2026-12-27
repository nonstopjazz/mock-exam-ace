# 重現流程

所有指令都在本資料夾（`scripts/euv-video/`）執行。

## 驗證狀態

| 項目 | 狀態 |
|---|---|
| 雲端 Linux 的各步驟 | 製作時實際執行過；沒有從本備份整套重跑 |
| `zhtts-tts.patch` 可套用、`cues.py` 可重建 `cues.json` | 已驗證 |
| Windows | **未實測** |

隨機種子固定，內容應相同；顯示卡、瀏覽器或 FFmpeg 不同時，像素與檔案雜湊不保證一致。

## 需求

原始環境：Linux x86_64、4 核心、15 GB 記憶體、無 GPU（SwiftShader）、Node 22.24.0、Python 3.12.3、FFmpeg 6.1.1、Playwright 1.63.0、Chromium 159。
預留約 4 GB 磁碟空間。

## A. Claude Code 雲端／Linux／WSL2

### 1. 安裝

```bash
npm ci
```

Claude Code 雲端已內建 Playwright 與 Chromium，請跳過下一行；其他環境才需要：

```bash
npm install --no-save playwright@1.63.0 && npx playwright install chromium
```

### 2. 旁白

> 會下載授權未確認的語音模型，請先看 [LICENSE_NOTES.md](LICENSE_NOTES.md)。輸出不可提交。

```bash
python3.12 -m venv v2 && v2/bin/pip install -r requirements.txt
v2/bin/pip download --no-deps -d z zhtts==0.0.1 && unzip -q z/*.whl -d z
patch -d z -p1 < zhtts-tts.patch
v2/bin/python voice.py
python3 cues.py
```

### 3. 配樂與混音

```bash
v2/bin/python mix.py
ffmpeg -y -i mix.wav -af "loudnorm=I=-15:TP=-1.5:LRA=11" -ar 48000 mix2.wav
```

### 4. 啟動本機伺服器

在另一個終端機執行並保持開啟：

```bash
python3 -m http.server 8123 --bind 127.0.0.1
```

### 5. 試拍（選用）

```bash
node shoot.js t1 list 4.8,18.8,33.9,37.16,46.6,57 && bash sheet.sh t1 2
```

### 6. 完整渲染 1,800 格

原片使用三個平行程序，約 5 分鐘：

```bash
for k in 0 1 2; do node shoot.js fr 30 $k 1800 3 & done; wait
ls fr/*.jpg | wc -l   # 應為 1800
```

參數依序為：輸出資料夾、fps、起始格、結束格（不含）、間隔。
已存在的圖片會跳過，可以中斷後續傳；改過程式後請換新的輸出資料夾。

### 7. 編碼

```bash
ffmpeg -framerate 30 -i fr/%05d.jpg -i mix2.wav -t 60 \
  -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -color_range tv \
  -vf "scale=in_range=full:out_range=tv" \
  -c:a aac -b:a 192k -movflags +faststart EUV_60s_new.mp4
```

### 8. 檢查

```bash
ffprobe -v error -show_entries format=duration:stream=codec_name,width,height,nb_frames -of compact EUV_60s_new.mp4
```

預期：H.264、1920×1080、1800 格、AAC、60 秒。

## B. Windows（未實測）

建議用 WSL2 照 A 流程執行。若要直接用 PowerShell，請安裝 Node 22、Python 3.12 和 FFmpeg。

### 1. 安裝

```powershell
npm ci
npm install --no-save playwright@1.63.0
npx playwright install chromium
```

### 2. 旁白與混音

已有 `mix2.wav` 時，放進本資料夾並跳過此步。

```powershell
$env:PYTHONUTF8 = "1"
py -3.12 -m venv v2
v2\Scripts\pip install -r requirements.txt
v2\Scripts\pip download --no-deps -d z zhtts==0.0.1
tar -xf z\zhtts-0.0.1-py3-none-any.whl -C z
git apply --directory=z zhtts-tts.patch
```

請確認已生效；若沒有，手動修改 `z\zhtts\tts.py`：三個 `tf.lite.Interpreter(...)` 都加上參數
`experimental_op_resolver_type=tf.lite.experimental.OpResolverType.BUILTIN_WITHOUT_DEFAULT_DELEGATES`。

```powershell
v2\Scripts\python voice.py
v2\Scripts\python cues.py
v2\Scripts\python mix.py
ffmpeg -y -i mix.wav -af "loudnorm=I=-15:TP=-1.5:LRA=11" -ar 48000 mix2.wav
```

`PYTHONUTF8=1` 必須設定，否則繁中 Windows 可能以 Big5 讀寫中文檔案而出錯。

### 3. 伺服器（另開視窗並保持開啟）

```powershell
py -3.12 -m http.server 8123 --bind 127.0.0.1
```

### 4. 渲染與編碼

```powershell
node shoot.js fr 30 0 1800 1
ffmpeg -framerate 30 -i fr/%05d.jpg -i mix2.wav -t 60 -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -color_range tv -vf "scale=in_range=full:out_range=tv" -c:a aac -b:a 192k -movflags +faststart EUV_60s_new.mp4
```

要加快時，可開三個視窗，分別執行 `node shoot.js fr 30 0 1800 3`、`… 1 1800 3`、`… 2 1800 3`。

## 常見問題

| 狀況 | 處理 |
|---|---|
| 旁白是雜訊 | 沒有套用 `zhtts-tts.patch` |
| 出現 `FlexRandomUniform` 錯誤 | 使用 Python 3.12 與 tensorflow-cpu 2.17.1 |
| 頁面等候逾時 | 確認伺服器在 8123 埠、已執行 `npm ci`、`cues.json` 存在 |
| 改了程式但畫面沒變 | 輸出資料夾已有舊圖，請換新資料夾 |
| 改了旁白長度後不同步 | 同時調整 `cues.py`、`film.js` 的場景時間、`mix.py` 的音效時間 |
