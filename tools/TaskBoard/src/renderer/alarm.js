// 鬧鐘選單(10 分鐘後 / 30 分鐘後 / 1 小時後 / 指定時間…)與指定時間時鐘
// 彈出在小卡左側(板子靠螢幕左緣時改在右側); 視窗寬度不夠時透過 setExtraWidth 往那一側加寬, 關閉時還原
import { snooze } from '../core/model.js';
import {
  handAngles, angleToHour, angleToMinute, pointToAngle, nowToClock, resolveClockTime,
  formatHM, returnLabel,
} from '../core/clock.js';
import { placeBeside } from './beside.js';

const MIN = 60_000;
const PRESETS = [['10 分鐘後', 10], ['30 分鐘後', 30], ['1 小時後', 60]];
const MARGIN = 6;   // 彈出框與視窗邊緣的最小距離
const VB = 300;     // 時鐘 SVG viewBox 邊長
const C = VB / 2;   // 中心
const FACE_R = 144;
const HOUR_ZONE = 0.56; // 離中心 < 56% 半徑 → 拖時針, 否則拖分針
const DEAD_PX = 10;     // 中心附近不處理(角度不穩)
const SVG_NS = 'http://www.w3.org/2000/svg';

let cur = null;       // { el, taskId, cardEl, dispatch, opts }; cardEl 只是備用, 一律用 taskId 重新找
let lastClose = null; // 按同一張卡的鬧鐘鈕關掉選單時, 不要馬上又打開

/**
 * 打開某張卡的鬧鐘選單。
 * opts: { popupSide?(needCss), setExtraWidth(px, side), onRefreshHit(), now?() }
 */
export function openAlarmMenu(cardEl, taskId, dispatch, opts = {}) {
  if (lastClose && lastClose.taskId === taskId && performance.now() - lastClose.at < 600) {
    lastClose = null;
    return;
  }
  lastClose = null;
  closeAlarm();
  cur = { el: null, taskId, cardEl, dispatch, opts };
  mount(buildMenu());
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('scroll', onScroll, true);
  window.addEventListener('blur', closeAlarm);
}

export function isAlarmOpen() {
  return cur != null;
}

export function closeAlarm() {
  if (!cur) return;
  const { el, opts } = cur;
  cur = null;
  el?.remove();
  delete document.body.dataset.capturing;
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKey, true);
  document.removeEventListener('scroll', onScroll, true);
  window.removeEventListener('blur', closeAlarm);
  opts.setExtraWidth?.(0);
  opts.onRefreshHit?.();
}

// 重畫後小卡節點可能換掉: 依 taskId 找畫面上現在的那張卡
function cardOf() {
  if (!cur) return null;
  const row = document.querySelector(`.row[data-key="${CSS.escape(cur.taskId)}"]`);
  const card = row?.querySelector('.card');
  if (card) cur.cardEl = card;
  return cur.cardEl;
}

const nowOf = () => (cur?.opts.now ? cur.opts.now() : Date.now());

function doSnooze(until) {
  const { taskId, dispatch } = cur;
  const now = nowOf();
  closeAlarm();
  dispatch((s) => snooze(s, taskId, until, now));
}

function onOutside(e) {
  if (!cur || cur.el.contains(e.target)) return;
  const btn = e.target.closest?.('.alarm');
  if (btn && cardOf()?.contains(btn)) lastClose = { taskId: cur.taskId, at: performance.now() };
  closeAlarm();
}
function onKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); closeAlarm(); }
}
function onScroll(e) {
  if (cur && !cur.el.contains(e.target)) closeAlarm();
}

// ---------- 擺放: 貼在小卡左側(放不下改右側), 上緣對齊小卡, 夾在視窗內 ----------

function mount(el) {
  cur.el?.remove();
  cur.el = el;
  document.body.appendChild(el);
  const h = el.offsetHeight;
  const { side, extra, anchor } = placeBeside(el, () => cardOf().getBoundingClientRect(), {
    popupSide: cur.opts.popupSide,
  });
  el.style.top = `${Math.max(MARGIN, Math.min(anchor.top, window.innerHeight - h - MARGIN))}px`;
  cur.opts.setExtraWidth?.(extra, side);
  cur.opts.onRefreshHit?.();
}

// ---------- 選單 ----------

function buildMenu() {
  const el = document.createElement('div');
  el.className = 'alarm-menu hit';
  for (const [label, mins] of PRESETS) {
    el.appendChild(menuButton(label, () => doSnooze(nowOf() + mins * MIN)));
  }
  const pick = menuButton('指定時間…', () => mount(buildClock()));
  pick.classList.add('pick');
  el.appendChild(pick);
  return el;
}

