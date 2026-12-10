import { test, expect } from 'vitest';
import { clampToDisplays, nearestEdge, pickSide, widenBounds } from '../src/main/geometry.js';

const d1 = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const d2 = { workArea: { x: 1920, y: 0, width: 1280, height: 1000 } };

test('clampToDisplays off-screen', () => {
  expect(clampToDisplays({ x: 5000, y: 0 }, 340, [d1], 0)).toEqual({ x: 1920 - 340, y: 0 });
});
test('clampToDisplays null goes to primary right edge', () => {
  expect(clampToDisplays(null, 340, [d1, d2], 1)).toEqual({ x: 3200 - 340, y: 0 });
});
test('clampToDisplays keeps valid pos', () => {
  expect(clampToDisplays({ x: 100, y: 50 }, 340, [d1], 0)).toEqual({ x: 100, y: 50 });
});
test('clampToDisplays window sticking out right edge is off-screen', () => {
  expect(clampToDisplays({ x: 1700, y: 0 }, 340, [d1], 0)).toEqual({ x: 1580, y: 0 });
});
test('clampToDisplays valid on second display', () => {
  expect(clampToDisplays({ x: 2000, y: 10 }, 340, [d1, d2], 0)).toEqual({ x: 2000, y: 10 });
});
test('nearestEdge', () => {
  expect(nearestEdge({ x: 100, y: 0, width: 340, height: 500 }, d1.workArea)).toBe('left');
  expect(nearestEdge({ x: 1500, y: 0, width: 340, height: 500 }, d1.workArea)).toBe('right');
});

const wa = d1.workArea;
test('pickSide: 左邊放得下就往左', () => {
  expect(pickSide({ x: 1500, y: 0, width: 340, height: 900 }, 300, wa)).toBe('left');
  expect(pickSide({ x: 300, y: 0, width: 340, height: 900 }, 300, wa)).toBe('left');
});
test('pickSide: 靠左邊緣放不下就往右', () => {
  expect(pickSide({ x: 0, y: 0, width: 340, height: 900 }, 300, wa)).toBe('right');
  expect(pickSide({ x: 299, y: 0, width: 340, height: 900 }, 300, wa)).toBe('right');
});
test('pickSide: 兩邊都放不下選空間大的', () => {
  const small = { x: 0, y: 0, width: 600, height: 500 };
  expect(pickSide({ x: 200, y: 0, width: 340, height: 500 }, 300, small)).toBe('left');
  expect(pickSide({ x: 50, y: 0, width: 340, height: 500 }, 300, small)).toBe('right');
});
test('pickSide: 第二螢幕的左緣', () => {
  expect(pickSide({ x: 1920, y: 0, width: 340, height: 900 }, 300, d2.workArea)).toBe('right');
});

test('widenBounds left: 右緣不動', () => {
  const b = { x: 1500, y: 40, width: 340, height: 900 };
  expect(widenBounds(b, 290, 'left', wa)).toEqual({ x: 1210, y: 40, width: 630, height: 900 });
});
test('widenBounds right: 左緣不動', () => {
  const b = { x: 0, y: 40, width: 340, height: 900 };
  expect(widenBounds(b, 290, 'right', wa)).toEqual({ x: 0, y: 40, width: 630, height: 900 });
});
test('widenBounds 夾回工作區內', () => {
  expect(widenBounds({ x: 100, y: 0, width: 340, height: 900 }, 300, 'left', wa))
    .toEqual({ x: 0, y: 0, width: 640, height: 900 });
  expect(widenBounds({ x: 1700, y: 0, width: 340, height: 900 }, 300, 'right', wa))
    .toEqual({ x: 1280, y: 0, width: 640, height: 900 });
  // 比工作區還寬: 寬度截到工作區寬
  expect(widenBounds({ x: 0, y: 0, width: 340, height: 500 }, 900, 'right', { x: 0, y: 0, width: 1000, height: 800 }))
    .toEqual({ x: 0, y: 0, width: 1000, height: 500 });
});
test('widenBounds 第二螢幕', () => {
  expect(widenBounds({ x: 1920, y: 0, width: 340, height: 900 }, 300, 'right', d2.workArea))
    .toEqual({ x: 1920, y: 0, width: 640, height: 900 });
});
