# 動畫技術

先決定觀眾要看懂什麼，再選技術。同一支影片可以混用。

## 選擇維度

| 需要表達 | 適合 | 常用技術 |
|---|---|---|
| 流程、關係、數據、文字 | 2D | SVG、Canvas 2D、DOM |
| 有層次的場景、插畫、地圖、照片 | 2.5D | 多層視差、CSS 3D、Three.js 平面 |
| 內部結構、空間位置、尺度、機械 | 3D | Three.js |
| 大量粒子、場、波、漸變 | 著色器 | GLSL、InstancedMesh |

3D 不等於比較好。一張清楚的 2D 圖能說明的事，不需要 3D。

## 共通做法

- **時間：** 用 `progress(t, a, b)` 取得 0 到 1 的進度，再套緩動。所有動作都由它推導。
- **粒子與物理：** 載入時產生初始值，位置用公式由 `t` 算出。需要模擬時，載入時先算完整段軌跡再查表。
- **影片或動畫檔：** 不要播放；依 `t` 設定影格或混合器時間。GSAP 等時間軸可用暫停後 `seek(t)`。
- **運鏡：** 一個鏡頭一個目的，慢進慢出。用起點、終點、注視點三者插值；距離差很大時用對數插值。
- **轉場：** 優先用形狀、顏色或運動方向的連續性，其次才是淡入淡出。

## 2D 與 2.5D

- SVG 路徑生長：依進度設定 `stroke-dashoffset`。
- 視差：前景移動多、背景移動少；加上輕微縮放和景深模糊。
- 等角投影可用 2D 畫出立體感，適合流程與系統圖。
- 逐格姿勢或骨架：角色拆成部件，各部件角度由 `t` 計算。

## 3D（Three.js）

- 在影片專案執行 `npm install three`，用 import map 指向 `./node_modules/three/build/three.module.js`。
- 建立 renderer 時加上 `preserveDrawingBuffer: true`，像素比設為 `window.devicePixelRatio`。
- 金屬需要環境反射：`RoomEnvironment` 加 `PMREMGenerator`，不需外部圖檔。
- 重複物件用 `InstancedMesh`。
- 發光用 bloom，門檻設高，只讓真正的光源發亮；過量會洗白畫面。
- 標籤用 DOM 或 Canvas 疊加，位置由 `vector.project(camera)` 計算。
- 光束可用加法混色的圓柱；這是示意，不是光線追蹤。
- CPU 渲染時，陰影、透射材質和大量光源很慢，先試拍量速度。

## 字型

- 中文字型用 npm 套件（例如 `@fontsource/noto-sans-tc`，OFL），不依賴系統字型。
- 分割子集的字型是用到才下載。DOM 文字由工具等候；Canvas 文字請先用 `document.fonts.load('700 40px "字型名"', 全部文字)`。

## 效能

1. 先用 `still` 量一格的時間，再乘上格數估算。
2. 太慢時依序降低：後製解析度、透明層數、陰影、模型面數。
3. 預覽用 `--scale 0.5`；3D 畫布若遵守 `devicePixelRatio` 會一起變快。
