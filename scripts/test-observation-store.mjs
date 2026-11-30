import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MemoryStore } from '../src/main/memory.ts';

function createStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-observation-test-'));
  return { dir, store: new MemoryStore(dir) };
}

/** 直接读库，确认列真的写进去了（不依赖任何上层 API）。 */
function readRow(dir) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'memory.db'));
  const row = db
    .prepare('SELECT activity, headline, progress, struggle FROM activity_log ORDER BY id DESC LIMIT 1')
    .get();
  db.close();
  return row;
}

test('progress / struggle 落盘，不再被丢弃', () => {
  const { dir, store } = createStore();
  try {
    store.appendObservation({
      at: Date.now(),
      app: 'Xcode',
      title: 'auth.ts',
      activity: '在解决登录偶发超时，改了刷新逻辑但还是偶发 401',
      headline: '在改登录过期',
      progress: 0.35,
      struggle: 0.72,
    });
    const row = readRow(dir);
    assert.equal(row.progress, 0.35);
    assert.equal(row.struggle, 0.72);
    assert.equal(row.headline, '在改登录过期');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('缺省的分数存 NULL，而不是写 0 冒充「没进展」', () => {
  const { dir, store } = createStore();
  try {
    store.appendObservation({ at: Date.now(), activity: '在翻文档' });
    const row = readRow(dir);
    assert.equal(row.progress, null);
    assert.equal(row.struggle, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('分数超出 0–1 会被夹住', () => {
  const { dir, store } = createStore();
  try {
    store.appendObservation({ at: Date.now(), activity: '在跑测试', progress: 3, struggle: -1 });
    const row = readRow(dir);
    assert.equal(row.progress, 1);
    assert.equal(row.struggle, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('重开数据库后仍在（迁移会补列而不是清表）', () => {
  const { dir, store } = createStore();
  try {
    store.appendObservation({
      at: Date.now(),
      activity: '在装依赖',
      headline: '装依赖',
      progress: 0.6,
      struggle: 0.4,
    });
  } finally {
    // 先落一条，再关掉重开
  }
  const reopened = new MemoryStore(dir);
  try {
    const row = readRow(dir);
    assert.equal(row.progress, 0.6);
    assert.equal(row.struggle, 0.4);
    assert.equal(row.headline, '装依赖');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    void reopened;
  }
});
