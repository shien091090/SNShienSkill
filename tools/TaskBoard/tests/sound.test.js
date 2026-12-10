import { test, expect, vi } from 'vitest';
import { createSound, RECIPES } from '../src/renderer/sound.js';

function fakeContext() {
  const param = () => ({ setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  const node = () => ({ connect: vi.fn((n) => n) });
  const ctx = {
    state: 'running', currentTime: 0, destination: node(),
    oscillators: [],
    createOscillator() {
      const o = { ...node(), type: '', frequency: param(), start: vi.fn(), stop: vi.fn() };
      ctx.oscillators.push(o);
      return o;
    },
    createGain() { return { ...node(), gain: param() }; },
    resume: vi.fn(async () => { ctx.state = 'running'; }),
    suspend: vi.fn(async () => { ctx.state = 'suspended'; }),
  };
  return ctx;
}

test('sound off: no audio context is created', () => {
  const createContext = vi.fn(fakeContext);
  const s = createSound({ isEnabled: () => false, createContext });
  s.play('complete');
  expect(createContext).not.toHaveBeenCalled();
});

test('one context reused; every recipe schedules notes no longer than 600ms', () => {
  let ctx;
  const createContext = vi.fn(() => (ctx = fakeContext()));
  const s = createSound({ isEnabled: () => true, createContext });
  for (const name of Object.keys(RECIPES)) s.play(name);
  expect(createContext).toHaveBeenCalledTimes(1);
  expect(ctx.oscillators.length).toBeGreaterThanOrEqual(4);
  for (const o of ctx.oscillators) expect(o.stop.mock.calls[0][0]).toBeLessThanOrEqual(0.62);
  expect(Object.keys(RECIPES).sort()).toEqual(['add', 'complete', 'evolve', 'wake']);
});

test('suspended context is resumed before playing', async () => {
  const ctx = fakeContext();
  ctx.state = 'suspended';
  const s = createSound({ createContext: () => ctx });
  s.play('add');
  expect(ctx.resume).toHaveBeenCalled();
  await Promise.resolve(); await Promise.resolve();
  expect(ctx.oscillators.length).toBe(1);
});

test('never throws when audio is unavailable or broken', () => {
  expect(() => createSound({ createContext: () => null }).play('wake')).not.toThrow();
  expect(() => createSound({ createContext: () => { throw new Error('no audio'); } }).play('wake')).not.toThrow();
  const broken = fakeContext();
  broken.createOscillator = () => { throw new Error('boom'); };
  expect(() => createSound({ createContext: () => broken }).play('complete')).not.toThrow();
  expect(() => createSound().play('evolve')).not.toThrow(); // node 沒有 AudioContext
  expect(() => createSound().play('nope')).not.toThrow();
});
