// 隱藏區(待通知 / 已完成)、收合把手、設定卡、關閉程式確認彈窗
// 彈出框一次只開一個(含鬧鐘選單): 打開前先呼叫 ctx.beforeOpen() 關掉鬧鐘選單
import { hiddenList, restoreHidden, restoreCompleted, anyNew, displayRows } from '../core/model.js';
import { formatRemaining, formatDoneTime, updateSettings, DEFAULT_SETTINGS } from '../core/format.js';
import { fx } from './fx.js';
import { placeBeside } from './beside.js';

const GAP = 8;        // 彈出框與小卡欄 / 按鈕的間距
const MARGIN = 6;     // 彈出框與視窗邊緣的最小距離
const MIN_ABOVE = 220; // 按鈕上方空間不到這個高度(且放不下內容)就改往下展開
const CARD_LEFT_PAD = 24; // .board 左側留給陰影的寬度(= --edge-l), 小卡左緣 = .board 左緣 + 24
const CARD_RIGHT_PAD = 16; // 小卡欄距 .board 右緣(= --edge-r)

const svg = (w, sw, d) =>
  `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"></path></svg>`;
const ICON = {
  close: svg(16, 2.6, 'M6 6l12 12M18 6L6 18'),
  left: svg(14, 3, 'M15 6l-6 6 6 6'),
  right: svg(14, 3, 'M9 6l6 6-6 6'),
};

/**
 * ctx: {
 *   getState(), dispatch(fn), api(window.taskboard 介面),
 *   onRefreshHit(), onTick()(有倒數歸零時立即跑一次 tick),
 *   saveNow(): Promise(立即存檔), beforeOpen()(關掉鬧鐘選單)
 * }
 */
let ctx = null;
let cur = null; // { kind: 'hidden' | 'settings' | 'confirm', el, toggleSel, widened, timer?, tab?, sig? }

export function initPanels(c) {
  ctx = c;
}

export function isPanelOpen() {
  return cur != null;
}

// ---------- 共用: 開 / 關 ----------

function openPopup(kind, el, toggleSel) {
  ctx.beforeOpen?.();
  closePanels();
  cur = { kind, el, toggleSel, widened: false };
  document.body.appendChild(el);
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', closePanels);
}

export function closePanels() {
  if (!cur) return;
  const { el, timer, widened } = cur;
  cur = null;
  clearInterval(timer);
  el.remove();
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('blur', closePanels);
  if (widened) ctx.api.setExtraWidth?.(0);
  ctx.onRefreshHit?.();
}

function onOutside(e) {
  if (!cur || cur.el.contains(e.target)) return;
  // 按開啟它的那顆按鈕: 交給按鈕的 click 切換(關閉), 這裡不先關, 否則會關了又馬上打開
  if (cur.toggleSel && e.target.closest?.(cur.toggleSel)) return;
  closePanels();
}

function onKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); closePanels(); }
}

const div = (cls, html) => {
  const e = document.createElement('div');
  e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};

// 貼在小卡欄左側(板子靠螢幕左緣時改右側), 上緣對齊膠囊鈕; 寬度不夠時往那一側加寬視窗(同鬧鐘選單的算法)
function placeBesideStack(el) {
  const board = document.querySelector('.board');
  const stackRect = () => {
    const r = board.getBoundingClientRect();
    return { left: r.left + CARD_LEFT_PAD, right: r.right - CARD_RIGHT_PAD, top: r.top };
  };
  el.style.maxHeight = `${window.innerHeight - MARGIN * 2}px`;
  const { side, extra, anchor } = placeBeside(el, stackRect, ctx.api);
  el.style.top = `${Math.max(MARGIN, anchor.top + 12)}px`;
  if (extra > 0) {
    cur.widened = true;
    ctx.api.setExtraWidth?.(extra, side);
  }
}

// ---------- 隱藏區 ----------

export function toggleHidden() {
  if (cur?.kind === 'hidden') { closePanels(); return; }
  const btn = document.querySelector('.hidden-btn');
  if (!btn) return;
  const el = div('hpanel hit', `
    <div class="hp-tabs" role="tablist">
      <button class="hp-tab" role="tab" data-tab="pending">待通知</button>
      <button class="hp-tab" role="tab" data-tab="done">已完成</button>
    </div>
    <div class="hp-list"></div>`);
  openPopup('hidden', el, '.hidden-btn');
  cur.tab = 'pending';
  el.querySelector('.hp-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('.hp-tab')?.dataset.tab;
    if (!tab || !cur || tab === cur.tab) return;
    cur.tab = tab;
    fillHidden(true);
  });
  el.querySelector('.hp-list').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    const id = b.dataset.id;
    const now = Date.now();
    if (b.dataset.act === 'restore') ctx.dispatch((s) => restoreHidden(s, id, now));
    else if (b.dataset.act === 'undo') ctx.dispatch((s) => restoreCompleted(s, id, now));
  });
  fillHidden(true);
  // 倒數每秒更新, 只在面板開著時跑
  cur.timer = setInterval(updateTimes, 1000);
}

