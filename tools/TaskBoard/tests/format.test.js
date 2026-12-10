import { test, expect } from 'vitest';
import { formatRemaining, formatDoneTime, clampSetting, updateSettings, DEFAULT_SETTINGS } from '../src/core/format.js';
import { emptyState } from '../src/core/model.js';

test('formatRemaining: 未滿 1 小時用 分:秒', () => {
  expect(formatRemaining(12 * 60_000 + 34_000)).toBe('12:34 後');
  expect(formatRemaining(5_000)).toBe('0:05 後');
  expect(formatRemaining(4_200)).toBe('0:05 後'); // 進位
  expect(formatRemaining(0)).toBe('0:00 後');
  expect(formatRemaining(-3000)).toBe('0:00 後');
  expect(formatRemaining(3599_000)).toBe('59:59 後');
});
test('formatRemaining: 1 小時以上用 小時 分', () => {
  expect(formatRemaining(3600_000)).toBe('1 小時 00 分後');
  expect(formatRemaining(3600_000 + 5 * 60_000 + 30_000)).toBe('1 小時 05 分後');
  expect(formatRemaining(26 * 3600_000 + 59 * 60_000)).toBe('26 小時 59 分後');
});
test('formatDoneTime: 今天/昨天/更早', () => {
  const now = new Date(2026, 11, 10, 15, 0).getTime();
  expect(formatDoneTime(new Date(2026, 11, 10, 14, 32).getTime(), now)).toBe('今天 14:32');
  expect(formatDoneTime(new Date(2026, 11, 10, 0, 0).getTime(), now)).toBe('今天 00:00');
  expect(formatDoneTime(new Date(2026, 11, 9, 9, 10).getTime(), now)).toBe('昨天 09:10');
  expect(formatDoneTime(new Date(2026, 11, 8, 18, 0).getTime(), now)).toBe('12/08 18:00');
  // 跨月
  const jan1 = new Date(2027, 0, 1, 8, 0).getTime();
  expect(formatDoneTime(new Date(2026, 11, 31, 23, 59).getTime(), jan1)).toBe('昨天 23:59');
  expect(formatDoneTime(new Date(2026, 11, 30, 7, 5).getTime(), jan1)).toBe('12/30 07:05');
});
test('clampSetting: 範圍與每格 5', () => {
  expect(clampSetting('scale', 60)).toBe(70);
  expect(clampSetting('scale', 200)).toBe(150);
  expect(clampSetting('scale', 103)).toBe(105);
  expect(clampSetting('opacity', 10)).toBe(20);
  expect(clampSetting('opacity', 100)).toBe(100);
  expect(clampSetting('opacity', NaN)).toBe(100);
});
test('updateSettings: 夾限、布林、回復預設', () => {
  const s = emptyState();
  const a = updateSettings(s, { scale: 140, opacity: 35, autoStart: false, sound: false });
  expect(a.settings).toEqual({ scale: 140, opacity: 35, autoStart: false, sound: false });
  expect(s.settings.scale).toBe(100); // 不改原物件
  expect(updateSettings(a, { opacity: 5 }).settings.opacity).toBe(20);
  expect(updateSettings(a, { ...DEFAULT_SETTINGS }).settings).toEqual(DEFAULT_SETTINGS);
});