function menuButton(label, onClick) {
  const b = document.createElement('button');
  b.className = 'alarm-item';
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

// ---------- 時鐘 ----------

const pt = (deg, r) => {
  const a = (deg * Math.PI) / 180;
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
};

function svgEl(tag, attrs) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

function buildClock() {
  const sel = nowToClock(nowOf());
  const el = document.createElement('div');
  el.className = 'clock-pop hit';
  el.innerHTML = `
    <div class="clock-head">鬧鐘 · 指定時間</div>
    <div class="clock-body">
      <div class="clock-face-wrap"></div>
      <div class="ampm">
        <button class="ampm-btn" data-pm="0">AM</button>
        <button class="ampm-btn" data-pm="1">PM</button>
      </div>
    </div>
    <div class="clock-when"></div>
    <div class="clock-actions">
      <button class="clock-cancel">取消</button>
      <button class="clock-ok">確認</button>
    </div>`;

  const svg = svgEl('svg', { viewBox: `0 0 ${VB} ${VB}`, class: 'clock-face', role: 'img' });
  svg.appendChild(svgEl('circle', { cx: C, cy: C, r: FACE_R, class: 'face' }));
  for (let i = 1; i <= 12; i++) {
    const [x, y] = pt(i * 30, 118);
    const t = svgEl('text', { x: x.toFixed(1), y: (y + 7).toFixed(1), class: 'num' });
    t.textContent = String(i);
    svg.appendChild(t);
  }
  const hourLine = svgEl('line', { class: 'hand-h' });
  const minLine = svgEl('line', { class: 'hand-m' });
  const hourKnob = svgEl('circle', { r: 11, class: 'knob-h' });
  const minKnob = svgEl('circle', { r: 10, class: 'knob-m' });
  const hub = svgEl('circle', { cx: C, cy: C, r: 36, class: 'hub' });
  const readout = svgEl('text', { x: C, y: C + 8, class: 'readout' });
  svg.append(hourLine, minLine, hourKnob, minKnob, hub, readout);
  el.querySelector('.clock-face-wrap').appendChild(svg);

  const when = el.querySelector('.clock-when');
  const ampm = [...el.querySelectorAll('.ampm-btn')];

  const setLine = (line, knob, deg, r0, r1) => {
    const [x0, y0] = pt(deg, r0);
    const [x1, y1] = pt(deg, r1);
    line.setAttribute('x1', x0); line.setAttribute('y1', y0);
    line.setAttribute('x2', x1); line.setAttribute('y2', y1);
    knob.setAttribute('cx', x1); knob.setAttribute('cy', y1);
  };
  const update = () => {
    const a = handAngles(sel.h12, sel.m);
    setLine(hourLine, hourKnob, a.hour, 38, 70);
    setLine(minLine, minKnob, a.minute, 38, 100);
    readout.textContent = formatHM(sel.h12, sel.m);
    svg.setAttribute('aria-label', `時鐘, 目前設定 ${sel.pm ? '下午' : '上午'} ${formatHM(sel.h12, sel.m)}`);
    for (const b of ampm) b.classList.toggle('on', (b.dataset.pm === '1') === sel.pm);
    const now = nowOf();
    when.textContent = returnLabel(resolveClockTime(sel, now), now);
  };

  // 拖曳: 按下時依距離決定拖哪根針, 之後只動那根; 不改 AM/PM
  let which = null;
  const local = (e) => {
    const r = svg.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    return { dx, dy, px: Math.hypot(dx, dy), vb: (Math.hypot(dx, dy) * VB) / r.width };
  };
  const apply = (p) => {
    if (p.px < DEAD_PX) return;
    const deg = pointToAngle(p.dx, p.dy);
    if (which === 'h') sel.h12 = angleToHour(deg);
    else sel.m = angleToMinute(deg);
    update();
  };
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const p = local(e);
    if (p.px < DEAD_PX) return;
    which = p.vb < FACE_R * HOUR_ZONE ? 'h' : 'm';
    svg.setPointerCapture(e.pointerId);
    document.body.dataset.capturing = '1';
    svg.classList.add('dragging');
    apply(p);
  });
  svg.addEventListener('pointermove', (e) => { if (which) apply(local(e)); });
  const end = () => {
    if (!which) return;
    which = null;
    svg.classList.remove('dragging');
    delete document.body.dataset.capturing;
    cur?.opts.onRefreshHit?.();
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('lostpointercapture', end);

  for (const b of ampm) {
    b.addEventListener('click', () => { sel.pm = b.dataset.pm === '1'; update(); });
  }
  el.querySelector('.clock-cancel').addEventListener('click', () => closeAlarm());
  el.querySelector('.clock-ok').addEventListener('click', () => doSnooze(resolveClockTime(sel, nowOf())));

  update();
  return el;
}
