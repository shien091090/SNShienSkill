// 隱藏區與設定用的純函式: 剩餘時間、完成時間、設定值夾限

const DAY = 24 * 3600_000;
const pad2 = (n) => String(n).padStart(2, '0');

/** 待通知的剩餘時間: 未滿 1 小時「12:34 後」, 1 小時以上「1 小時 05 分後」(秒數無條件進位) */
export function formatRemaining(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h >= 1) return `${h} 小時 ${pad2(m)} 分後`;
  return `${m}:${pad2(s)} 後`;
}

function dayStart(t) {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** 已完成的完成時間: 「今天 14:32」「昨天 09:10」, 更早「12/08 18:00」(24 小時制, 本地時間) */
export function formatDoneTime(completedAt, now) {
  const d = new Date(completedAt);
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const days = Math.round((dayStart(now) - dayStart(completedAt)) / DAY);
  if (days === 0) return `今天 ${hm}`;
  if (days === 1) return `昨天 ${hm}`;
  return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${hm}`;
}

export const DEFAULT_SETTINGS = Object.freeze({ scale: 100, opacity: 100, autoStart: true, sound: true });

const LIMITS = { scale: [70, 150], opacity: [20, 100] };

/** 把滑桿值夾在範圍內並對齊每格 5 */
export function clampSetting(key, value) {
  const [lo, hi] = LIMITS[key];
  const n = Number.isFinite(value) ? value : DEFAULT_SETTINGS[key];
  return Math.min(hi, Math.max(lo, Math.round(n / 5) * 5));
}

/** 套用部分設定(數值會夾限), 回傳新 state */
export function updateSettings(state, patch) {
  const next = { ...DEFAULT_SETTINGS, ...state.settings };
  for (const [k, v] of Object.entries(patch)) {
    if (k in LIMITS) next[k] = clampSetting(k, v);
    else if (k === 'autoStart' || k === 'sound') next[k] = v === true;
  }
  return { ...state, settings: next };
}
