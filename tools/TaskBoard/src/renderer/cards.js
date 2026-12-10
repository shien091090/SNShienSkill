// 畫面: 膠囊鈕、新增輸入框、任務小卡列、溢出捲動、隱藏中按鈕、右鍵選單、改名
import { displayRows, hasChildren, hiddenList } from '../core/model.js';
import { stageOf } from '../core/growth.js';
import { attachTwoLineLimit } from './textfit.js';

const STAGE_IMG = ['01_seed', '02_wheat', '03_flour', '04_dough', '05_bread', '06_bread_half', '07_empty_plate']
  .map((n) => `../../assets/states/${n}.png`);

const svg = (w, sw, d, extra = '') =>
  `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${extra}${d ? `<path d="${d}"></path>` : ''}</svg>`;
const ICON = {
  plus: svg(14, 3.2, 'M12 5v14M5 12h14'),
  gear: svg(17, 2, 'M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1', '<circle cx="12" cy="12" r="3"></circle>'),
  collapse: svg(17, 2.4, 'M9 6l6 6-6 6'),
  handle: svg(14, 3, 'M4 7h16M4 12h16M4 17h16'),
  open: svg(15, 3, 'M6 9l6 6 6-6'),
  closed: svg(15, 3, 'M9 6l6 6-6 6'),
  alarm: svg(18, 2, 'M12 9.5V13l2.4 1.6M4 5.5l3-2.5M20 5.5l-3-2.5', '<circle cx="12" cy="13" r="7.5"></circle>'),
  clock: svg(15, 2.2, 'M12 9.5V13l2.4 1.6', '<circle cx="12" cy="13" r="7.5"></circle>'),
  down: svg(12, 3, 'M6 9l6 6 6-6'),
  enter: svg(14, 3, 'M19 5v6a3 3 0 0 1-3 3H6M10 10l-4 4 4 4'),
  close: svg(13, 3, 'M6 6l12 12M18 6L6 18'),
};

let H = {};          // 最新一次 render 傳進來的 handlers
let last = null;     // { root, state, view } 供內部重畫
let els = null;      // 外框元素參照
let adderLimit = null;
let editing = null;  // { id, value } 正在改名的任務
let menuEl = null;
let reconciling = false; // 重排節點時忽略改名框的失焦

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};

// ---------- 外框 ----------

function buildShell(root) {
  root.innerHTML = `
    <div class="pill hit">
      <span class="pill-label">任務</span><span class="pill-count">0</span>
      <button class="ib ib-add" data-act="add" aria-label="新增任務">${ICON.plus}</button>
      <button class="ib ib-light" data-act="settings" aria-label="設定">${ICON.gear}</button>
      <button class="ib ib-light" data-act="collapse" aria-label="全部收進側邊">${ICON.collapse}</button>
    </div>
    <div class="adder hit" hidden>
      <span class="adder-label">新任務</span>
      <span class="title-slot"><textarea class="title adder-input" rows="2" spellcheck="false" placeholder="輸入後按 Enter 加入"></textarea></span>
      <span class="adder-tail">
        <button class="ib" data-act="adder-close" aria-label="關閉">${ICON.close}</button>
        <button class="ib ib-add ib-enter" data-act="adder-ok" aria-label="加入">${ICON.enter}</button>
      </span>
    </div>
    <div class="list-wrap">
      <div class="list"></div>
      <button class="more hit" hidden></button>
    </div>
    <button class="hidden-btn hit">${ICON.clock}<span class="hidden-text">隱藏中 0 項</span></button>`;
  const q = (s) => root.querySelector(s);
  els = {
    root, pill: q('.pill'), count: q('.pill-count'), adder: q('.adder'), input: q('.adder-input'),
    list: q('.list'), more: q('.more'), hiddenBtn: q('.hidden-btn'), hiddenText: q('.hidden-text'),
  };

  els.pill.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'add') toggleAdder();
    else if (act === 'settings') H.onOpenSettings?.();
    else if (act === 'collapse') H.onCollapse?.();
  });
  bindPillDrag(els.pill);

  adderLimit = attachTwoLineLimit(els.input);
  els.input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); submitAdder(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeAdder(); }
  });
  els.adder.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'adder-ok') submitAdder();
    else if (act === 'adder-close') closeAdder();
  });

  els.list.addEventListener('scroll', () => { closeMenu(); updateMore(); });
  els.more.addEventListener('click', () => {
    els.list.scrollBy({ top: els.list.clientHeight * 0.8, behavior: 'smooth' });
  });
  els.hiddenBtn.addEventListener('click', () => H.onOpenHidden?.());
  window.addEventListener('resize', updateMore);
}

