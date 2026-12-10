import { test, expect } from 'vitest';
import { clampToLines } from '../src/core/textLimit.js';

test('clampToLines keeps longest fitting prefix', () => {
  expect(clampToLines('abcdefghij', s => s.length <= 6)).toBe('abcdef');
  expect(clampToLines('abc', () => true)).toBe('abc');
});
test('clampToLines never splits surrogate pairs', () => {
  expect(clampToLines('a😀b', s => s.length <= 2)).toBe('a');
  expect(clampToLines('😀😀', s => s.length <= 2)).toBe('😀');
});
test('clampToLines empty when nothing fits', () => {
  expect(clampToLines('abc', () => false)).toBe('');
});
