#!/usr/bin/env node
// 與動畫引擎無關的渲染工具。頁面只需提供 window.ready = true 與 window.draw(秒)。
// 用法：node animate.mjs help
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || 'ffprobe';
const AUDIO = ['.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg'];
const VIDEO = ['.mp4', '.mov', '.webm'];

class Fail extends Error {}
const fail = (m) => { throw new Fail(m); };
const log = (...a) => console.log(...a);

const HELP = `用法：node animate.mjs <指令> [選項]

  doctor                 檢查 Node、Playwright、Chromium、WebGL、FFmpeg
  init <資料夾>          建立空白專案（不覆寫非空資料夾）
  validate               檢查 timeline.json
  still --at 1,2.5       試拍指定秒數，並產生總覽圖
  verify [--at 1,2.5]    確認同一秒重畫結果相同（平行渲染的前提）
  render                 逐格渲染，可中斷續傳
  sync                   量測旁白長度，寫回 timeline.json 的 cue.end
  mix                    混合旁白、配樂、音效，輸出 out/mix.wav
  encode                 合成 MP4
  check [檔案]           檢查成品規格、黑畫面、音量

共用選項：
  --dir <資料夾>   專案位置（預設目前資料夾）    --page <檔案>   預設 index.html
  --out <資料夾>   輸出位置（預設 <專案>/out）   --width --height --fps --duration  覆寫設定
render／still：--scale 0.5（低解析預覽） --workers 3 --format jpg|png --quality 93 --gpu
encode：--name video.mp4 --audio <檔案> --no-audio --crf 18 --preset medium --force`;

const FLAGS = new Set(['gpu', 'force', 'no-audio']);
const OPTS = new Set(['dir', 'page', 'out', 'width', 'height', 'fps', 'duration', 'at', 'scale', 'workers', 'format', 'quality', 'name', 'audio', 'crf', 'preset']);
function parse(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    const [k, inline] = a.slice(2).split(/=(.*)/s);
    if (FLAGS.has(k)) o[k] = true;
    else if (OPTS.has(k)) { o[k] = inline ?? argv[++i]; if (o[k] === undefined) fail(`--${k} 缺少數值`); }
    else fail(`不認得的選項 --${k}`);
  }
  return o;
}

// ---------- 設定 ----------
function project(o) {
  const dir = path.resolve(o.dir || '.');
  if (!fs.existsSync(dir)) fail(`找不到專案資料夾 ${dir}`);
  const tf = path.join(dir, 'timeline.json');
  let tl = {};
  if (fs.existsSync(tf)) { try { tl = JSON.parse(fs.readFileSync(tf, 'utf8')); } catch (e) { fail(`timeline.json 格式錯誤：${e.message}`); } }
  const c = {};
  for (const k of ['width', 'height', 'fps', 'duration']) {
    c[k] = Number(o[k] ?? tl[k]);
    if (!(c[k] > 0) || !Number.isFinite(c[k])) fail(`缺少有效的 ${k}：請寫在 timeline.json 或加上 --${k}`);
  }
  for (const k of ['width', 'height']) if (!Number.isInteger(c[k]) || c[k] % 2) fail(`${k} 必須是偶數整數（H.264 yuv420p 限制）`);
  if (!Number.isInteger(c.fps)) fail('fps 必須是整數');
  const frames = Math.round(c.duration * c.fps);
  if (Math.abs(frames / c.fps - c.duration) > 1e-6) fail('duration × fps 必須是整數格');
  return { dir, tf, tl, c, frames, page: o.page || 'index.html', out: path.resolve(o.out || path.join(dir, 'out')) };
}

