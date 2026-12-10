const m = 60_000;
const h = 60 * m;

// 成長階段門檻(毫秒): 種子/小麥/麵粉/麵團/麵包/吃掉一半的麵包/空盤子
export const STAGE_MS = [0, 30 * m, h, 3 * h, 5 * h, 24 * h, 36 * h];

// 成長時間 = 實際經過時間 - 已凍結時間 - 目前這次隱藏已過的時間
export function elapsedMs(task, now) {
  const hiddenSpan = task.hiddenAt != null ? now - task.hiddenAt : 0;
  return Math.max(0, now - task.growthStart - task.frozenMs - hiddenSpan);
}

export function stageOf(task, now) {
  const e = elapsedMs(task, now);
  let stage = 0;
  for (let i = 0; i < STAGE_MS.length; i++) if (e >= STAGE_MS[i]) stage = i;
  return stage;
}

export function resetGrowth(task, now) {
  return { ...task, growthStart: now, frozenMs: 0 };
}