function hiddenSig(state, tab) {
  if (tab === 'pending') {
    return 'p' + JSON.stringify(hiddenList(state, 0).map((h) =>
      [h.task.id, h.task.title, h.task.hiddenUntil, h.children.map((c) => [c.id, c.title])]));
  }
  return 'd' + JSON.stringify(state.completed.map((d) => [d.id, d.title, d.completedAt]));
}

function fillHidden(force = false) {
  if (cur?.kind !== 'hidden') return;
  const state = ctx.getState();
  const sig = hiddenSig(state, cur.tab);
  if (!force && sig === cur.sig) return;
  cur.sig = sig;
  const { el, tab } = cur;
  for (const t of el.querySelectorAll('.hp-tab')) {
    const on = t.dataset.tab === tab;
    t.classList.toggle('on', on);
    t.setAttribute('aria-selected', String(on));
  }
  const list = el.querySelector('.hp-list');
  list.replaceChildren();
  const now = Date.now();
  if (tab === 'pending') {
    const items = hiddenList(state, now);
    if (!items.length) list.appendChild(div('hp-empty', '沒有待通知的任務'));
    for (const { task, remainingMs, children } of items) {
      const sub = children.length ? `＋${children.length} 子任務` : '';
      list.appendChild(row(task.title, sub, formatRemaining(remainingMs), '放回', 'restore', task.id, task.hiddenUntil));
      // 跟主任務一起隱藏的子任務縮排列在底下, 各自可以單獨放回(放回後變成獨立任務)
      for (const c of children) {
        const r = row(c.title, '', '', '放回', 'restore', c.id);
        r.classList.add('hp-child');
        list.appendChild(r);
      }
    }
  } else {
    const items = [...state.completed].sort((a, b) => b.completedAt - a.completedAt);
    if (!items.length) list.appendChild(div('hp-empty', '最近 3 天沒有完成的任務'));
    for (const d of items) {
      list.appendChild(row(d.title, '', formatDoneTime(d.completedAt, now), '復原', 'undo', d.id));
    }
  }
  placeHidden();
  ctx.onRefreshHit?.();
}

function row(title, sub, time, label, act, id, until) {
  const r = div('hp-row');
  const name = div('hp-title');
  name.textContent = title;
  if (sub) {
    const s = document.createElement('span');
    s.className = 'hp-sub';
    s.textContent = sub;
    name.appendChild(s);
  }
  const t = div('hp-time');
  t.textContent = time;
  if (until != null) t.dataset.until = String(until);
  const b = document.createElement('button');
  b.className = 'hp-btn';
  b.dataset.act = act;
  b.dataset.id = id;
  b.textContent = label;
  r.append(name, t, b);
  return r;
}

function updateTimes() {
  if (cur?.kind !== 'hidden') return;
  const now = Date.now();
  let due = false;
  for (const t of cur.el.querySelectorAll('.hp-time[data-until]')) {
    const left = Number(t.dataset.until) - now;
    t.textContent = formatRemaining(left);
    if (left <= 0) due = true;
  }
  // 倒數到了: 馬上跑 tick 讓任務回來(不用等 15 秒的定時 tick)
  if (due) ctx.onTick?.();
}

// 錨定在「隱藏中」按鈕上方、右緣對齊小卡; 上方放不下就改往下, 內容太高時面板內部捲動
function placeHidden() {
  const btn = document.querySelector('.hidden-btn');
  const el = cur?.el;
  if (!btn || !el) return;
  const r = btn.getBoundingClientRect();
  el.style.right = `${window.innerWidth - r.right}px`;
  el.style.top = el.style.bottom = el.style.maxHeight = '';
  const natural = el.offsetHeight;
  const above = r.top - GAP - MARGIN;
  const below = window.innerHeight - r.bottom - GAP - MARGIN;
  if (natural <= above || above >= MIN_ABOVE || above >= below) {
    el.style.bottom = `${window.innerHeight - r.top + GAP}px`;
    el.style.maxHeight = `${above}px`;
    el.dataset.side = 'above';
  } else {
    el.style.top = `${r.bottom + GAP}px`;
    el.style.maxHeight = `${below}px`;
    el.dataset.side = 'below';
  }
}

