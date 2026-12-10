import fs from 'node:fs';
import { emptyState } from '../core/model.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function normalize(raw) {
  const d = emptyState();
  if (!isObj(raw)) return d;
  return {
    ...d,
    ...raw,
    tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
    completed: Array.isArray(raw.completed) ? raw.completed : [],
    settings: { ...d.settings, ...(isObj(raw.settings) ? raw.settings : {}) },
    ui: { ...d.ui, ...(isObj(raw.ui) ? raw.ui : {}) },
  };
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * 讀存檔。回傳 { state, writable }。
 * - 檔案不存在 → 空狀態, 可寫
 * - JSON 壞掉 → 原檔改名成 .bak, 空狀態, 可寫
 * - 其他讀取錯誤(防毒、雲端同步鎖住檔案…)→ 短暫重試; 還是失敗就用空狀態繼續跑,
 *   但 writable = false: 這次執行期間絕不寫檔, 避免空狀態蓋掉真正的資料
 * opts: { readFile?, retries?(總嘗試次數), delayMs?, log? }(測試注入用)
 */
export function openStore(file, opts = {}) {
  const { readFile = fs.readFileSync, retries = 5, delayMs = 200, log = console.error } = opts;
  let text;
  for (let i = 1; ; i++) {
    try {
      text = readFile(file, 'utf8');
      break;
    } catch (err) {
      if (err?.code === 'ENOENT') return { state: emptyState(), writable: true };
      if (i >= retries) {
        log('load failed, writes disabled for this session', err);
        return { state: emptyState(), writable: false };
      }
      sleepSync(delayMs);
    }
  }
  try {
    return { state: normalize(JSON.parse(text)), writable: true };
  } catch {
    try { fs.renameSync(file, file + '.bak'); } catch { /* ignore */ }
    return { state: emptyState(), writable: true };
  }
}

export function load(file, opts) {
  return openStore(file, opts).state;
}

export function save(file, state) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, file);
}
