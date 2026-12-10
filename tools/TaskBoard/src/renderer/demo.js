// ?demo=1 / ?demo=2(20+ 筆): 記憶體中的示範資料與假的 window.taskboard, 不碰真實存檔
import { emptyState } from '../core/model.js';
import { pickSide } from '../main/geometry.js';

const M = 60_000;
const HR = 60 * M;

function task(id, title, ageMs, now, extra = {}) {
  return {
    id, title, parentId: null, growthStart: now - ageMs, frozenMs: 0,
    hiddenAt: null, hiddenUntil: null, hiddenBy: null, isNew: false, ...extra,
  };
}

export function demoState(variant, now = Date.now()) {
  const tasks = [
    task('m1', '頒獎動畫收尾', 3.5 * HR, now),
    task('c1', '找勝利音效', 40 * M, now, { parentId: 'm1' }),
    task('c2', '彩帶粒子調慢一點', 5 * M, now, { parentId: 'm1' }),
    task('n1', '回覆美術風格回饋，順便確認角色立繪的尺寸規格', 6 * HR, now, { isNew: true }),
    task('m2', '整理下一波遊戲名單', 30 * HR, now),
    task('c3', '列出候選', 2 * HR, now, { parentId: 'm2' }),
    task('t1', '訂下週會議室', 2 * M, now),
    task('t2', '寄出季度報表給財務，附上上個月的對帳單', 40 * HR, now),
    task('h1', '跟美術對素材規格', 1 * HR, now, { hiddenAt: now - 10 * M, hiddenUntil: now + 20 * M }),
  ];
  const extra = { tasks: [], completed: [] };
  if (variant === '3') {
    // 隱藏區示範: 主任務帶 2 個子任務一起隱藏、超過 1 小時的隱藏、最近 3 天的已完成
    extra.tasks.push(
      task('h2', '紙模型試折', 3 * HR, now, { hiddenAt: now - 5 * M, hiddenUntil: now + 72 * M + 5_000 }),
      task('h3', '買膠水', 1 * HR, now, { parentId: 'h2', hiddenAt: now - 5 * M, hiddenUntil: now + 72 * M + 5_000, hiddenBy: 'h2' }),
      task('h4', '印出第二版展開圖', 1 * HR, now, { parentId: 'h2', hiddenAt: now - 5 * M, hiddenUntil: now + 72 * M + 5_000, hiddenBy: 'h2' }),
    );
    const at = (dDay, h, m) => {
      const d = new Date(now);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() - dDay, h, m).getTime();
    };
    const today = new Date(now);
    const earlier = Math.max(0, today.getHours() * 60 + today.getMinutes() - 20); // 今天稍早
    extra.completed.push(
      { id: 'd1', title: '回覆客戶的報價信', completedAt: at(0, Math.floor(earlier / 60), earlier % 60), elapsedMs: 2 * HR },
      { id: 'd2', title: '更新簡報封面', completedAt: at(1, 9, 10), elapsedMs: 5 * HR },
      { id: 'd3', title: '整理桌面捷徑，順便把下載資料夾清一清', completedAt: at(2, 18, 0), elapsedMs: 26 * HR },
    );
  }
  if (variant === '2') {
    for (let i = 1; i <= 18; i++) tasks.push(task(`x${i}`, `示範任務第 ${i} 項`, i * 2 * HR, now));
  }
  return { ...emptyState(), tasks: [...tasks, ...extra.tasks], completed: extra.completed };
}

export function demoApi(variant) {
  let saved = demoState(variant);
  return {
    load: async () => saved,
    save: async (s) => { await new Promise((r) => setTimeout(r, 20)); saved = s; (window.__ioLog ||= []).push('save'); },
    setIgnoreMouse() {},
    moveBy() {},
    // 示範模式的收合: 記下呼叫, 邊緣用 window.__collapseEdge 模擬(預設右緣)
    async setCollapsed(on) {
      (window.__collapsedCalls ||= []).push(on);
      return on ? (window.__collapseEdge || 'right') : null;
    },
    async getCollapsed() { return { collapsed: false, edge: null }; },
    setScale(pct) { (window.__scaleCalls ||= []).push(pct); },
    // 示範模式的螢幕空間: window.__room = { left, right }(小卡欄左右兩側可用的 CSS px), 沒設 = 左邊很寬
    popupSide(needCss) {
      const r = window.__room;
      if (!r) return 'left';
      return pickSide({ x: r.left, y: 0, width: 340, height: 1 }, needCss, { x: 0, y: 0, width: r.left + 340 + r.right, height: 1 });
    },
    // 示範模式無法真的加寬視窗: 記下最後一次要求的寬度、側邊與呼叫紀錄, 截圖時用 --width 模擬
    setExtraWidth(px, side = 'left') {
      window.__extraWidth = px;
      window.__extraSide = side;
      (window.__extraWidthCalls ||= []).push(px);
    },
    setAutoStart(on) { (window.__autoStartCalls ||= []).push(on); },
    quit() { (window.__ioLog ||= []).push('quit'); },
    __saved: () => saved,
  };
}
