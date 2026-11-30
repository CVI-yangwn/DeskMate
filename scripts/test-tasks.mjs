import assert from 'node:assert/strict';
import test from 'node:test';
import { clusterIntentions, DEFAULT_CLUSTER, describeTask } from '../src/main/tasks.ts';

const minute = 60_000;
const day = 1_700_000_000_000;

function intention(index, extra = {}) {
  const startAt = day + index * 10 * minute;
  return {
    id: `i${index}`,
    app: 'Xcode',
    title: 'auth.ts',
    text: `第 ${index} 段`,
    startAt,
    endAt: startAt + 5 * minute,
    stepCount: 2,
    confidence: 0.6,
    source: 'deepseek',
    at: startAt,
    ...extra,
  };
}

test('连续的活动聚成一件事', () => {
  const groups = clusterIntentions([intention(0), intention(1), intention(2)]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].intentionIds.length, 3);
});

test('跨应用也连在一起：查文档 → 改代码 → 跑测试', () => {
  const groups = clusterIntentions([
    intention(0, { app: 'Safari', text: '在查 token 刷新相关文档' }),
    intention(1, { app: 'Xcode', text: '在改 auth.ts 的刷新逻辑' }),
    intention(2, { app: 'iTerm', text: '在跑 auth 的测试' }),
  ]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].apps, ['Safari', 'Xcode', 'iTerm']);
  assert.match(describeTask(groups[0]), /Safari→Xcode→iTerm/);
});

test('空档超过阈值就切成两件事', () => {
  const groups = clusterIntentions([
    intention(0),
    intention(1),
    // 中间隔了近两小时
    intention(20),
  ]);
  assert.equal(groups.length, 2);
});

test('一件事拖太久会硬切', () => {
  const rows = [0, 1, 2, 3, 4, 5].map((i) =>
    intention(i, {
      startAt: day + i * 40 * minute,
      endAt: day + i * 40 * minute + 10 * minute,
    }),
  );
  const groups = clusterIntentions(rows, { maxSpanMs: 90 * minute });
  assert.ok(groups.length >= 2, '应当被切开');
});

test('组内取最具体的一句，而不是最早那句', () => {
  const groups = clusterIntentions([
    intention(0, { text: '在改 auth' }),
    intention(1, { text: '在改 auth.ts 的 token 刷新分支，测试还是偶发 401' }),
  ]);
  assert.match(groups[0].text, /token 刷新分支/);
});

test('空输入不炸', () => {
  assert.deepEqual(clusterIntentions([]), []);
  assert.deepEqual(clusterIntentions([intention(0, { text: '' })]), []);
});

test('超过上限只保留最长的几件，并保持时间顺序', () => {
  const rows = [0, 1, 2, 3].map((i) =>
    intention(i * 40, {
      startAt: day + i * 40 * minute,
      endAt: day + i * 40 * minute + (i === 2 ? 30 : 5) * minute,
    }),
  );
  const groups = clusterIntentions(rows, { gapMs: 30 * minute, maxGroups: 2 });
  assert.equal(groups.length, 2);
  assert.ok(groups[0].startAt < groups[1].startAt);
});

test('key 按天生成且可直接当主键', () => {
  const groups = clusterIntentions([intention(0), intention(1)]);
  assert.match(groups[0].key, /^task-\d{8}-1$/);
  // 同样的输入必须得到同样的 key，否则夜里重跑会把同一件事写成两条。
  const again = clusterIntentions([intention(0), intention(1)]);
  assert.equal(again[0].key, groups[0].key);
  assert.equal(DEFAULT_CLUSTER.gapMs, 25 * minute);
});
