# EUV 60 秒解說動畫：原始程式備份

用 Three.js 逐格渲染的 60 秒影片（1920×1080、30fps）。獨立於網站，不會進入前端建置。
影片、逐格圖片、音檔與語音模型不在版控內，可用下列步驟重新產生。

> **配音授權：** zhtts 程式為 MIT，但其語音模型以標貝 Baker 資料訓練，可能限制商業使用。
> 公開營利前請先確認授權，或更換配音。

## 檔案

| 檔案 | 用途 |
|---|---|
| `index.html`、`film.js` | 3D 場景、運鏡、字幕與標籤 |
| `voice.py` | 產生旁白，輸出 `n_*.npy` 與 `lines.json` |
| `cues.py` | 設定每句開始時間，輸出 `cues.json` |
| `mix.py` | 合成配樂、音效並混音 |
| `shoot.js` | 逐格截圖（已存在的圖片會跳過） |
| `sheet.sh`、`chk.py` | 試拍總覽圖、語音頻譜檢查 |
| `zhtts-tts.patch` | zhtts 0.0.1 的相容性修正，未套用時輸出會是雜訊 |

場景切換與音效時間另外寫在 `film.js`、`mix.py`；改動旁白時間時要一併調整。

## 重現（Linux／WSL2，Python 3.12、Node 22、FFmpeg）

在本資料夾執行：

```bash
npm ci
npm install --no-save playwright@1.63.0 && npx playwright install chromium

# 旁白與配樂
python3.12 -m venv v2 && v2/bin/pip install -r requirements.txt
v2/bin/pip download --no-deps -d z zhtts==0.0.1 && unzip -q z/*.whl -d z
patch -d z -p1 < zhtts-tts.patch
v2/bin/python voice.py && python3 cues.py && v2/bin/python mix.py
ffmpeg -y -i mix.wav -af "loudnorm=I=-15:TP=-1.5:LRA=11" -ar 48000 mix2.wav

# 畫面（先在另一個終端機執行：python3 -m http.server 8123 --bind 127.0.0.1）
node shoot.js fr 30 0 1800 1

# 編碼
ffmpeg -framerate 30 -i fr/%05d.jpg -i mix2.wav -t 60 -c:v libx264 -preset medium -crf 18 \
  -pix_fmt yuv420p -color_range tv -vf "scale=in_range=full:out_range=tv" \
  -c:a aac -b:a 192k -movflags +faststart EUV_60s.mp4
```

Windows 直接執行 Python 時，請先設定 `PYTHONUTF8=1`，避免中文檔案編碼錯誤。
