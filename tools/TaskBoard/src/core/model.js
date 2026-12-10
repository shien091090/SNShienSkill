import { elapsedMs } from './growth.js';

const KEEP_COMPLETED_MS = 3 * 24 * 3600_000;

export function emptyState() {
  return {
    tasks: [],
    completed: [],
    settings: { scale: 100, opacity: 100, autoStart: true, sound: true },
    ui: { collapsed: false, pos: null },
  };
}

export function addTask(state, title, now, id = crypto.randomUUID()) {
  const task = {
    id, title, parentId: null, growthStart: now, frozenMs: 0,
    hiddenAt: null, hiddenUntil: null, hiddenBy: null, isNew: false,
  };
  return { ...state, tasks: [task, ...state.tasks] };
}

export function renameTask(state, id, title) {
  return { ...state, tasks: state.tasks.map(t => (t.id === id ? { ...t, title } : t)) };
}

// 刪主任務會連子任務一起刪; 但單獨設了鬧鐘、正在隱藏中的子任務留下來,
// 變成獨立任務放在主任務原本的位置, 時間到照樣回來(規格 7.4)
export function deleteTask(state, id) {
  const keep = t => t.parentId === id && t.hiddenUntil != null && t.hiddenBy == null;
  const tasks = [];
  for (const t of state.tasks) {
    if (t.id === id) {
      for (const k of state.tasks) if (keep(k)) tasks.push({ ...k, parentId: null });
    } else if (t.parentId !== id) {
      tasks.push(t);
    }
  }
  return { ...state, tasks };
}

export function hasChildren(state, id) {
  return state.tasks.some(t => t.parentId === id);
}

export function completeTask(state, id, now) {
  const task = state.tasks.find(t => t.id === id);
  if (!task || hasChildren(state, id)) return state;
  const done = { id: task.id, title: task.title, completedAt: now, elapsedMs: elapsedMs(task, now) };
  return {
    ...state,
    tasks: state.tasks.filter(t => t.id !== id),
    completed: [done, ...state.completed],
  };
}

export function restoreCompleted(state, doneId, now) {
  const done = state.completed.find(d => d.id === doneId);
  if (!done) return state;
  const task = {
    id: done.id, title: done.title, parentId: null,
    growthStart: now - done.elapsedMs, frozenMs: 0,
    hiddenAt: null, hiddenUntil: null, hiddenBy: null, isNew: false,
  };
  return {
    ...state,
    tasks: [task, ...state.tasks],
    completed: state.completed.filter(d => d.id !== doneId),
  };
}

export function purgeCompleted(state, now) {
  return { ...state, completed: state.completed.filter(d => d.completedAt >= now - KEEP_COMPLETED_MS) };
}

export function visibleTasks(state) {
  return state.tasks.filter(t => t.hiddenUntil == null);
}

// ---- 鬧鐘隱藏 / 到期回來 / 放回 ----

export function snooze(state, id, until, now) {
  const target = state.tasks.find(t => t.id === id);
  if (!target) return state;
  const isMain = target.parentId == null;
  return {
    ...state,
    tasks: state.tasks.map(t => {
      // 隱藏時一併清掉紅點, 收合把手的紅點才不會因為看不到的任務一直亮著
      if (t.id === id) return { ...t, hiddenAt: now, hiddenUntil: until, hiddenBy: null, isNew: false };
      if (isMain && t.parentId === id && t.hiddenUntil == null) {
        return { ...t, hiddenAt: now, hiddenUntil: until, hiddenBy: id, isNew: false };
      }
      return t;
    }),
  };
}

// frozenEnd: 凍結算到哪個時間點。手動放回 = now; 時間到自動回來 = 到期時間
// (程式關閉期間超過到期時間, 到期之後那段照常成長)
export function wake(task, now, frozenEnd = now) {
  const span = task.hiddenAt != null ? Math.max(0, frozenEnd - task.hiddenAt) : 0;
  return { ...task, frozenMs: task.frozenMs + span, hiddenAt: null, hiddenUntil: null, hiddenBy: null };
}

export function tick(state, now) {
  const woke = [];
  let tasks = state.tasks.map(t => {
    if (t.hiddenUntil != null && t.hiddenUntil <= now) {
      woke.push(t.id);
      return { ...wake(t, now, Math.min(now, t.hiddenUntil)), isNew: true };
    }
    return t;
  });
  const ids = new Set(tasks.map(t => t.id));
  const wokeSet = new Set(woke);
  const orphans = [];
  const rest = [];
  for (const t of tasks) {
    if (wokeSet.has(t.id) && t.parentId != null && !ids.has(t.parentId)) {
      orphans.push({ ...t, parentId: null });
    } else {
      rest.push(t);
    }
  }
  tasks = [...orphans, ...rest];
  return { state: purgeCompleted({ ...state, tasks }, now), woke };
}

export function restoreHidden(state, id, now) {
  const target = state.tasks.find(t => t.id === id);
  if (!target || target.hiddenUntil == null) return state;
  if (target.parentId != null) {
    const parent = state.tasks.find(t => t.id === target.parentId);
    // 單獨設鬧鐘的子任務, 主任務還在畫面上: 跟時間到一樣回到主任務底下原位
    if (target.hiddenBy == null && parent && parent.hiddenUntil == null) {
      return { ...state, tasks: state.tasks.map(t => (t.id === id ? wake(t, now) : t)) };
    }
    // 跟主任務一起隱藏的子任務單獨放回(或主任務已不在畫面上): 變成獨立任務放最上面(規格 7.6)
    const woken = { ...wake(target, now), parentId: null };
    return { ...state, tasks: [woken, ...state.tasks.filter(t => t.id !== id)] };
  }
  return {
    ...state,
    tasks: state.tasks.map(t =>
      t.id === id || (t.hiddenBy === id && t.hiddenUntil != null) ? wake(t, now) : t),
  };
}

export function displayRows(state) {
  const byId = new Map(state.tasks.map(t => [t.id, t]));
  return state.tasks
    .filter(t => t.hiddenUntil == null)
    .map(t => {
      const parent = t.parentId != null ? byId.get(t.parentId) : null;
      const depth = parent && parent.hiddenUntil == null ? 1 : 0;
      return { task: t, depth };
    });
}

export function clearNew(state, id) {
  return { ...state, tasks: state.tasks.map(t => (t.id === id ? { ...t, isNew: false } : t)) };
}

export function anyNew(state) {
  return state.tasks.some(t => t.isNew);
}

export function hiddenList(state, now) {
  return state.tasks
    .filter(t => t.hiddenUntil != null && t.hiddenBy == null)
    .map(t => ({
      task: t,
      remainingMs: Math.max(0, t.hiddenUntil - now),
      children: state.tasks.filter(c => c.hiddenBy === t.id && c.hiddenUntil != null),
    }));
}
