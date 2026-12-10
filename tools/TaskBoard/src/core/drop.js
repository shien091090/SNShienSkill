// 拖曳放下規則(純邏輯)。陣列順序 = 顯示順序;每個最上層任務後面緊接它所有子任務。

function insertAt(list, index, items) {
  return [...list.slice(0, index), ...items, ...list.slice(index)];
}

export function applyDrop(state, dragId, target) {
  const drag = state.tasks.find(t => t.id === dragId);
  if (!drag) return state;
  const byId = id => state.tasks.find(t => t.id === id);
  const kids = state.tasks.filter(t => t.parentId === dragId);
  const kidIds = new Set(kids.map(t => t.id));
  const rest = state.tasks.filter(t => t.id !== dragId && !kidIds.has(t.id));
  const done = tasks => ({ ...state, tasks });

  if (target.kind === 'onto') {
    const dest = byId(target.id);
    if (!dest) return state;
    const newParent = dest.parentId ?? dest.id;
    if (newParent === dragId || kidIds.has(newParent)) return state;
    const moved = [drag, ...kids].map(t => ({ ...t, parentId: newParent }));
    let last = -1;
    rest.forEach((t, i) => { if (t.id === newParent || t.parentId === newParent) last = i; });
    if (last < 0) return state;
    return done(insertAt(rest, last + 1, moved));
  }

  if (target.kind !== 'between') return state;
  const { parentId, beforeId } = target;
  if (beforeId === dragId || parentId === dragId) return state;

  if (parentId == null) {
    const moved = [{ ...drag, parentId: null }, ...kids];
    if (beforeId == null) return done([...rest, ...moved]);
    const before = rest.find(t => t.id === beforeId);
    if (!before) return state;
    const blockHead = before.parentId ?? before.id;
    const headIdx = rest.findIndex(t => t.id === blockHead);
    if (headIdx < 0) return state;
    return done(insertAt(rest, headIdx, moved));
  }

  if (kidIds.has(parentId)) return state;
  const parentTask = rest.find(t => t.id === parentId);
  if (!parentTask || parentTask.parentId != null) return state;
  const moved = [drag, ...kids].map(t => ({ ...t, parentId }));
  if (beforeId == null) {
    let last = -1;
    rest.forEach((t, i) => { if (t.id === parentId || t.parentId === parentId) last = i; });
    return done(insertAt(rest, last + 1, moved));
  }
  const idx = rest.findIndex(t => t.id === beforeId && t.parentId === parentId);
  if (idx < 0) return state;
  return done(insertAt(rest, idx, moved));
}
