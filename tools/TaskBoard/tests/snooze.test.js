import { test, expect } from 'vitest';
import {
  emptyState, hasChildren, snooze, wake, tick, restoreHidden, displayRows,
  clearNew, anyNew, hiddenList, deleteTask,
} from '../src/core/model.js';
import { elapsedMs } from '../src/core/growth.js';

const H = 3600_000;
const mk = (id, over = {}) => ({
  id, title: id, parentId: null, growthStart: 0, frozenMs: 0,
  hiddenAt: null, hiddenUntil: null, hiddenBy: null, isNew: false, ...over,
});
const st = (...tasks) => ({ ...emptyState(), tasks });
const get = (s, id) => s.tasks.find(t => t.id === id);

test('snooze main hides visible children but not already-hidden child', () => {
  const s0 = st(
    mk('m'), mk('c1', { parentId: 'm' }),
    mk('c2', { parentId: 'm', hiddenAt: 50, hiddenUntil: 999, hiddenBy: null }),
  );
  const s = snooze(s0, 'm', 5000, 100);
  expect(get(s, 'm')).toMatchObject({ hiddenAt: 100, hiddenUntil: 5000, hiddenBy: null });
  expect(get(s, 'c1')).toMatchObject({ hiddenAt: 100, hiddenUntil: 5000, hiddenBy: 'm' });
  expect(get(s, 'c2')).toMatchObject({ hiddenAt: 50, hiddenUntil: 999, hiddenBy: null });
});

test('growth frozen while hidden then resumes', () => {
  const s0 = st(mk('a'));
  const s1 = snooze(s0, 'a', 3 * H, H);
  expect(elapsedMs(get(s1, 'a'), 2 * H)).toBe(H);
  const w = wake(get(s1, 'a'), 3 * H);
  expect(w).toMatchObject({ frozenMs: 2 * H, hiddenAt: null, hiddenUntil: null, hiddenBy: null });
  expect(elapsedMs(w, 4 * H)).toBe(2 * H);
});

test('wake after long absence', () => {
  const s0 = snooze(st(mk('a')), 'a', 2 * H, H);
  const { state, woke } = tick(s0, 100 * H);
  expect(woke).toEqual(['a']);
  expect(get(state, 'a').isNew).toBe(true);
  expect(get(state, 'a').hiddenUntil).toBeNull();
});

test('tick wakes when hiddenUntil equals now, not before', () => {
  const s0 = snooze(st(mk('a')), 'a', 2 * H, H);
  expect(tick(s0, 2 * H - 1).woke).toEqual([]);
  expect(tick(s0, 2 * H).woke).toEqual(['a']);
});

test('tick purges old completed', () => {
  const s0 = { ...st(), completed: [{ id: 'd', title: 'd', completedAt: 0, elapsedMs: 0 }] };
  expect(tick(s0, 4 * 24 * H).state.completed).toEqual([]);
});

test('woken child of deleted main becomes standalone on top', () => {
  const s0 = st(
    mk('x'),
    mk('c1', { parentId: 'gone', hiddenAt: 0, hiddenUntil: 10 }),
    mk('y'),
    mk('c2', { parentId: 'gone', hiddenAt: 0, hiddenUntil: 10 }),
  );
  const { state, woke } = tick(s0, 20);
  expect(woke).toEqual(['c1', 'c2']);
  expect(state.tasks.map(t => t.id)).toEqual(['c1', 'c2', 'x', 'y']);
  expect(get(state, 'c1').parentId).toBeNull();
  expect(get(state, 'c2').parentId).toBeNull();
});

test('restoreHidden main brings block; child alone becomes standalone', () => {
  const s0 = st(
    mk('o'), mk('m'), mk('c1', { parentId: 'm' }),
    mk('c2', { parentId: 'm', hiddenAt: 10, hiddenUntil: 999, hiddenBy: null }),
  );
  const s1 = snooze(s0, 'm', 1000, 100);
  const s2 = restoreHidden(s1, 'm', 500);
  expect(get(s2, 'm')).toMatchObject({ hiddenAt: null, hiddenUntil: null, frozenMs: 400, isNew: false });
  expect(get(s2, 'c1')).toMatchObject({ hiddenAt: null, hiddenBy: null, frozenMs: 400, parentId: 'm' });
  expect(get(s2, 'c2').hiddenUntil).toBe(999);

  const s3 = restoreHidden(s1, 'c2', 500);
  expect(get(s3, 'c2')).toMatchObject({ hiddenUntil: null, parentId: null, isNew: false });
  expect(s3.tasks[0].id).toBe('c2');
  expect(get(s3, 'm').hiddenUntil).toBe(1000);
});

test('main shows no checkbox while all children hidden', () => {
  const s = snooze(st(mk('m'), mk('c', { parentId: 'm' })), 'c', 1000, 1);
  expect(hasChildren(s, 'm')).toBe(true);
});

test('child awake while main hidden shows at depth 0, rejoins when main wakes', () => {
  const s0 = st(mk('m'), mk('c', { parentId: 'm' }));
  const s1 = snooze(s0, 'm', 1000, 1);
  const s2 = restoreHidden(s1, 'c', 2);   // 先把子任務單獨放回
  // 改走另一情境: 子任務醒著、主任務隱藏
  const s3 = st(mk('m', { hiddenAt: 1, hiddenUntil: 1000 }), mk('c', { parentId: 'm' }));
  expect(displayRows(s3).map(r => [r.task.id, r.depth])).toEqual([['c', 0]]);
  expect(get(s3, 'c').parentId).toBe('m');
  const { state } = tick(s3, 1000);
  expect(displayRows(state).map(r => [r.task.id, r.depth])).toEqual([['m', 0], ['c', 1]]);
  expect(get(s2, 'c').parentId).toBeNull();
});

