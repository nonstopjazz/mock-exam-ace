// 這只是測試畫面，請依主題整個改寫；可換成 SVG、DOM、Canvas、Three.js 或混用。
// 唯一約定：window.draw(秒) 畫出該時刻的完整畫面，準備好後設定 window.ready = true。
import { progress, smooth, lerp } from './lib.js';

const { width, height, duration } = window.ANIMATE; // 由工具注入，不要寫死解析度
const stage = document.getElementById('stage');
stage.width = width;
stage.height = height;
const g = stage.getContext('2d');

window.draw = (t) => {
  const k = smooth(progress(t, 0, duration)), u = Math.min(width, height);
  g.fillStyle = '#15181c';
  g.fillRect(0, 0, width, height);
  g.fillStyle = '#e8e4da';
  g.beginPath();
  g.arc(lerp(0.2, 0.8, k) * width, height / 2, u * 0.08, 0, Math.PI * 2);
  g.fill();
};
window.ready = true;
