import { test, expect } from 'vitest';
import {
  emptyState, addTask, renameTask, deleteTask, completeTask, hasChildren,
  restoreCompleted, purgeCompleted, visibleTasks,
} from '../src/core/model.js';
import { elapsedMs } from '../src/core/growth.js';

const DAY = 24 * 3600_000;

test('emptyState defaults', () => {
  expect(emptyState()).toEqual({
    tasks: [], completed: [],
    settings: { scale: 100, opacity: 100, autoStart: true, sound: true },
    ui: { collapsed: false, pos: null },
  });
});

test('addTask puts new task on top', () => {
  const s0 = emptyState();
  const s1 = addTask(s0, 'A', 1000, 'a');
  const s2 = addTask(s1, 'B', 2000, 'b');
  expect(s2.tasks.map(t => t.title)).toEqual(['B', 'A']);
  expect(s2.tasks[0]).toEqual({
    id: 'b', title: 'B', parentId: null, growthStart: 2000, frozenMs: 0,
    hiddenAt: null, hiddenUntil: null, hiddenBy: null, isNew: false,
  });
  expect(s0.tasks).toHaveLength(0);
  expect(addTask(s0, 'X', 0).tasks[0].id).toMatch(/^[0-9a-f-]{36}$/);
});

test('renameTask changes only the title', () => {
  const s = addTask(emptyState(), 'A', 0, 'a');
  const r = renameTask(s, 'a', 'B');
  expect(r.tasks[0].title).toBe('B');
  expect(s.tasks[0].title).toBe('A');
});

test('completeTask moves leaf to completed', () => {
  let s = addTask(emptyState(), 'A', 0, 'a');
  s = addTask(s, 'B', 0, 'b');
  const r = completeTask(s, 'a', 5000);
  expect(r.tasks.map(t => t.id)).toEqual(['b']);
  expect(r.completed[0]).toEqual({ id: 'a', title: 'A', completedAt: 5000, elapsedMs: 5000 });
  const r2 = completeTask(r, 'b', 6000);
  expect(r2.completed.map(d => d.id)).toEqual(['b', 'a']);
});

test('completeTask refuses task with children incl hidden', () => {
  let s = addTask(emptyState(), 'P', 0, 'p');
  s = addTask(s, 'C', 0, 'c');
  s = { ...s, tasks: s.tasks.map(t => t.id === 'c' ? { ...t, parentId: 'p', hiddenAt: 1, hiddenUntil: 999 } : t) };
  expect(hasChildren(s, 'p')).toBe(true);
  expect(completeTask(s, 'p', 10)).toBe(s);
});

test('deleteTask removes children and skips completed', () => {
  let s = addTask(emptyState(), 'P', 0, 'p');
  s = addTask(s, 'C', 0, 'c');
  s = addTask(s, 'O', 0, 'o');
  s = { ...s, tasks: s.tasks.map(t => t.id === 'c' ? { ...t, parentId: 'p' } : t) };
  const r = deleteTask(s, 'p');
  expect(r.tasks.map(t => t.id)).toEqual(['o']);
  expect(r.completed).toEqual([]);
});

test('restoreCompleted returns standalone on top keeping growth', () => {
  let s = addTask(emptyState(), 'A', 0, 'a');
  s = addTask(s, 'B', 0, 'b');
  s = completeTask(s, 'a', 7000);
  const r = restoreCompleted(s, 'a', 100_000);
  expect(r.completed).toEqual([]);
  expect(r.tasks[0]).toMatchObject({ id: 'a', title: 'A', parentId: null, frozenMs: 0, hiddenAt: null });
  expect(elapsedMs(r.tasks[0], 100_000)).toBe(7000);
  expect(r.tasks.map(t => t.id)).toEqual(['a', 'b']);
  expect(restoreCompleted(s, 'nope', 1)).toBe(s);
});

test('purgeCompleted keeps 3 days', () => {
  const now = 10 * DAY;
  const s = { ...emptyState(), completed: [
    { id: 'keep', title: 'k', completedAt: now - 3 * DAY + 1, elapsedMs: 0 },
    { id: 'drop', title: 'd', completedAt: now - 3 * DAY - 1, elapsedMs: 0 },
  ] };
  expect(purgeCompleted(s, now).completed.map(d => d.id)).toEqual(['keep']);
});

test('visibleTasks filters hidden', () => {
  let s = addTask(emptyState(), 'A', 0, 'a');
  s = addTask(s, 'B', 0, 'b');
  s = { ...s, tasks: s.tasks.map(t => t.id === 'a' ? { ...t, hiddenUntil: 5 } : t) };
  expect(visibleTasks(s).map(t => t.id)).toEqual(['b']);
});