test('displayRows keeps array order, missing parent gives depth 0', () => {
  const s = st(mk('m'), mk('c', { parentId: 'm' }), mk('o', { parentId: 'nope' }));
  expect(displayRows(s).map(r => [r.task.id, r.depth])).toEqual([['m', 0], ['c', 1], ['o', 0]]);
});

test('clearNew and anyNew', () => {
  const s = st(mk('a', { isNew: true }), mk('b'));
  expect(anyNew(s)).toBe(true);
  const s2 = clearNew(s, 'a');
  expect(anyNew(s2)).toBe(false);
});

test('hiddenList groups hiddenBy children under main, standalone separate', () => {
  const s0 = st(
    mk('m'), mk('c1', { parentId: 'm' }),
    mk('c2', { parentId: 'm', hiddenAt: 1, hiddenUntil: 9000, hiddenBy: null }),
    mk('v'),
  );
  const s = snooze(s0, 'm', 5000, 100);
  const list = hiddenList(s, 1000);
  expect(list.map(e => e.task.id)).toEqual(['m', 'c2']);
  expect(list[0].remainingMs).toBe(4000);
  expect(list[0].children.map(c => c.id)).toEqual(['c1']);
  expect(list[1].remainingMs).toBe(8000);
  expect(list[1].children).toEqual([]);
  expect(hiddenList(s, 99999)[0].remainingMs).toBe(0);
});

// ---- 最終修正 ----

test('deleteTask keeps individually hidden children as standalone where the main was', () => {
  const s0 = st(
    mk('a'), mk('m'), mk('c1', { parentId: 'm' }),
    mk('c2', { parentId: 'm', hiddenAt: 10, hiddenUntil: 999, hiddenBy: null, frozenMs: 5 }),
    mk('c3', { parentId: 'm', hiddenAt: 20, hiddenUntil: 500, hiddenBy: 'm' }),
    mk('z'),
  );
  const s = deleteTask(s0, 'm');
  expect(s.tasks.map(t => t.id)).toEqual(['a', 'c2', 'z']);
  expect(get(s, 'c2')).toMatchObject({ parentId: null, hiddenAt: 10, hiddenUntil: 999, hiddenBy: null, frozenMs: 5 });
});

test('deleting a child deletes only it', () => {
  const s = deleteTask(st(mk('m'), mk('c', { parentId: 'm' }), mk('d', { parentId: 'm' })), 'c');
  expect(s.tasks.map(t => t.id)).toEqual(['m', 'd']);
});

test('timer wake after app was closed past hiddenUntil freezes only until hiddenUntil', () => {
  const s0 = snooze(st(mk('a')), 'a', 2 * H, H);
  const { state } = tick(s0, 100 * H);
  expect(get(state, 'a').frozenMs).toBe(H);
  expect(elapsedMs(get(state, 'a'), 100 * H)).toBe(99 * H);
});

test('manual restore freezes until now', () => {
  const s0 = snooze(st(mk('a')), 'a', 5 * H, H);
  expect(get(restoreHidden(s0, 'a', 3 * H), 'a').frozenMs).toBe(2 * H);
});

test('manual restore of individually hidden child rejoins visible main in place', () => {
  const s0 = st(mk('o'), mk('m'), mk('c1', { parentId: 'm' }), mk('c2', { parentId: 'm' }));
  const s1 = snooze(s0, 'c1', 1000, 100);
  const s2 = restoreHidden(s1, 'c1', 300);
  expect(s2.tasks.map(t => t.id)).toEqual(['o', 'm', 'c1', 'c2']);
  expect(get(s2, 'c1')).toMatchObject({ parentId: 'm', hiddenUntil: null, frozenMs: 200, isNew: false });
  expect(displayRows(s2).map(r => [r.task.id, r.depth])).toEqual([['o', 0], ['m', 0], ['c1', 1], ['c2', 1]]);
  // 跟時間到自動回來的結果一樣(除了紅點)
  const { state } = tick(s1, 1000);
  expect(state.tasks.map(t => [t.id, t.parentId])).toEqual(s2.tasks.map(t => [t.id, t.parentId]));
});

test('restoring one child hidden together with its main makes it standalone on top', () => {
  const s0 = st(mk('o'), mk('m'), mk('c1', { parentId: 'm' }), mk('c2', { parentId: 'm' }));
  const s1 = snooze(s0, 'm', 1000, 100);
  const s2 = restoreHidden(s1, 'c2', 300);
  expect(s2.tasks[0]).toMatchObject({ id: 'c2', parentId: null, hiddenUntil: null, hiddenBy: null });
  expect(get(s2, 'm').hiddenUntil).toBe(1000);
  expect(get(s2, 'c1')).toMatchObject({ hiddenUntil: 1000, hiddenBy: 'm' });
  expect(hiddenList(s2, 300)[0].children.map(c => c.id)).toEqual(['c1']);
});

test('snooze clears red dot of tasks it hides', () => {
  const s0 = st(mk('m'), mk('c', { parentId: 'm', isNew: true }));
  const s = snooze(s0, 'm', 1000, 1);
  expect(anyNew(s)).toBe(false);
});
