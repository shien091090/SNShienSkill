// 特效判斷(純函式): 比對前後兩次畫面, 決定這一批要播哪些特效與音效
import { displayRows } from './model.js';
import { stageOf } from './growth.js';

/** 畫面上(未隱藏)每個任務的成長階段: Map<id, stage> */
export function stageMap(state, now) {
  const m = new Map();
  for (const { task } of displayRows(state)) m.set(task.id, stageOf(task, now));
  return m;
}

/** 前後都在畫面上、且階段不同的任務 id */
export function stageChanges(prev, next) {
  const ids = [];
  for (const [id, stage] of next) {
    if (prev.has(id) && prev.get(id) !== stage) ids.push(id);
  }
  return ids;
}

/** next 有、prev 沒有的任務 id(新增出來的) */
export function addedIds(prevTasks, nextTasks) {
  const had = new Set(prevTasks.map((t) => t.id));
  return nextTasks.filter((t) => !had.has(t.id)).map((t) => t.id);
}

/**
 * 一次重畫要播的特效。
 * prevStages 為 null = 第一次畫(啟動載入), 什麼都不播。
 * added / woke: 這批由「新增」與「時間到回來」帶進來的 id; 只算現在還在畫面上的。
 * 同一張卡只播一種: 新增 > 回來 > 成長。每種音效一批最多一次。
 * 回傳 { add: id[], wake: id[], evolve: id[], sounds: string[] }
 */
export function planEffects({ prevStages, nextStages, added = [], woke = [] }) {
  const none = { add: [], wake: [], evolve: [], sounds: [] };
  if (!prevStages) return none;
  const shown = (id) => nextStages.has(id);
  const add = [...new Set(added)].filter(shown);
  const wake = [...new Set(woke)].filter((id) => shown(id) && !add.includes(id));
  const evolve = stageChanges(prevStages, nextStages).filter((id) => !add.includes(id) && !wake.includes(id));
  const sounds = [];
  if (add.length) sounds.push('add');
  if (wake.length) sounds.push('wake');
  if (evolve.length) sounds.push('evolve');
  return { add, wake, evolve, sounds };
}
