// 角度: 12 點方向 = 0,順時針,範圍 [0, 360)
export function handAngles(h12, m) {
  return { hour: (h12 % 12) * 30 + m * 0.5, minute: m * 6 };
}

export function angleToMinute(deg) {
  return Math.round(deg / 6) % 60;
}

export function angleToHour(deg) {
  return Math.round(deg / 30) % 12 || 12;
}

// dx, dy 為螢幕座標(dy 向下為正),相對時鐘中心
export function pointToAngle(dx, dy) {
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

export function nowToClock(now) {
  const d = new Date(now);
  const h = d.getHours();
  return { h12: h % 12 || 12, m: d.getMinutes(), pm: h >= 12 };
}

export function resolveClockTime({ h12, m, pm }, now) {
  const d = new Date(now);
  d.setHours((h12 % 12) + (pm ? 12 : 0), m, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

const pad2 = (n) => String(n).padStart(2, '0');

// 12 小時制 hh:mm(補零)
export function formatHM(h12, m) {
  return `${pad2(h12)}:${pad2(m)}`;
}

// 「今天/明天 上午/下午 hh:mm 回來」: 讓「已過的時間 → 明天」看得見
export function returnLabel(target, now) {
  const t = new Date(target);
  const n = new Date(now);
  const sameDay = t.getFullYear() === n.getFullYear() && t.getMonth() === n.getMonth()
    && t.getDate() === n.getDate();
  const c = nowToClock(target);
  return `${sameDay ? '今天' : '明天'} ${c.pm ? '下午' : '上午'} ${formatHM(c.h12, c.m)} 回來`;
}
