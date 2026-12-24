import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";

/**
 * 疊在影片上的學生專屬浮水印：名字 · 帳號 ID 前 8 碼 · 現在時間。
 *
 * 目的不是「讓人錄不了」——那做不到——而是讓錄下來的畫面帶著錄的人自己的身分。
 * 影片外流時，管理員用 ID 前 8 碼就能在使用者目錄裡找到是誰。
 *
 * 🛑 這一層只在【網站自己的頁面】上。播放器自己的全螢幕、子母畫面會把影片
 *    帶離這個頁面，浮水印就不見了。所以 LessonPlayer 關掉了 iframe 的
 *    allowFullScreen 與 picture-in-picture，改用自己的全螢幕（整個外框一起放大）。
 *
 * 🛑 pointer-events-none：浮水印絕不能擋到播放器的按鈕。
 *
 * ⚠️ 會用開發者工具的人可以把它刪掉。這是嚇阻與追查，不是 DRM。
 */

/** 換位置的間隔。太快會干擾看片，太慢錄影的人容易裁掉 */
const MOVE_EVERY_MS = 8000;

/**
 * left = x% 再往左移自己寬度的 x%：x=0 貼左、x=100 貼右，文字永遠完整在框內，
 * 手機上窄畫面也不會被裁掉。上下同理。兩邊各留 4% 避免貼邊。
 */
function randomPosition() {
  const x = 4 + Math.random() * 92;
  const y = 4 + Math.random() * 92;
  return { left: `${x}%`, top: `${y}%`, transform: `translate(-${x}%, -${y}%)` };
}

function formatNow(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function VideoWatermark() {
  const { user } = useAuth();
  const [pos, setPos] = useState(randomPosition);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => {
      setPos(randomPosition());
      setNow(new Date());
    }, MOVE_EVERY_MS);
    return () => clearInterval(t);
  }, []);

  const label = useMemo(() => {
    if (!user) return null;
    const meta = user.user_metadata ?? {};
    const name: string =
      meta.full_name || meta.name || (user.email ? user.email.split("@")[0] : "");
    return [name, user.id.slice(0, 8)].filter(Boolean).join(" · ");
  }, [user]);

  if (!label) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 select-none overflow-hidden"
    >
      {/* 白字加深色陰影：不管影片畫面是亮是暗都讀得到，但夠淡、不擋內容 */}
      <div
        className="absolute whitespace-nowrap text-xs font-medium text-white/50 transition-all duration-1000 [text-shadow:0_1px_2px_rgb(0_0_0/0.6)] motion-reduce:transition-none sm:text-sm"
        style={pos}
      >
        {label} · {formatNow(now)}
      </div>
    </div>
  );
}
