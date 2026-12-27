# 第三方授權紀錄

整理日期：2026-12-27。這是技術盤點，不是法律意見。

- **已核對**：讀過本機安裝套件附帶的授權檔，或套件中繼資料的授權欄位。
- **未查證**：沒有找到可確認的條款，不應視為可以商用。

## 需要處理的風險

| 項目 | 狀態 | 說明 |
|---|---|---|
| Baker 語音資料（標貝中文標準女聲） | **未查證** | 一般認為限非商業使用，但 2026-12-27 搜尋未找到明確條款，需向標貝科技確認 |
| zhtts 內的 TFLite 模型（FastSpeech2、MB-MelGAN、Tacotron2） | **未查證** | 套件標示 MIT，但模型取自第三方 Colab，處理程式註明為 Baker dataset；MIT 是否涵蓋模型不明 |
| 旁白音檔、`mix.wav`、`mix2.wav`、`EUV_60s.mp4` | **未查證** | 都含上述模型生成的聲音 |

處理原則：確認前，模型與含旁白的檔案不提交，影片不作商業用途；或更換授權明確的配音。

## 成品使用的元件

| 元件 | 版本 | 授權 | 狀態 |
|---|---|---|---|
| Three.js（含 addons） | 0.188.0 | MIT | 已核對 |
| 思源黑體 `@fontsource/noto-sans-tc` | 6.0.0 | OFL-1.1（保留字型名稱 Source） | 已核對 |
| 思源宋體 `@fontsource/noto-serif-tc` | 6.0.0 | OFL-1.1 | 已核對 |
| zhtts 程式 | 0.0.1 | MIT，Copyright (c) 2020 jackiexiao | 已核對 |
| zhtts 內含 TensorFlowTTS 程式 | — | Apache-2.0（檔頭） | 已核對 |
| zhtts 內含 chinese_text_normalization（`cn_tn.py`） | — | 檔頭未標示 | **未查證** |

`@fontsource/jetbrains-mono` 6.0.1（OFL-1.1）有安裝，但成品沒有使用。
`zhtts-tts.patch` 含少量 zhtts 原始碼片段，適用上述 MIT 授權與著作權標示。

## 製作工具

| 工具 | 版本 | 授權 | 狀態 |
|---|---|---|---|
| Playwright | 1.63.0 | Apache-2.0 | 已核對 |
| FFmpeg（Ubuntu，啟用 GPL 與 libx264） | 6.1.1 | GPL-2.0-or-later | 已核對 |
| Chromium（Chrome for Testing） | 159.0.8154.112 | — | **未查證** |
| Node.js | 22.24.0 | — | **未查證** |
| Python | 3.12.3 | — | **未查證** |
| H.264／AAC 編碼專利 | — | — | **未查證** |

## Python 直接相依套件

| 套件 | 版本 | 授權 | 狀態 |
|---|---|---|---|
| tensorflow-cpu | 2.17.1 | Apache-2.0 | 已核對 |
| keras | 3.16.0 | Apache-2.0 | 已核對 |
| numpy | 1.26.4 | BSD | 已核對 |
| scipy | 1.17.1 | BSD | 已核對 |
| pypinyin | 0.56.0 | MIT | 已核對 |
| pillow（只用於 `chk.py`） | 13.0.0 | MIT-CMU | 已核對 |

間接相依套件的中繼資料（只核對欄位，未逐一閱讀授權全文）：

- **Apache-2.0：** absl-py、flatbuffers、google-pasta、grpcio、libclang、ml-dtypes、optree、requests、tensorboard、tensorboard-data-server
- **MIT：** charset-normalizer、markdown-it-py、mdurl、opt_einsum、rich、setuptools、six、termcolor、urllib3、wheel、pip
- **BSD 類：** astunparse、gast、h5py、idna、Markdown、MarkupSafe、protobuf、Pygments、Werkzeug、wrapt
- **其他：** certifi（MPL-2.0）、packaging（Apache-2.0 或 BSD-2-Clause）、typing_extensions（PSF-2.0）
- **未查證：** namex 0.1.0（中繼資料沒有授權欄位）

## 配樂、畫面與內容

- **配樂與音效：** 由 `mix.py` 以正弦波和雜訊合成，沒有取樣或現成音樂。
- **畫面：** 模型、貼圖都由程式產生，沒有外部圖片或 3D 模型。
- **品牌：** 片尾文字提到 ASML、Semiconductor Engineering 作為資料參考，不代表合作或背書。
- **本專案原始碼：** 尚未指定授權。