// ---------- 設定卡 ----------

export function toggleSettings() {
  if (cur?.kind === 'settings' || cur?.kind === 'confirm') { closePanels(); return; }
  openSettings(true);
}

function openSettings(slide) {
  const el = div(`settings hit${slide ? ' slide-in' : ''}`, `
    <div class="st-head"><h2>設定</h2><button class="st-x" data-act="close" aria-label="關閉設定">${ICON.close}</button></div>
    <label class="st-range">
      <span class="st-row">整體大小<span class="st-val" data-for="scale"></span></span>
      <input type="range" min="70" max="150" step="5" data-key="scale">
      <span class="st-ends"><span>70%</span><span>150%</span></span>
    </label>
    <label class="st-range">
      <span class="st-row">不透明度<span class="st-val" data-for="opacity"></span></span>
      <input type="range" min="20" max="100" step="5" data-key="opacity">
      <span class="st-ends"><span>20%</span><span>100%</span></span>
    </label>
    <div class="st-toggles">
      <label class="st-check"><input type="checkbox" class="cb" data-key="autoStart">開機時自動啟動</label>
      <label class="st-check"><input type="checkbox" class="cb" data-key="sound">播放音效</label>
    </div>
    <div class="st-actions">
      <button class="st-reset" data-act="reset">回復預設</button>
      <button class="st-quit" data-act="quit">關閉程式</button>
    </div>`);
  openPopup('settings', el, '[data-act="settings"]');
  syncSettings();

  const scale = el.querySelector('[data-key="scale"]');
  const opacity = el.querySelector('[data-key="opacity"]');
  // 整體大小: 拖曳中只更新數字, 放開(change)才套用。縮放會改變滑桿在螢幕上的位置, 邊拖邊縮會讓滑桿跳動
  scale.addEventListener('input', () => { el.querySelector('[data-for="scale"]').textContent = `${scale.value}%`; });
  scale.addEventListener('change', () => applyScale(Number(scale.value)));
  // 不透明度: 只改 CSS, 拖曳中即時套用(存檔由 dispatch 節流)
  opacity.addEventListener('input', () => {
    ctx.dispatch((s) => updateSettings(s, { opacity: Number(opacity.value) }));
  });
  el.querySelector('[data-key="autoStart"]').addEventListener('change', (e) => {
    const on = e.target.checked;
    ctx.dispatch((s) => updateSettings(s, { autoStart: on }));
    ctx.api.setAutoStart?.(on);
  });
  el.querySelector('[data-key="sound"]').addEventListener('change', (e) => {
    const on = e.target.checked;
    ctx.dispatch((s) => updateSettings(s, { sound: on }));
  });
  el.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'close') closePanels();
    else if (act === 'reset') resetSettings();
    else if (act === 'quit') openConfirm();
  });
  placeBesideStack(el);
  ctx.onRefreshHit?.();
}

function applyScale(pct) {
  const before = ctx.getState().settings?.scale;
  ctx.dispatch((s) => updateSettings(s, { scale: pct }));
  const after = ctx.getState().settings.scale;
  if (after !== before) ctx.api.setScale?.(after);
}

function resetSettings() {
  const prev = { ...DEFAULT_SETTINGS, ...ctx.getState().settings };
  ctx.dispatch((s) => updateSettings(s, { ...DEFAULT_SETTINGS }));
  if (prev.scale !== DEFAULT_SETTINGS.scale) ctx.api.setScale?.(DEFAULT_SETTINGS.scale);
  ctx.api.setAutoStart?.(DEFAULT_SETTINGS.autoStart);
  syncSettings();
}

// 設定卡的控制項跟著 state(回復預設、外部變更)
function syncSettings() {
  if (cur?.kind !== 'settings') return;
  const st = { ...DEFAULT_SETTINGS, ...ctx.getState().settings };
  const { el } = cur;
  for (const key of ['scale', 'opacity']) {
    const input = el.querySelector(`[data-key="${key}"]`);
    // 正在拖(滑桿有焦點)的那個不要被 state 蓋掉, 不然重畫時滑桿會跳回去
    if (document.activeElement !== input && input.value !== String(st[key])) input.value = String(st[key]);
    el.querySelector(`[data-for="${key}"]`).textContent = `${input.value}%`;
  }
  el.querySelector('[data-key="autoStart"]').checked = st.autoStart;
  el.querySelector('[data-key="sound"]').checked = st.sound;
}

