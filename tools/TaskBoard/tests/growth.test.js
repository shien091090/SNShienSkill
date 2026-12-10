import { test, expect } from 'vitest';
import { STAGE_MS, elapsedMs, stageOf, resetGrowth } from '../src/core/growth.js';
test('stage thresholds', () => {
  const m = 60_000, h = 60 * m;
  expect(STAGE_MS).toEqual([0, 30 * m, h, 3 * h, 5 * h, 24 * h, 36 * h]);
});
test('stageOf uses wall time minus frozen and current hidden span', () => {
  const t = { growthStart: 0, frozenMs: 10 * 60_000, hiddenAt: null, hiddenUntil: null };
  expect(stageOf(t, 39 * 60_000)).toBe(0);
  expect(stageOf(t, 40 * 60_000)).toBe(1);
  const hidden = { ...t, hiddenAt: 40 * 60_000, hiddenUntil: 999e9 };
  expect(stageOf(hidden, 50 * 3600_000)).toBe(1);
  expect(stageOf({ ...t, frozenMs: 0 }, 36 * 3600_000)).toBe(6);
});
test('elapsedMs never goes below 0', () => {
  expect(elapsedMs({ growthStart: 100, frozenMs: 0, hiddenAt: null }, 50)).toBe(0);
});
test('resetGrowth', () => {
  const t = { growthStart: 0, frozenMs: 5 };
  expect(resetGrowth(t, 1000)).toMatchObject({ growthStart: 1000, frozenMs: 0 });
  expect(t.growthStart).toBe(0);
});
