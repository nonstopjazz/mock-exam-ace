// 執行：node --test .claude/skills/animate/tests/smoke.mjs（需要 Chromium 與 FFmpeg，約一分鐘內）
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/animate.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), '動畫 test-')); // 刻意包含中文與空白
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (...a) => { const r = spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
const ok = (...a) => { const r = run(...a); assert.equal(r.code, 0, r.out); return r.out; };
const bad = (re, ...a) => { const r = run(...a); assert.equal(r.code, 1, r.out); assert.match(r.out, re); };
const make = (n, w, h, d = 1) => { const p = path.join(tmp, n); ok('init', p, '--width', w, '--height', h, '--fps', '10', '--duration', d); return p; };
const edit = (p, f) => { const x = path.join(p, 'timeline.json'), t = JSON.parse(fs.readFileSync(x, 'utf8')); f(t); fs.writeFileSync(x, JSON.stringify(t)); };
const tone = (f, s, hz) => { fs.mkdirSync(path.dirname(f), { recursive: true }); assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=${hz}:duration=${s}`, f]).status, 0); };

test('直式與橫式都能從空白專案做出影片', () => {
  for (const [w, h] of [[320, 180], [180, 320]]) {
    const p = make(`v${w}`, w, h);
    ok('verify', '--dir', p); ok('still', '--dir', p, '--at', '0,0.5'); ok('render', '--dir', p, '--workers', '2');
    assert.match(ok('render', '--dir', p), /已有 10 格/); // 續傳
    ok('encode', '--dir', p); ok('check', '--dir', p);
    bad(/已存在/, 'encode', '--dir', p);
  }
});
test('改過程式後不會沿用舊格圖', () => {
  const p = path.join(tmp, 'v320'); fs.appendFileSync(path.join(p, 'film.js'), '\n// changed\n');
  bad(/重新執行 render/, 'encode', '--dir', p, '--force'); assert.match(ok('render', '--dir', p), /已有 0 格/);
});
test('低解析預覽', () => { const p = make('half', 320, 180); ok('render', '--dir', p, '--scale', '0.5'); ok('encode', '--dir', p); ok('check', '--dir', p, '--scale', '0.5'); });
test('旁白、配樂、音效由同一份時間軸混音', () => {
  const p = make('audio', 160, 90, 3);
  edit(p, (t) => { t.cues = [{ id: 'a', start: 0.2, end: 0.5, text: '一' }, { id: 'b', start: 1.6, end: 2, text: '二' }]; t.sfx = [{ t: 1, file: 'audio/hit.wav', gain: 0.1 }]; t.mix = { musicGain: 0.2 }; });
  tone(path.join(p, 'audio/voice/a.wav'), 1, 300); tone(path.join(p, 'audio/voice/b.wav'), 1, 300); tone(path.join(p, 'audio/music.wav'), 5, 110); tone(path.join(p, 'audio/hit.wav'), 0.2, 80);
  ok('sync', '--dir', p); assert.equal(JSON.parse(fs.readFileSync(path.join(p, 'timeline.json'))).cues[0].end, 1.2);
  const db = Number(ok('mix', '--dir', p).match(/大聲 (-?[\d.]+) dB/)[1]); assert.ok(db > 8, `只差 ${db} dB`);
  ok('render', '--dir', p); ok('encode', '--dir', p); assert.match(ok('check', '--dir', p), /LUFS/);
  tone(path.join(p, 'audio/voice/a.wav'), 1.8, 300); bad(/蓋到/, 'mix', '--dir', p);
});
test('錯誤會停止並說明原因', () => {
  const p = make('err', 160, 90);
  bad(/不是空資料夾/, 'init', p); bad(/偶數/, 'validate', '--dir', p, '--width', '161'); bad(/不認得/, 'render', '--dir', p, '--foo');
  const film = path.join(p, 'film.js'), src = fs.readFileSync(film, 'utf8');
  fs.writeFileSync(film, src.replace("'#e8e4da'", "'hsl('+Math.random()*360+' 80% 50%)'")); bad(/畫面不同/, 'verify', '--dir', p);
  fs.writeFileSync(film, src.replace('const k =', 'null.x; const k =')); bad(/null/, 'render', '--dir', p);
  fs.writeFileSync(film, "await fetch('https://example.com/a.png').catch(() => {});" + src); bad(/阻擋外部連線/, 'still', '--dir', p);
  edit(p, (t) => { t.cues = [{ id: 'a', start: 0, end: 0.6 }, { id: 'b', start: 0.5, end: 0.9 }]; }); bad(/重疊/, 'validate', '--dir', p);
});
