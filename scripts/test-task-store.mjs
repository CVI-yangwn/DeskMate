import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MemoryStore } from '../src/main/memory.ts';
import { clusterIntentions, dayPrefixesBetween } from '../src/main/tasks.ts';

const minute = 60_000;

function createStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-task-test-'));
  return { dir, store: new MemoryStore(dir) };
}

test('一天的意图聚成几件事，并把 task_key 回写到意图段', () => {
  const { dir, store } = createStore();
  try {
    const now = Date.now();
    const safari = store.addIntention({
      app: 'Safari',
      text: '在查 token 刷新的文档',
      startAt: now - 60 * minute,
      endAt: now - 50 * minute,
      stepCount: 3,
    });
    const xcode = store.addIntention({
      app: 'Xcode',
      text: '在改 auth.ts 的刷新分支',
      startAt: now - 45 * minute,
      endAt: now - 30 * minute,
      stepCount: 4,
    });
    assert.ok(safari && xcode);

    const since = now - 3 * 60 * minute;
    const groups = clusterIntentions(store.getIntentionsSince(since, 100));
    assert.equal(groups.length, 1, '跨应用应当合成一件事');

    const written = store.replaceTaskGroups(groups, dayPrefixesBetween(since, now));
    assert.equal(written, 1);
    assert.equal(store.getTaskGroups(since).length, 1);
    assert.equal(store.getIntentionTaskKey(safari.id), groups[0].key);
    assert.equal(store.getIntentionTaskKey(xcode.id), groups[0].key);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('夜里重跑不会写出重复的分组', () => {
  const { dir, store } = createStore();
  try {
    const now = Date.now();
    store.addIntention({ app: 'Xcode', text: '在改登录', startAt: now - 30 * minute, endAt: now - 20 * minute });
    const since = now - 3 * 60 * minute;

    for (let run = 0; run < 2; run += 1) {
      const groups = clusterIntentions(store.getIntentionsSince(since, 100));
      store.replaceTaskGroups(groups, dayPrefixesBetween(since, now));
    }
    assert.equal(store.getTaskGroups(since).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('后来新增的一件事会单独成组，旧的照样在', () => {
  const { dir, store } = createStore();
  try {
    const now = Date.now();
    store.addIntention({ app: 'Xcode', text: '在改登录', startAt: now - 30 * minute, endAt: now - 20 * minute });
    const since = now - 4 * 60 * minute;
    store.replaceTaskGroups(
      clusterIntentions(store.getIntentionsSince(since, 100)),
      dayPrefixesBetween(since, now),
    );

    store.addIntention({
      app: 'iTerm',
      text: '在跑部署脚本',
      startAt: now - 100 * minute,
      endAt: now - 90 * minute,
    });
    const groups = clusterIntentions(store.getIntentionsSince(since, 100));
    assert.equal(groups.length, 2, '相隔一小时以上应当分开');
    store.replaceTaskGroups(groups, dayPrefixesBetween(since, now));
    assert.equal(store.getTaskGroups(since).length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('没被归组的意图，task_key 是空的', () => {
  const { dir, store } = createStore();
  try {
    const now = Date.now();
    const solo = store.addIntention({
      app: 'Xcode',
      text: '随手看一眼',
      startAt: now - 10 * minute,
      endAt: now - 5 * minute,
    });
    assert.ok(solo);
    assert.equal(store.getIntentionTaskKey(solo.id), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