// 拖膠囊鈕移動視窗。放開、取消、失去指標抓取、視窗失焦都要結束,
// 否則 body 留著 data-capturing, 視窗會一直擋住桌面的滑鼠點擊
function bindPillDrag(pill) {
  let active = null; // 進行中的拖曳: { pointerId, end }
  pill.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button') || active) return;
    try { pill.setPointerCapture(e.pointerId); } catch { /* 合成事件沒有真的指標可抓 */ }
    document.body.dataset.capturing = '1';
    const id = e.pointerId;
    let lx = e.screenX;
    let ly = e.screenY;
    const mine = (ev) => ev.pointerId === id;
    const move = (ev) => {
      if (!mine(ev)) return;
      const dx = ev.screenX - lx;
      const dy = ev.screenY - ly;
      if (!dx && !dy) return;
      lx = ev.screenX;
      ly = ev.screenY;
      H.onMoveBy?.(dx, dy);
    };
    const onPointerEnd = (ev) => { if (mine(ev)) end(); };
    const end = () => {
      if (active?.pointerId !== id) return;
      active = null;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', onPointerEnd, true);
      window.removeEventListener('pointercancel', onPointerEnd, true);
      document.removeEventListener('lostpointercapture', onPointerEnd, true);
      window.removeEventListener('blur', end);
      try { if (pill.hasPointerCapture(id)) pill.releasePointerCapture(id); } catch { /* 已經沒抓了 */ }
      delete document.body.dataset.capturing;
      H.onRefreshHit?.();
    };
    active = { pointerId: id, end };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', onPointerEnd, true);
    window.addEventListener('pointercancel', onPointerEnd, true);
    document.addEventListener('lostpointercapture', onPointerEnd, true);
    window.addEventListener('blur', end);
  });
}

function toggleAdder() {
  if (els.adder.hidden) {
    els.adder.hidden = false;
    els.input.focus();
    adderLimit.reset();
  } else {
    closeAdder();
  }
}

function closeAdder() {
  els.input.value = '';
  els.adder.hidden = true;
  adderLimit.reset();
  H.onRefreshHit?.();
}

function submitAdder() {
  const title = els.input.value.trim();
  if (!title) return;
  els.input.value = '';
  adderLimit.reset();
  H.onAdd?.(title);
  els.input.focus();
}

// ---------- 小卡 ----------

// 收合中的主任務: 底下有剛回來(帶紅點)的子任務時, 主任務卡也亮紅點(子任務看不到, 滑不過去)
function hasNewHiddenKid(state, view, id) {
  return view.collapsed.has(id) && state.tasks.some((c) => c.parentId === id && c.isNew && c.hiddenUntil == null);
}

function cardSig(row, state, view) {
  const t = row.task;
  return JSON.stringify([t.title, row.depth, stageOf(t, view.now), t.isNew, hasNewHiddenKid(state, view, t.id),
    hasChildren(state, t.id), state.tasks.filter((c) => c.parentId === t.id).length,
    view.collapsed.has(t.id), editing?.id === t.id]);
}