function problems({ tl, c }) {
  const bad = [], id = new Set();
  let end = 0;
  (tl.scenes || []).forEach((s, i) => {
    if (!s.id) bad.push(`scenes[${i}] 缺少 id`);
    if (!(s.end > s.start)) bad.push(`場景 ${s.id} 的 end 必須大於 start`);
    if (Math.abs(s.start - end) > 1e-6) bad.push(`場景 ${s.id} 從 ${s.start} 開始，但前一段在 ${end} 結束（有空隙或重疊）`);
    end = s.end;
  });
  if (tl.scenes?.length && Math.abs(end - c.duration) > 1e-6) bad.push(`最後一個場景在 ${end} 結束，影片長度是 ${c.duration}`);
  let prev = null;
  (tl.cues || []).forEach((q, i) => {
    if (!/^[\w-]+$/.test(q.id || '')) bad.push(`cues[${i}] 的 id 只能用英數、底線、連字號`);
    if (id.has(q.id)) bad.push(`cue id 重複：${q.id}`); id.add(q.id);
    if (!(q.start >= 0) || !(q.end > q.start)) bad.push(`cue ${q.id} 的 start／end 無效`);
    if (q.end > c.duration + 1e-6) bad.push(`cue ${q.id} 超出影片長度`);
    if (prev && q.start < prev.end - 1e-6) bad.push(`cue ${q.id} 與 ${prev.id} 重疊`);
    prev = q;
  });
  (tl.sfx || []).forEach((s, i) => { if (!(s.t >= 0 && s.t < c.duration)) bad.push(`sfx[${i}] 的 t 無效`); if (!s.file) bad.push(`sfx[${i}] 缺少 file`); });
  return bad;
}
function assertValid(p) { const b = problems(p); if (b.length) fail('timeline.json 有問題：\n  - ' + b.join('\n  - ')); }

// 內容雜湊：程式或設定一改就換新的格圖資料夾，不會混到舊圖
function digest(p, extra) {
  const h = createHash('sha256').update(JSON.stringify([p.c, p.page, extra]));
  const walk = (d, rel) => fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).forEach((e) => {
    const f = path.join(d, e.name), r = rel + '/' + e.name;
    if (e.name === 'node_modules' || e.name.startsWith('.') || path.resolve(f) === p.out || r === '/out') return;
    if (e.isDirectory()) return walk(f, r);
    if (!e.isFile() || [...AUDIO, ...VIDEO, '.md'].includes(path.extname(e.name).toLowerCase())) return;
    h.update(r).update(fs.readFileSync(f));
  });
  walk(p.dir, '');
  return h.digest('hex').slice(0, 10);
}

// ---------- 執行外部程式 ----------
function run(cmd, args, { quiet } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error) fail(`無法執行 ${cmd}：${r.error.code === 'ENOENT' ? '尚未安裝，或不在 PATH' : r.error.message}`);
  if (r.status !== 0 && !quiet) fail(`${cmd} 失敗：\n${r.stderr.slice(-1500)}`);
  return r;
}
const seconds = (f) => Number(run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).stdout);

