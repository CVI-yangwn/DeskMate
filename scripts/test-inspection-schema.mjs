import assert from 'node:assert/strict';
import test from 'node:test';
import { clip } from '../src/main/clip.ts';
import { inspectionSchema } from '../src/main/deepseek.ts';

const base = {
  app: 'Xcode',
  title: 'auth.ts',
  headline: '在改登录校验',
  activity: '在解决登录偶发超时：改了 token 刷新逻辑，本地测试仍然挂',
  testStatus: 'unknown',
  progress: 0.4,
  struggle: 0.6,
  evidence: ['测试输出里出现 token expired'],
  confidence: 0.7,
};

test('clip 只截末尾，不会把内容清空', () => {
  assert.equal(clip('abcdef', 10), 'abcdef');
  assert.equal(clip('abcdef', 3), 'abc');
  assert.equal(clip('abcdef', 0), '');
  // 空值兜底成空串，而不是字符串 "undefined"
  assert.equal(clip(undefined, 5), '');
  assert.equal(clip(null, 5), '');
});

test('activity 可以写长，不再被 60 字压扁', () => {
  const long = '在解决登录偶发超时：先怀疑是 token 刷新竞态，把刷新挪到请求前；' +
    '改了 auth.ts 的重试分支，本地跑了两次还是偶发 401；正在看服务端日志确认是不是时钟漂移。';
  assert.ok(long.length > 60, '样例必须超过 60 字才有意义');
  const parsed = inspectionSchema.parse({ ...base, activity: long });
  assert.equal(parsed.activity, long);
  assert.ok(parsed.activity.length > 60);
});

test('超过上限是截断，不是清空（旧行为会整条丢）', () => {
  const over = 'a'.repeat(600);
  const parsed = inspectionSchema.parse({ ...base, activity: over });
  assert.equal(parsed.activity.length, 400);
  assert.ok(parsed.activity.startsWith('a'));
});

test('headline 缺失时留空，不拖累 activity', () => {
  const parsed = inspectionSchema.parse({ ...base, headline: undefined });
  assert.equal(parsed.headline, '');
  assert.ok(parsed.activity.length > 0);
});

test('字段类型错时兜底成空串，而不是整条失败', () => {
  const parsed = inspectionSchema.parse({ ...base, app: 123, headline: null });
  assert.equal(parsed.app, '');
  assert.equal(parsed.headline, '');
  assert.ok(parsed.activity.length > 0);
});