function buildRow(row, state, view) {
  const t = row.task;
  const isChild = row.depth === 1;
  const isMain = !isChild && hasChildren(state, t.id);
  const rowEl = el('div', `row${isChild ? ' child' : ''}`);
  if (isChild) rowEl.appendChild(el('span', 'curve'));

  const card = el('div', `card hit${isMain ? ' main' : ''}${isChild ? ' child' : ''}${t.isNew ? ' new' : ''}`);
  card.dataset.id = t.id;
  rowEl.appendChild(card);

  const handle = el('button', 'ib handle', ICON.handle);
  handle.setAttribute('aria-label', '拖曳排序');
  handle.addEventListener('pointerdown', (e) => H.onDragStart?.(t.id, card, e));
  card.appendChild(handle);

  if (isMain) {
    const kids = state.tasks.filter((c) => c.parentId === t.id).length;
    const chev = el('button', 'ib chev', view.collapsed.has(t.id) ? ICON.closed : ICON.open);
    chev.setAttribute('aria-label', '展開或收合子任務');
    chev.appendChild(el('span', 'badge')).textContent = String(kids);
    chev.addEventListener('click', () => H.onToggleExpand?.(t.id));
    card.appendChild(chev);
  } else {
    const slot = el('span', 'check-slot');
    const cb = el('input', 'cb');
    cb.type = 'checkbox';
    cb.setAttribute('aria-label', '完成任務');
    cb.addEventListener('change', () => H.onComplete?.(t.id, card));
    slot.appendChild(cb);
    card.appendChild(slot);
  }

  const titleSlot = el('span', 'title-slot');
  if (editing?.id === t.id) {
    titleSlot.appendChild(buildEditor(t.id));
  } else {
    const title = el('span', 'title');
    title.textContent = t.title;
    title.addEventListener('dblclick', () => startRename(t.id));
    titleSlot.appendChild(title);
  }
  card.appendChild(titleSlot);

  const alarm = el('button', 'ib alarm', ICON.alarm);
  alarm.setAttribute('aria-label', '設定鬧鐘');
  alarm.addEventListener('click', () => H.onAlarm?.(t.id, card));
  card.appendChild(alarm);

  const stage = stageOf(t, view.now);
  const growth = el('button', 'ib growth');
  growth.setAttribute('aria-label', '成長狀態,雙擊重置');
  growth.dataset.stage = String(stage);
  const img = el('img');
  img.src = STAGE_IMG[stage];
  img.alt = '';
  img.draggable = false;
  growth.appendChild(img);
  growth.addEventListener('dblclick', () => H.onResetGrowth?.(t.id));
  card.appendChild(growth);

  if (t.isNew || (isMain && hasNewHiddenKid(state, view, t.id))) card.appendChild(el('span', 'dot'));
  // 主任務卡上「子任務的紅點」不在這裡消: 展開後子任務各自帶紅點, 滑過子任務才消
  if (t.isNew) card.addEventListener('mouseenter', () => H.onClearNew?.(t.id));
  card.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showMenu(t.id, e.clientX, e.clientY);
  });
  return rowEl;
}

// ---------- 改名 ----------

function startRename(id) {
  const task = last.state.tasks.find((t) => t.id === id);
  if (!task) return;
  closeMenu();
  editing = { id, value: task.title };
  rerender();
}

function buildEditor(id) {
  const ta = el('textarea', 'title editor');
  ta.rows = 2;
  ta.spellcheck = false;
  ta.value = editing.value;
  const limit = attachTwoLineLimit(ta, (v) => { if (editing?.id === id) editing.value = v; });
  let done = false;
  const finish = (commit) => {
    if (done || editing?.id !== id) return;
    done = true;
    const value = ta.value.trim();
    editing = null;
    const task = last.state.tasks.find((t) => t.id === id);
    if (commit && value && task && value !== task.title) H.onRename?.(id, value);
    else rerender();
  };
  ta.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  ta.addEventListener('blur', () => { if (!reconciling) finish(true); });
  requestAnimationFrame(() => {
    if (!ta.isConnected) return;
    limit.reset();
    if (document.activeElement !== ta) {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }
  });
  return ta;
}

// ---------- 右鍵選單 ----------

