// 狀態容器: 讀檔、dispatch(套用 → 重畫 → 300ms 節流存檔)、定時 tick、滑鼠穿透判斷
import {
  emptyState, addTask, renameTask, deleteTask, completeTask, tick, clearNew,
} from '../core/model.js';
import { resetGrowth } from '../core/growth.js';
import { stageMap, addedIds, planEffects } from '../core/effects.js';
import { fx } from './fx.js';
import { sound } from './sound.js';
import { renderStack } from './cards.js';
import { attachDrag } from './dragdrop.js';
import { openAlarmMenu, closeAlarm } from './alarm.js';
import {
  initPanels, syncPanels, closePanels, toggleHidden, toggleSettings, collapse, showCollapsed,
} from './panels.js';

const TICK_MS = 15_000;
const SAVE_DELAY_MS = 300;

const demo = new URLSearchParams(location.search).get('demo');
// 示範模式才載入示範資料, 正式執行不會載入
const api = demo ? (await import('./demo.js')).demoApi(demo) : window.taskboard;
const root = document.getElementById('board');

let state = emptyState();
let saveTimer = null;
const collapsedMains = new Set(); // 收合中的主任務 id, 只存在記憶體(預設展開)
let renderPending = false;         // 拖曳中先不重畫, 放開後補畫
const drag = attachDrag(root, () => state, (fn) => dispatch(fn), {
  collapsed: collapsedMains,
  onRefreshHit: () => refreshHit(),
  onEnd: () => { if (renderPending) render(); },
  onDrop: (id) => fx.drop(cardOf(id)),
});

// ---------- 特效: 每次重畫比對前後, 一批最多每種音效一次 ----------
let prevStages = null;      // 上次畫面上各任務的成長階段; null = 還沒畫過(啟動載入不播特效)
const pendingAdd = [];      // 使用者剛新增的任務 id
const pendingWake = [];     // tick 剛叫回來的任務 id
const completing = new Set(); // 正在播完成動畫的任務 id(擋重複點擊)
const resetting = new Set();  // 剛雙擊重置成長的任務 id: 這次重畫不播成長特效與音效
sound.configure({ isEnabled: () => state.settings?.sound !== false });

const cardOf = (id) => root.querySelector(`.card[data-id="${CSS.escape(id)}"]`);

function playEffects(now) {
  const nextStages = stageMap(state, now);
  const plan = planEffects({
    prevStages, nextStages, added: pendingAdd.splice(0), woke: pendingWake.splice(0),
  });
  prevStages = nextStages;
  plan.evolve = plan.evolve.filter((id) => !resetting.has(id));
  resetting.clear();
  const visible = !document.body.dataset.view; // 收合成把手時看不到小卡
  if (visible) {
    for (const id of plan.add) fx.add(cardOf(id));
    for (const id of plan.wake) fx.wake(cardOf(id));
  }
  // 成長: 只播畫面上真的有那張卡的(收合中的子任務看不到)
  const grown = visible ? plan.evolve.map((id) => cardOf(id)?.querySelector('.growth')).filter(Boolean) : [];
  for (const icon of grown) fx.evolve(icon);
  for (const name of plan.sounds) {
    if (name === 'evolve' && !grown.length) continue;
    sound.play(name);
  }
}

export function getState() {
  return state;
}

export function dispatch(fn) {
  const next = fn(state);
  if (!next || next === state) return;
  state = next;
  render();
  scheduleSave();
}

export function render() {
  if (drag.isDragging()) { renderPending = true; return; }
  renderPending = false;
  const now = Date.now();
  renderStack(root, state, handlers, { now, collapsed: collapsedMains });
  // 不透明度只套在小卡欄(膠囊鈕、小卡、隱藏中按鈕); 彈出框與設定卡掛在 body 底下, 不受影響
  root.style.opacity = String((state.settings?.opacity ?? 100) / 100);
  syncPanels(state);
  playEffects(now);
  refreshHit();
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, SAVE_DELAY_MS);
}

// 立即存檔並等它完成(關閉程式前用)
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  return Promise.resolve(api.save(state));
}

function flushSave() {
  if (saveTimer == null) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  Promise.resolve(api.save(state)).catch((err) => console.error('save failed', err));
}

const mapTask = (s, id, f) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? f(t) : t)) });

