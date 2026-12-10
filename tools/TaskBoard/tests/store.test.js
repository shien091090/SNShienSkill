import { test, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load, save } from '../src/main/store.js';
import { emptyState } from '../src/core/model.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tb-')), 'data.json');

test('load returns empty state when missing', () => {
  expect(load(tmp())).toEqual(emptyState());
});

test('load recovers from corrupt file', () => {
  const f = tmp();
  fs.writeFileSync(f, '{oops');
  expect(load(f)).toEqual(emptyState());
  expect(fs.readFileSync(f + '.bak', 'utf8')).toBe('{oops');
});

test('save then load round-trips', () => {
  const f = tmp();
  const s = { ...emptyState(), completed: [{ id: 'a', title: 'x', completedAt: 1, elapsedMs: 2 }], ui: { collapsed: true, pos: { x: 1, y: 2 } } };
  save(f, s);
  expect(fs.existsSync(f + '.tmp')).toBe(false);
  expect(load(f)).toEqual(s);
});

test('load fills missing fields with defaults', () => {
  const f = tmp();
  fs.writeFileSync(f, JSON.stringify({ tasks: 'bad', settings: { scale: 80 } }));
  const s = load(f);
  expect(s.tasks).toEqual([]);
  expect(s.completed).toEqual([]);
  expect(s.settings).toEqual({ ...emptyState().settings, scale: 80 });
  expect(s.ui).toEqual({ collapsed: false, pos: null });
});

test('normalize repairs malformed input', async () => {
  const { normalize } = await import('../src/main/store.js');
  expect(normalize(null)).toEqual(emptyState());
  expect(normalize({ completed: 5, ui: 'x' })).toEqual(emptyState());
});

test('openStore: missing file is empty and writable', async () => {
  const { openStore } = await import('../src/main/store.js');
  expect(openStore(tmp())).toEqual({ state: emptyState(), writable: true });
});

test('openStore: corrupt JSON moves to .bak and stays writable', async () => {
  const { openStore } = await import('../src/main/store.js');
  const f = tmp();
  fs.writeFileSync(f, '{oops');
  expect(openStore(f)).toEqual({ state: emptyState(), writable: true });
  expect(fs.readFileSync(f + '.bak', 'utf8')).toBe('{oops');
});

test('openStore: transient read error is retried', async () => {
  const { openStore } = await import('../src/main/store.js');
  const f = tmp();
  const s = { ...emptyState(), tasks: [{ id: 'a' }] };
  fs.writeFileSync(f, JSON.stringify(s));
  let n = 0;
  const readFile = (p, enc) => {
    if (++n < 3) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return fs.readFileSync(p, enc);
  };
  const r = openStore(f, { readFile, retries: 4, delayMs: 1 });
  expect(n).toBe(3);
  expect(r.writable).toBe(true);
  expect(r.state.tasks).toEqual([{ id: 'a' }]);
});

test('openStore: persistent read error gives empty state but disables writes, file untouched', async () => {
  const { openStore } = await import('../src/main/store.js');
  const f = tmp();
  fs.writeFileSync(f, '{"tasks":[]}');
  const logs = [];
  const readFile = () => { throw Object.assign(new Error('locked'), { code: 'EPERM' }); };
  const r = openStore(f, { readFile, retries: 3, delayMs: 1, log: (...a) => logs.push(a) });
  expect(r).toEqual({ state: emptyState(), writable: false });
  expect(logs.length).toBeGreaterThan(0);
  expect(fs.readFileSync(f, 'utf8')).toBe('{"tasks":[]}');
  expect(fs.existsSync(f + '.bak')).toBe(false);
});

test('openStore: a directory in place of the file is a non-ENOENT error', async () => {
  const { openStore } = await import('../src/main/store.js');
  const f = tmp();
  fs.mkdirSync(f);
  expect(openStore(f, { retries: 2, delayMs: 1, log: () => {} }).writable).toBe(false);
});
