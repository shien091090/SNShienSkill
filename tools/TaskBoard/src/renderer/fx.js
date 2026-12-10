// 動態特效: 全部用 Web Animations API 做一次性的動畫; 粒子是短命的絕對定位元素, 播完就移除。
// 閒置時沒有任何動畫在跑(紅點脈動除外, 那是 CSS 的小元素)。
// 系統設定「減少動態」時: 特效縮短或略過, 但回傳的 Promise 照樣完成(後續邏輯照跑)。

const SAFETY_MS = 300; // 動畫被系統暫停(視窗隱藏等)時的保險: 最長多等這麼久就當作結束

const reduced = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

let layer = null;
// 粒子層: 蓋滿視窗、不吃滑鼠, 粒子不會被小卡欄的捲動區切掉
function fxLayer() {
  if (layer?.isConnected) return layer;
  layer = document.createElement('div');
  layer.className = 'fx-layer';
  document.body.appendChild(layer);
  return layer;
}

// 等動畫播完(被取消也算完), 最多等 ms + 保險時間
function done(anims, ms) {
  const all = Promise.all(anims.map((a) => a.finished.catch(() => {})));
  return Promise.race([all, new Promise((r) => setTimeout(r, ms + SAFETY_MS))]).then(() => {});
}

function particle(cls, x, y, size) {
  const p = document.createElement('span');
  p.className = `fx-p ${cls}`;
  p.style.left = `${x - size / 2}px`;
  p.style.top = `${y - size / 2}px`;
  p.style.width = p.style.height = `${size}px`;
  fxLayer().appendChild(p);
  return p;
}

const center = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, r };
};

// ---------- 完成: 蓋印章 → 彈一下 → 縮小往右上飛走 + 星星 ----------

const COMPLETE_MS = 640;
const STAMP_MS = 170;

/** 播完才 resolve; 卡片停在飛走後的狀態(不可見), 等呼叫端移除 */
export function complete(cardEl) {
  if (!cardEl?.isConnected) return Promise.resolve();
  cardEl.classList.add('completing'); // 動畫中不再接受任何點擊
  if (reduced()) {
    const a = cardEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' });
    return done([a], 120);
  }

  const stamp = document.createElement('span');
  stamp.className = 'fx-stamp';
  stamp.textContent = '完成';
  cardEl.appendChild(stamp);

  const anims = [];
  anims.push(stamp.animate([
    { transform: 'translate(-50%, -50%) rotate(-14deg) scale(2.4)', opacity: 0 },
    { transform: 'translate(-50%, -50%) rotate(-14deg) scale(.9)', opacity: 1, offset: 0.75 },
    { transform: 'translate(-50%, -50%) rotate(-14deg) scale(1)', opacity: 1 },
  ], { duration: STAMP_MS, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' }));

  // 0.27 = 印章落下的瞬間(170 / 640)
  anims.push(cardEl.animate([
    { transform: 'none', opacity: 1, offset: 0 },
    { transform: 'none', opacity: 1, offset: 0.25 },
    { transform: 'scale(.93, .9)', opacity: 1, offset: 0.31 },
    { transform: 'scale(1.05)', opacity: 1, offset: 0.4 },
    { transform: 'scale(1)', opacity: 1, offset: 0.48 },
    { transform: 'translate(70px, -60px) rotate(14deg) scale(.25)', opacity: 0, offset: 1 },
  ], { duration: COMPLETE_MS, easing: 'ease-in-out', fill: 'forwards' }));

  // 子任務的連接線跟著淡掉
  const curve = cardEl.parentElement?.querySelector(':scope > .curve');
  if (curve) anims.push(curve.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, delay: 300, fill: 'forwards' }));

  // 星星: 印章落下時從卡片中心往外噴
  const { x, y } = center(cardEl);
  const n = 8;
  const stars = [];
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const dist = 46 + Math.random() * 30;
    const size = 12 + Math.random() * 7;
    const s = particle('fx-star', x + Math.cos(ang) * 30, y + Math.sin(ang) * 10, size);
    stars.push(s);
    anims.push(s.animate([
      { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 0 },
      { transform: `translate(${Math.cos(ang) * dist * 0.4}px, ${Math.sin(ang) * dist * 0.3}px) scale(1.15) rotate(70deg)`, opacity: 1, offset: 0.2 },
      { transform: `translate(${Math.cos(ang) * dist * 0.8}px, ${Math.sin(ang) * dist * 0.5 + 6}px) scale(.9) rotate(150deg)`, opacity: 1, offset: 0.7 },
      { transform: `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist * 0.6 + 14}px) scale(.5) rotate(200deg)`, opacity: 0 },
    ], { duration: 440, delay: STAMP_MS - 10, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'backwards' }));
  }

  return done(anims, COMPLETE_MS).then(() => { stars.forEach((s) => s.remove()); });
}