// ---------- 關閉程式確認 ----------

function openConfirm() {
  const el = div('settings confirm hit', `
    <div class="cf-text">要關閉任務板子嗎?</div>
    <div class="cf-sub">任務都會保存, 下次打開會接著計時。</div>
    <div class="cf-actions">
      <button class="cf-cancel" data-act="cancel">取消</button>
      <button class="cf-quit" data-act="quit">關閉</button>
    </div>`);
  openPopup('confirm', el, '[data-act="settings"]');
  el.addEventListener('click', async (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'cancel') openSettings(false);
    else if (act === 'quit') {
      for (const b of el.querySelectorAll('button')) b.disabled = true;
      try {
        await ctx.saveNow();
      } finally {
        ctx.api.quit?.();
      }
    }
  });
  placeBesideStack(el);
  ctx.onRefreshHit?.();
  el.querySelector('.cf-cancel').focus();
}

// ---------- 收合把手 ----------

let handleEl = null;

function ensureHandle() {
  if (handleEl) return handleEl;
  handleEl = document.createElement('button');
  handleEl.className = 'tab-handle hit';
  handleEl.setAttribute('aria-label', '展開任務');
  handleEl.innerHTML = `<span class="dot th-dot"></span><span class="th-chev"></span><span class="th-label">任務</span><span class="th-count">0</span>`;
  handleEl.addEventListener('click', () => expand());
  document.body.appendChild(handleEl);
  return handleEl;
}

// 收合會貼到哪一側: 跟 main 的判斷一致(視窗中心在工作區哪一半)
function guessEdge() {
  const sx = window.screen.availLeft ?? 0;
  const center = window.screenX + window.outerWidth / 2;
  return center < sx + window.screen.availWidth / 2 ? 'left' : 'right';
}

/**
 * 收合: 先關掉所有彈出框 → 小卡欄像抽屜滑出 → 再請 main 縮成把手; main 回傳貼的邊緣。
 * 展開: main 先把視窗放大 → 小卡欄再從邊緣滑入
 */
export async function collapse() {
  if (document.body.dataset.view || document.body.dataset.sliding) return;
  ctx.beforeOpen?.();
  closePanels();
  document.body.dataset.sliding = '1'; // 滑動中小卡欄不接受滑鼠
  ctx.onRefreshHit?.();
  try {
    await fx.drawer(document.querySelector('.board'), false, guessEdge());
  } finally {
    delete document.body.dataset.sliding;
  }
  // 滑出動畫沒有保留終點畫面: 必須在同一個 microtask 內藏起小卡欄, 才不會閃回原位
  document.body.dataset.view = 'busy'; // 視窗縮放完成前兩邊都不顯示, 避免閃一下被切掉的畫面
  let edge = null;
  try {
    edge = await ctx.api.setCollapsed(true);
  } finally {
    if (edge === 'left' || edge === 'right') showCollapsed(edge);
    else delete document.body.dataset.view;
    ctx.onRefreshHit?.();
  }
}

export async function expand() {
  if (document.body.dataset.view !== 'collapsed') return;
  const edge = document.body.dataset.edge;
  document.body.dataset.view = 'busy';
  try {
    await ctx.api.setCollapsed(false);
  } finally {
    delete document.body.dataset.view;
    delete document.body.dataset.edge;
    ctx.onRefreshHit?.();
  }
  await fx.drawer(document.querySelector('.board'), true, edge);
}

export function showCollapsed(edge) {
  ensureHandle();
  document.body.dataset.edge = edge === 'left' ? 'left' : 'right';
  document.body.dataset.view = 'collapsed';
  handleEl.querySelector('.th-chev').innerHTML = edge === 'left' ? ICON.right : ICON.left;
  syncPanels(ctx.getState());
}

// ---------- state 變了: app.render() 每次呼叫 ----------

export function syncPanels(state) {
  if (handleEl) {
    handleEl.querySelector('.th-count').textContent = String(displayRows(state).length);
    handleEl.querySelector('.th-dot').hidden = !anyNew(state);
    // 把手固定是 main 給的 48×140 螢幕 px, 抵銷整體大小的縮放
    handleEl.style.zoom = String(100 / (state.settings?.scale || 100));
  }
  if (cur?.kind === 'hidden') fillHidden();
  else if (cur?.kind === 'settings') syncSettings();
}