// ---------- 瀏覽器 ----------
async function playwright(dir) {
  const bases = [path.join(dir, 'x.js'), path.join(HERE, 'x.js')];
  const g = spawnSync('npm root -g', { shell: true, encoding: 'utf8' });
  if (g.status === 0) bases.push(path.join(g.stdout.trim(), 'x.js'));
  for (const r of (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)) bases.push(path.join(r, 'x.js'));
  for (const b of bases) for (const n of ['playwright', 'playwright-core', '@playwright/test']) {
    let f; try { f = createRequire(b).resolve(n); } catch { continue; }
    const m = await import(pathToFileURL(f).href);
    const chromium = m.chromium || m.default?.chromium;
    if (chromium) return { chromium, from: f };
  }
  return fail('找不到 Playwright。請在專案資料夾執行：npm install --no-save playwright && npx playwright install chromium');
}
async function launch(o, dir) {
  const { chromium } = await playwright(dir);
  const args = o.gpu ? ['--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  const exe = process.env.ANIMATE_CHROMIUM;
  try { return await chromium.launch({ args, ...(exe && { executablePath: exe }) }); }
  catch (e) { return fail(`Chromium 無法啟動：${e.message.split('\n')[0]}\n可執行 npx playwright install chromium，或以 ANIMATE_CHROMIUM 指定路徑`); }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary' };
function serve(root) {
  const s = http.createServer((q, r) => {
    let f;
    try { f = path.resolve(root, '.' + path.posix.normalize('/' + decodeURIComponent(q.url.split('?')[0]))); } catch { r.writeHead(400).end(); return; }
    if (f.endsWith('favicon.ico')) { r.writeHead(204).end(); return; }
    if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(r);
  });
  return new Promise((ok, no) => { s.on('error', no); s.listen(0, '127.0.0.1', () => ok(s)); });
}

async function openPage(browser, p, port, scale) {
  const page = await browser.newPage({ viewport: { width: p.c.width, height: p.c.height }, deviceScaleFactor: scale });
  const errs = [];
  page.on('pageerror', (e) => errs.push('程式錯誤：' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && log('  [console]', m.text()));
  page.on('response', (r) => r.status() >= 400 && errs.push(`載入失敗 ${r.status()}：${new URL(r.url()).pathname}`));
  const origin = `http://127.0.0.1:${port}`;
  await page.route((u) => u.protocol.startsWith('http') && u.origin !== origin, (r) => { errs.push('已阻擋外部連線（素材請放進專案）：' + r.request().url()); return r.abort(); });
  await page.addInitScript((c) => { window.ANIMATE = c; }, { ...p.c });
  await page.goto(`${origin}/${p.page}`);
  const t0 = Date.now();
  while (!(await page.evaluate(() => window.ready === true && typeof window.draw === 'function'))) {
    if (errs.length) fail(errs.join('\n'));
    if (Date.now() - t0 > 60000) fail('等候 60 秒，頁面仍未設定 window.ready = true 與 window.draw(t)');
    await new Promise((r) => setTimeout(r, 50));
  }
  return { page, errs };
}
async function shoot({ page, errs }, t, opt) {
  await page.evaluate(async (t) => {
    await window.draw(t);
    void document.body.offsetHeight; // 觸發版面計算，讓子集字型開始下載
    for (let i = 0; i < 5 && document.fonts.status === 'loading'; i++) { await document.fonts.ready; await window.draw(t); void document.body.offsetHeight; }
  }, t);
  if (errs.length) fail(`t=${t}：\n${errs.join('\n')}`);
  return page.screenshot({ ...opt, animations: 'allow' });
}
const shotOpt = (o) => {
  const f = o.format || 'jpg';
  if (!['jpg', 'png'].includes(f)) fail('--format 只支援 jpg 或 png');
  return { ext: f, opt: f === 'png' ? { type: 'png' } : { type: 'jpeg', quality: Number(o.quality || 93) } };
};
const scaleOf = (o, p) => {
  const s = Number(o.scale || 1);
  if (!(s > 0 && s <= 4)) fail('--scale 必須介於 0 到 4');
  for (const k of ['width', 'height']) if (Math.abs((p.c[k] * s) % 2) > 1e-9) fail(`--scale ${s} 會讓 ${k} 變成奇數或小數，請換一個比例`);
  return s;
};
const times = (o, p, def) => {
  const a = (o.at ? String(o.at).split(',') : def).map(Number);
  a.forEach((t) => { if (!(t >= 0 && t < p.c.duration)) fail(`秒數 ${t} 不在 0 到 ${p.c.duration} 之間`); });
  return a;
};
async function withPage(o, p, fn) {
  const s = await serve(p.dir); let b;
  try { b = await launch(o, p.dir); return await fn(b, s.address().port); } finally { await b?.close(); s.close(); }
}

// ---------- 指令 ----------
const C = {
  async doctor(o) {
    let ok = true;
    const row = (n, good, m) => { ok &&= good; log(`${good ? '✓' : '✗'} ${n}：${m}`); };
    row('Node', Number(process.versions.node.split('.')[0]) >= 20, process.version + '（需 20 以上）');
    try { const r = run(FFMPEG, ['-hide_banner', '-encoders']); row('FFmpeg', /libx264/.test(r.stdout), /libx264/.test(r.stdout) ? '含 libx264' : '缺少 libx264'); } catch (e) { row('FFmpeg', false, e.message); }
    try { run(FFPROBE, ['-version']); row('FFprobe', true, '可用'); } catch (e) { row('FFprobe', false, e.message); }
    try {
      const dir = path.resolve(o.dir || '.'), { from } = await playwright(dir); row('Playwright', true, from);
      const b = await launch(o, dir);
      try {
        const g = await (await b.newPage()).evaluate(() => { const x = document.createElement('canvas').getContext('webgl2'); if (!x) return null; const e = x.getExtension('WEBGL_debug_renderer_info'); return e ? x.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'WebGL2'; });
        row('Chromium', true, b.version()); row('WebGL2', !!g, g || '不可用（2D 動畫仍可製作）');
      } finally { await b.close(); }
    } catch (e) { row('瀏覽器', false, e.message); }
    if (!ok) fail('環境檢查未通過');
  },

  async init(o) {
    const d = path.resolve(o._[0] || fail('請指定資料夾，例如：init my-film'));
    if (fs.existsSync(d) && fs.readdirSync(d).length) fail(`${d} 不是空資料夾，為避免覆寫已停止`);
    fs.cpSync(path.join(HERE, '../assets/starter'), d, { recursive: true });
    fs.renameSync(path.join(d, 'gitignore'), path.join(d, '.gitignore'));
    const f = path.join(d, 'timeline.json'), tl = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const k of ['width', 'height', 'fps', 'duration']) if (o[k]) tl[k] = Number(o[k]);
    tl.scenes = [{ id: 'main', start: 0, end: tl.duration }];
    fs.writeFileSync(f, JSON.stringify(tl, null, 2) + '\n');
    log(`已建立 ${d}（${tl.width}×${tl.height}、${tl.fps}fps、${tl.duration} 秒）`);
  },

  async validate(o) { const p = project(o); assertValid(p); log(`timeline 正常：${p.c.width}×${p.c.height}、${p.c.fps}fps、${p.c.duration} 秒、${p.frames} 格、${(p.tl.scenes || []).length} 個場景、${(p.tl.cues || []).length} 句字幕`); },

  async still(o) {
    const p = project(o); assertValid(p);
    const at = times(o, p, [.1, .3, .5, .7, .9].map((k) => k * p.c.duration)), { ext, opt } = shotOpt(o), dir = path.join(p.out, 'stills');
    fs.mkdirSync(dir, { recursive: true });
    await withPage(o, p, async (b, port) => {
      const pg = await openPage(b, p, port, scaleOf(o, p));
      for (const [i, t] of at.entries()) { const f = path.join(dir, String(i).padStart(3, '0') + '.' + ext); fs.writeFileSync(f, await shoot(pg, t, opt)); log(`t=${t} → ${f}`); }
    });
    const cols = Math.min(at.length, p.c.width > p.c.height ? 3 : 5), sheet = path.join(dir, 'sheet.jpg');
    run(FFMPEG, ['-v', 'error', '-y', '-start_number', '0', '-i', path.join(dir, `%03d.${ext}`), '-vf', `scale=${p.c.width > p.c.height ? 640 : 360}:-2,tile=${cols}x${Math.ceil(at.length / cols)}:nb_frames=${at.length}:padding=6`, '-frames:v', '1', sheet]);
    log('總覽圖：' + sheet);
  },

  async verify(o) {
    const p = project(o); assertValid(p);
    const at = times(o, p, [.2, .5, .8].map((k) => k * p.c.duration));
    await withPage(o, p, async (b, port) => {
      const sc = scaleOf(o, p), x = await openPage(b, p, port, sc), y = await openPage(b, p, port, sc);
      const sha = async (pg, t) => createHash('sha256').update(await shoot(pg, t, { type: 'png' })).digest('hex');
      for (const t of at) {
        const first = await sha(x, t); await shoot(x, p.c.duration - 1 / p.c.fps, { type: 'png' }); await shoot(x, 0, { type: 'png' });
        if (first !== await sha(x, t)) fail(`t=${t}：跳到其他時間再回來，畫面不同。draw(t) 不可累加狀態或使用 Date.now()`);
        if (first !== await sha(y, t)) fail(`t=${t}：重新載入後畫面不同。亂數請用固定種子`);
        log(`t=${t} 一致`);
      }
    });
  },

  async render(o) {
    const p = project(o); assertValid(p);
    const { ext, opt } = shotOpt(o), sc = scaleOf(o, p), key = digest(p, [ext, opt, sc, !!o.gpu]), dir = path.join(p.out, `frames-${key}`);
    fs.mkdirSync(dir, { recursive: true });
    const name = (i) => path.join(dir, String(i).padStart(6, '0') + '.' + ext);
    const todo = []; for (let i = 0; i < p.frames; i++) if (!fs.existsSync(name(i))) todo.push(i);
    const n = Math.max(1, Math.min(Number(o.workers || Math.min(3, os.cpus().length - 1)), todo.length || 1));
    log(`${p.frames} 格，已有 ${p.frames - todo.length} 格，使用 ${n} 個瀏覽器 → ${dir}`);
    const t0 = Date.now(); let done = 0, next = 0, stop = false, shown = 0;
    if (todo.length) {
      const s = await serve(p.dir);
      try {
        const rs = await Promise.allSettled([...Array(n)].map(async () => {
          let b;
          try {
            b = await launch(o, p.dir); const pg = await openPage(b, p, s.address().port, sc);
            while (!stop && next < todo.length) {
              const i = todo[next++], f = name(i); fs.writeFileSync(f + '.tmp', await shoot(pg, i / p.c.fps, opt)); fs.renameSync(f + '.tmp', f); done++;
              if (Date.now() - shown > 15000) { shown = Date.now(); const e = (shown - t0) / 1000; log(`  ${done}/${todo.length}，${(done / e).toFixed(1)} 格/秒，剩約 ${Math.round((todo.length - done) / (done / e))} 秒`); }
            }
          } catch (e) { stop = true; throw e; } finally { await b?.close(); }
        }));
        const bad = rs.find((r) => r.status === 'rejected'); if (bad) throw bad.reason;
      } finally { s.close(); }
    }
    fs.writeFileSync(path.join(p.out, 'render.json'), JSON.stringify({ frames: path.basename(dir), ext, count: p.frames, ...p.c, scale: sc, key }, null, 2));
    log(`渲染完成，${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
  },

  async sync(o) {
    const p = project(o); let n = 0;
    for (const q of p.tl.cues || []) { const f = voiceFile(p, q.id); if (!f) continue; const d = seconds(f); q.end = Math.round((q.start + d) * 1000) / 1000; n++; log(`${q.id}  ${q.start} → ${q.end}（${d.toFixed(2)} 秒）`); }
    if (!n) fail('audio/voice/ 裡沒有對應 cue id 的旁白');
    fs.writeFileSync(p.tf, JSON.stringify(p.tl, null, 2) + '\n'); assertValid(p); log(`已更新 ${n} 句`);
  },

  async mix(o) {
    const p = project(o); assertValid(p); fs.mkdirSync(p.out, { recursive: true });
    const D = p.c.duration, FMT = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
    const at = (t) => `adelay=${Math.round(t * 1000)}:all=1`, fit = `apad=whole_dur=${D},atrim=0:${D}`;
    const stem = (items, f) => {
      const g = items.map((x, i) => `[${i}:a]${FMT},volume=${x.gain ?? 1},${at(x.t)}[a${i}]`).join(';');
      run(FFMPEG, ['-v', 'error', '-y', ...items.flatMap((x) => ['-i', x.file]), '-filter_complex', `${g};${items.map((_, i) => `[a${i}]`).join('')}amix=inputs=${items.length}:normalize=0,${fit}[o]`, '-map', '[o]', '-ar', '48000', '-c:a', 'pcm_f32le', f]);
    };
    const voice = (p.tl.cues || []).map((q) => ({ q, t: q.start, file: voiceFile(p, q.id) })).filter((x) => x.file);
    voice.forEach((x, i) => { const e = x.t + seconds(x.file), nx = voice[i + 1]; if (nx && e > nx.t + .01) fail(`旁白 ${x.q.id} 到 ${e.toFixed(2)} 秒才結束，蓋到 ${nx.q.id}`); if (e > D + .01) fail(`旁白 ${x.q.id} 超出影片長度`); x.e = e; });
    const bed = []; const music = AUDIO.map((e) => path.join(p.dir, 'audio', 'music' + e)).find((f) => fs.existsSync(f));
    if (music) bed.push({ file: music, t: 0, gain: p.tl.mix?.musicGain ?? .5 });
    for (const s of p.tl.sfx || []) { const f = path.resolve(p.dir, s.file); if (!fs.existsSync(f)) fail(`找不到音效 ${s.file}`); bed.push({ file: f, t: s.t, gain: s.gain }); }
    if (!voice.length && !bed.length) fail('沒有音檔：請放 audio/voice/<cue id>.wav、audio/music.wav，或在 sfx 指定檔案');
    const V = path.join(p.out, 'stem-voice.wav'), B = path.join(p.out, 'stem-bed.wav'), M = path.join(p.out, 'mix.wav');
    if (voice.length) stem(voice, V); if (bed.length) stem(bed, B);
    if (voice.length && bed.length) {
      const T = path.join(p.out, 'stem-bed-ducked.wav');
      run(FFMPEG, ['-v', 'error', '-y', '-i', B, '-i', V, '-filter_complex', '[0:a][1:a]sidechaincompress=threshold=0.01:ratio=6:attack=40:release=450[o]', '-map', '[o]', '-c:a', 'pcm_f32le', T]);
      const lv = (f, x) => Number(run(FFMPEG, ['-hide_banner', '-ss', String(x.t), '-t', String(x.e - x.t), '-i', f, '-af', 'volumedetect', '-f', 'null', '-']).stderr.match(/mean_volume: (-?[\d.]+)/)?.[1] ?? -91);
      const gap = Math.min(...voice.map((x) => lv(V, x) - lv(T, x)));
      log(`旁白比配樂至少大聲 ${gap.toFixed(1)} dB`); if (gap < 8) log('⚠ 低於 8 dB，旁白可能被蓋過：請調低 mix.musicGain 或 sfx 的 gain');
      run(FFMPEG, ['-v', 'error', '-y', '-i', V, '-i', T, '-filter_complex', `[0:a][1:a]amix=inputs=2:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=11,${fit}[o]`, '-map', '[o]', '-ar', '48000', M]);
    } else run(FFMPEG, ['-v', 'error', '-y', '-i', voice.length ? V : B, '-af', `loudnorm=I=${voice.length ? -15 : -18}:TP=-1.5:LRA=11,${fit}`, '-ar', '48000', M]);
    log('混音：' + M);
  },

  async encode(o) {
    const p = project(o), rf = path.join(p.out, 'render.json'); if (!fs.existsSync(rf)) fail('尚未渲染，請先執行 render');
    const r = JSON.parse(fs.readFileSync(rf, 'utf8')), dir = path.join(p.out, r.frames);
    if (r.key !== digest(p, [r.ext, shotOpt({ ...o, format: r.ext }).opt, r.scale, !!o.gpu])) fail('程式、設定或渲染選項在渲染後改過，請重新執行 render（並使用相同的 --quality／--gpu）');
    const n = fs.readdirSync(dir).filter((f) => f.endsWith('.' + r.ext)).length; if (n !== r.count) fail(`應有 ${r.count} 格，實際 ${n} 格，請重新執行 render 續傳`);
    const f = path.resolve(p.out, o.name || 'video.mp4'); if (fs.existsSync(f) && !o.force) fail(`${f} 已存在，請用 --name 換檔名，或加 --force 覆寫`);
    const mix = path.join(p.out, 'mix.wav'), a = o['no-audio'] ? null : o.audio ? path.resolve(o.audio) : fs.existsSync(mix) ? mix : null;
    if (a && !fs.existsSync(a)) fail(`找不到音檔 ${a}`);
    run(FFMPEG, ['-v', 'error', '-y', '-framerate', String(r.fps), '-i', path.join(dir, `%06d.${r.ext}`), ...(a ? ['-i', a] : []), '-t', String(r.duration),
      '-c:v', 'libx264', '-preset', o.preset || 'medium', '-crf', String(o.crf || 18), '-pix_fmt', 'yuv420p', '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      ...(a ? ['-af', `apad=whole_dur=${r.duration}`, '-c:a', 'aac', '-b:a', '192k'] : []), '-movflags', '+faststart', f]);
    log(`影片：${f}${a ? '' : '（無聲）'}`);
  },

  async check(o) {
    const p = project(o), f = path.resolve(o._[0] || path.join(p.out, o.name || 'video.mp4')); if (!fs.existsSync(f)) fail(`找不到 ${f}`);
    const j = JSON.parse(run(FFPROBE, ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', f]).stdout), v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
    const sc = Number(o.scale || 1), bad = [], eq = (n, x, y, e = 0) => { const g = Math.abs(x - y) <= e; log(`${g ? '✓' : '✗'} ${n}：${x}${g ? '' : `（應為 ${y}）`}`); if (!g) bad.push(n); };
    eq('寬', v.width, p.c.width * sc); eq('高', v.height, p.c.height * sc); eq('格數', Number(v.nb_read_packets), p.frames); eq('長度', Number(j.format.duration), p.c.duration, 1.5 / p.c.fps);
    const b = run(FFMPEG, ['-hide_banner', '-i', f, '-vf', 'blackdetect=d=0.5:pix_th=0.04', '-an', '-f', 'null', '-']).stderr.match(/black_start:\S+ black_end:\S+/g) || []; log(b.length ? '⚠ 黑畫面：' + b.join('；') : '✓ 沒有超過 0.5 秒的黑畫面');
    if (a) { const e = run(FFMPEG, ['-hide_banner', '-nostats', '-i', f, '-af', 'ebur128=peak=true:framelog=quiet', '-vn', '-f', 'null', '-']).stderr; log(`✓ 音訊 ${a.codec_name}，${e.match(/I:\s+(\S+ LUFS)/)?.[1]}，峰值 ${e.match(/Peak:\s+(\S+ dBFS)/)?.[1]}`); } else log('・無聲影片');
    if (bad.length) fail('成品規格不符：' + bad.join('、'));
  },
};
function voiceFile(p, id) { return AUDIO.map((e) => path.join(p.dir, 'audio', 'voice', id + e)).find((f) => fs.existsSync(f)); }

try {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || ['help', '--help', '-h'].includes(cmd)) log(HELP);
  else if (!Object.hasOwn(C, cmd)) fail(`沒有「${cmd}」指令\n\n${HELP}`);
  else await C[cmd](parse(rest));
} catch (e) { console.error(e instanceof Fail ? '錯誤：' + e.message : e); process.exitCode = 1; }