// ---------- 新增: 從上方彈跳落下 ----------

export function add(cardEl) {
  if (!cardEl || reduced()) return Promise.resolve();
  const a = cardEl.animate([
    { transform: 'translateY(-46px)', opacity: 0, offset: 0 },
    { transform: 'translateY(0) scale(1.03, .94)', opacity: 1, offset: 0.55 },
    { transform: 'translateY(-7px)', offset: 0.75 },
    { transform: 'translateY(0)', offset: 1 },
  ], { duration: 420, easing: 'cubic-bezier(.3,.6,.4,1)' });
  return done([a], 420);
}

// ---------- 拖曳放下: 落地時輕輕彈一下 ----------

export function drop(cardEl) {
  if (!cardEl || reduced()) return Promise.resolve();
  const a = cardEl.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(1.03, .94)', offset: 0.35 },
    { transform: 'scale(.99, 1.02)', offset: 0.7 },
    { transform: 'scale(1)' },
  ], { duration: 240, delay: 120, easing: 'ease-out' });
  return done([a], 360);
}

// ---------- 成長階段改變: 圖示彈跳縮放 + 小煙 ----------

export function evolve(iconEl) {
  if (!iconEl || reduced()) return Promise.resolve();
  const anims = [iconEl.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(.6)', offset: 0.2 },
    { transform: 'scale(1.45)', offset: 0.5 },
    { transform: 'scale(.92)', offset: 0.75 },
    { transform: 'scale(1)' },
  ], { duration: 520, easing: 'ease-out' })];
  const { x, y, r } = center(iconEl);
  const puffs = [];
  for (let i = 0; i < 5; i++) {
    const ang = -Math.PI / 2 + (i - 2) * 0.75 + (Math.random() - 0.5) * 0.3;
    const dist = r.width * 0.55 + Math.random() * 8;
    const size = 10 + Math.random() * 6;
    const p = particle('fx-smoke', x + Math.cos(ang) * 6, y + Math.sin(ang) * 6, size);
    puffs.push(p);
    anims.push(p.animate([
      { transform: 'translate(0,0) scale(.4)', opacity: 0 },
      { transform: `translate(${Math.cos(ang) * dist * 0.5}px, ${Math.sin(ang) * dist * 0.5}px) scale(1)`, opacity: 0.9, offset: 0.3 },
      { transform: `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist - 8}px) scale(1.5)`, opacity: 0 },
    ], { duration: 480, delay: 80 + i * 20, easing: 'ease-out', fill: 'backwards' }));
  }
  return done(anims, 620).then(() => { puffs.forEach((p) => p.remove()); });
}

// ---------- 時間到回來: 卡片彈出(紅點脈動是 CSS) ----------

export function wake(cardEl) {
  if (!cardEl || reduced()) return Promise.resolve();
  const a = cardEl.animate([
    { transform: 'scale(.5)', opacity: 0 },
    { transform: 'scale(1.08)', opacity: 1, offset: 0.6 },
    { transform: 'scale(.97)', offset: 0.8 },
    { transform: 'scale(1)' },
  ], { duration: 420, easing: 'cubic-bezier(.3,.7,.4,1)' });
  return done([a], 420);
}

// ---------- 收合 / 展開: 抽屜滑出 / 滑入 ----------

export const DRAWER_MS = 220;

/**
 * el 往 edge 那一側滑出(open=false)或從那一側滑入(open=true); 播完 resolve。
 * 滑出不保留終點畫面: 呼叫端要在 resolve 當下(同一個 microtask)把 el 藏起來, 才不會閃回原位
 */
export function drawer(el, open, edge = 'right') {
  if (!el || reduced()) return Promise.resolve();
  const out = `translateX(${edge === 'left' ? '-110%' : '110%'})`;
  const frames = [{ transform: out, opacity: 0.4 }, { transform: 'none', opacity: 1 }];
  const a = el.animate(open ? frames : frames.reverse(), {
    duration: DRAWER_MS,
    easing: open ? 'cubic-bezier(.2,.8,.3,1)' : 'cubic-bezier(.6,0,.8,.4)',
  });
  return done([a], DRAWER_MS);
}

export const fx = { complete, add, drop, evolve, wake, drawer };