export const handlers = {
  onAdd(title) {
    dispatch((s) => {
      const next = addTask(s, title, Date.now());
      pendingAdd.push(...addedIds(s.tasks, next.tasks));
      return next;
    });
  },
  // 先播完成動畫(印章、飛走、星星), 播完才真的完成; 動畫中同一張卡的操作一律忽略
  async onComplete(id, cardEl) {
    if (completing.has(id)) return;
    completing.add(id);
    sound.play('complete');
    try {
      await fx.complete(cardEl);
    } finally {
      completing.delete(id);
      dispatch((s) => completeTask(s, id, Date.now()));
      // 沒完成成功(動畫中被加了子任務等): 把飛走的卡重建回來
      if (state.tasks.some((t) => t.id === id) && cardEl?.isConnected) {
        cardEl.classList.remove('completing');
        cardEl.parentElement.dataset.sig = '';
        render();
      }
    }
  },
  onRename(id, title) { dispatch((s) => renameTask(s, id, title)); },
  onDelete(id) { collapsedMains.delete(id); dispatch((s) => deleteTask(s, id)); },
  onResetGrowth(id) {
    resetting.add(id);
    dispatch((s) => mapTask(s, id, (t) => resetGrowth(t, Date.now())));
    resetting.delete(id); // 沒有真的重畫(例如拖曳中延後)時也不要留到之後
  },
  onClearNew(id) { dispatch((s) => clearNew(s, id)); },
  onToggleExpand(id) {
    if (collapsedMains.has(id)) collapsedMains.delete(id);
    else collapsedMains.add(id);
    render();
  },
  onMoveBy(dx, dy) {
    // 事件座標是縮放後的 CSS px, 換回螢幕 px
    const k = (state.settings?.scale ?? 100) / 100;
    api.moveBy(Math.round(dx * k), Math.round(dy * k));
  },
  onCollapse() { collapse(); },
  onOpenSettings() { toggleSettings(); },
  onAlarm(taskId, cardEl) {
    closePanels(); // 彈出框一次只開一個
    openAlarmMenu(cardEl, taskId, dispatch, {
      popupSide: (need) => api.popupSide?.(need) ?? 'left',
      setExtraWidth: (px, side) => api.setExtraWidth?.(px, side),
      onRefreshHit: () => refreshHit(),
    });
  },
  onOpenHidden() { toggleHidden(); },
  onDragStart(taskId, cardEl, pointerEvent) { drag.start(taskId, cardEl, pointerEvent); },
  // 版面變了但游標沒動(關選單、關新增框、拖曳結束…)時重算滑鼠穿透
  onRefreshHit() { refreshHit(); },
};

// ---------- tick ----------

function doTick() {
  const { state: next, woke } = tick(state, Date.now());
  pendingWake.push(...woke);
  if (woke.length || next.completed.length !== state.completed.length) dispatch(() => next);
  else render(); // 成長圖示跟著時間更新
}

// ---------- 滑鼠穿透: 游標在 .hit 上才接收滑鼠 ----------

let ignoring = true; // main 啟動時預設穿透
let mouse = null;

function setIgnore(v) {
  if (v === ignoring) return;
  ignoring = v;
  api.setIgnoreMouse(v);
}

// 拖曳中(body 帶 data-capturing)一律接收滑鼠
function refreshHit() {
  if (document.body.dataset.capturing) { setIgnore(false); return; }
  if (!mouse) return;
  const target = document.elementFromPoint(mouse.x, mouse.y);
  setIgnore(!target?.closest('.hit'));
}

document.addEventListener('mousemove', (e) => {
  mouse = { x: e.clientX, y: e.clientY };
  refreshHit();
});
// Ctrl+滾輪不縮放頁面(整體大小只由設定控制, main 也會把縮放拉回來)
window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
document.documentElement.addEventListener('mouseleave', () => {
  mouse = null;
  if (!document.body.dataset.capturing) setIgnore(true);
});

initPanels({
  getState, dispatch, api, saveNow,
  onRefreshHit: () => refreshHit(),
  onTick: () => doTick(),
  beforeOpen: () => closeAlarm(),
});

// ---------- 啟動 ----------

async function start() {
  const loaded = await api.load();
  if (loaded && Array.isArray(loaded.tasks)) state = loaded;
  // 上次是收合狀態: main 建立視窗時已縮成把手, 這裡只要切換畫面
  const c = await api.getCollapsed?.();
  if (c?.collapsed) showCollapsed(c.edge);
  doTick();
  setInterval(doTick, TICK_MS);
  window.addEventListener('beforeunload', flushSave);
  if (demo) window.__tb = { getState, dispatch, handlers, fx, sound, tick: doTick }; // 示範模式給截圖腳本檢查狀態與觸發特效用
  document.body.dataset.ready = '1';
}

start();
