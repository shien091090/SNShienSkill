import { test, expect } from 'vitest';
import { stageMap, stageChanges, addedIds, planEffects } from '../src/core/effects.js';

const H = 3600_000;
const t = (id, ageMs, now, extra = {}) => ({
  id, title: id, parentId: null, growthStart: now - ageMs, frozenMs: 0,
  hiddenAt: null, hiddenUntil: null, hiddenBy: null, isNew: false, ...extra,
});

test('stageMap only covers visible tasks', () => {
  const now = 100 * H;
  const s = { tasks: [t('a', 0, now), t('b', 4 * H, now), t('h', 4 * H, now, { hiddenAt: now - H, hiddenUntil: now + H })] };
  const m = stageMap(s, now);
  expect([...m]).toEqual([['a', 0], ['b', 3]]);
});

test('stageChanges ignores new and removed ids', () => {
  const prev = new Map([['a', 0], ['b', 2], ['gone', 1]]);
  const next = new Map([['a', 1], ['b', 2], ['new', 0]]);
  expect(stageChanges(prev, next)).toEqual(['a']);
});

test('addedIds', () => {
  expect(addedIds([{ id: 'a' }], [{ id: 'n' }, { id: 'a' }])).toEqual(['n']);
  expect(addedIds([{ id: 'a' }], [{ id: 'a' }])).toEqual([]);
});

test('planEffects: first render plays nothing', () => {
  const next = new Map([['a', 3]]);
  expect(planEffects({ prevStages: null, nextStages: next, added: ['a'], woke: ['a'] }))
    .toEqual({ add: [], wake: [], evolve: [], sounds: [] });
});

test('planEffects: one sound per kind per batch, one effect per card', () => {
  const prev = new Map([['a', 0], ['b', 0], ['c', 1]]);
  const next = new Map([['a', 1], ['b', 1], ['c', 2], ['n', 0], ['w', 2], ['w2', 0]]);
  const p = planEffects({ prevStages: prev, nextStages: next, added: ['n'], woke: ['w', 'w2', 'n'] });
  expect(p.add).toEqual(['n']);
  expect(p.wake).toEqual(['w', 'w2']);
  expect(p.evolve).toEqual(['a', 'b', 'c']);
  expect(p.sounds).toEqual(['add', 'wake', 'evolve']);
});

test('planEffects: woke id not on screen (still under collapsed/hidden parent) is skipped', () => {
  const prev = new Map([['a', 0]]);
  const next = new Map([['a', 0]]);
  expect(planEffects({ prevStages: prev, nextStages: next, woke: ['x'] }))
    .toEqual({ add: [], wake: [], evolve: [], sounds: [] });
});