function showMenu(id, x, y) {
  closeMenu();
  menuEl = el('div', 'menu hit');
  const del = el('button', 'menu-item danger');
  del.textContent = '刪除';
  del.addEventListener('click', () => { closeMenu(); H.onDelete?.(id); });
  menuEl.appendChild(del);
  document.body.appendChild(menuEl);
  const w = menuEl.offsetWidth;
  const h = menuEl.offsetHeight;
  menuEl.style.left = `${Math.max(4, Math.min(x, window.innerWidth - w - 4))}px`;
  menuEl.style.top = `${Math.max(4, Math.min(y, window.innerHeight - h - 4))}px`;
  setTimeout(() => {
    document.addEventListener('pointerdown', outsideMenu, true);
    document.addEventListener('keydown', escMenu, true);
    window.addEventListener('blur', closeMenu);
  });
}

function outsideMenu(e) { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }
function escMenu(e) { if (e.key === 'Escape') closeMenu(); }

function closeMenu() {
  if (!menuEl) return;
  menuEl.remove();
  menuEl = null;
  document.removeEventListener('pointerdown', outsideMenu, true);
  document.removeEventListener('keydown', escMenu, true);
  window.removeEventListener('blur', closeMenu);
  H.onRefreshHit?.();
}

// ---------- 溢出 ----------

function updateMore() {
  if (!els) return;
  const { list, more } = els;
  const bottom = list.scrollTop + list.clientHeight;
  const atEnd = bottom >= list.scrollHeight - 2;
  let n = 0;
  if (!atEnd) {
    for (const row of list.children) if (row.offsetTop + row.offsetHeight > bottom + 1) n++;
  }
  list.classList.toggle('fade', n > 0);
  const wasShown = !more.hidden;
  more.hidden = n === 0;
  if (n > 0) more.innerHTML = `往下還有 ${n} 項${ICON.down}`;
  else if (wasShown) H.onRefreshHit?.();
}

// ---------- 進入點 ----------

function rerender() {
  if (last) renderStack(last.root, last.state, H, last.view);
}

// view: { now?: number, collapsed?: Set<string> } — 收合中的主任務 id(只存在記憶體)
export function renderStack(root, state, handlers, view = {}) {
  H = handlers;
  const v = { now: view.now ?? Date.now(), collapsed: view.collapsed ?? new Set() };
  last = { root, state, view };
  if (!els || els.root !== root) buildShell(root);

  const rows = displayRows(state);
  els.count.textContent = String(rows.length);
  // 跟著主任務一起隱藏的子任務不另外算(待通知清單裡算在主任務底下)
  const hiddenCount = hiddenList(state, v.now).length;
  els.hiddenText.textContent = `隱藏中 ${hiddenCount} 項`;

  if (editing && !rows.some((r) => r.task.id === editing.id)) editing = null;
  const shown = rows.filter((r) => !(r.depth === 1 && v.collapsed.has(r.task.parentId)));

  const { list } = els;
  const scrollTop = list.scrollTop;
  const old = new Map();
  for (const rowEl of list.children) old.set(rowEl.dataset.key, rowEl);
  const next = shown.map((r) => {
    const sig = cardSig(r, state, v);
    const prev = old.get(r.task.id);
    // 正在播完成動畫的卡沿用舊節點, 不被重建打斷(動畫播完才會從 state 移除)
    if (prev && (prev.dataset.sig === sig || prev.querySelector('.card.completing'))) return prev;
    const rowEl = buildRow(r, state, v);
    rowEl.dataset.key = r.task.id;
    rowEl.dataset.sig = sig;
    return rowEl;
  });
  // 只搬動有變的節點, 沒變的(含正在改名的輸入框)留在原位不失焦
  const focused = document.activeElement;
  reconciling = true;
  next.forEach((node, i) => {
    const cur = list.children[i];
    if (cur !== node) list.insertBefore(node, cur ?? null);
  });
  while (list.children.length > next.length) list.lastElementChild.remove();
  reconciling = false;
  if (focused?.isConnected && focused !== document.activeElement) focused.focus();
  list.scrollTop = scrollTop;
  updateMore();
}
