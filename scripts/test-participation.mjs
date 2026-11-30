import assert from 'node:assert/strict';
import test from 'node:test';
import { participationFor } from '../src/main/participation.ts';
import { buildProactiveUserPrompt } from '../src/main/persona.ts';

const state = {
  testResult: 'none',
  focusMin: 12,
  idleSec: 0,
  lastUpdated: 0,
  app: 'Google Chrome',
  windowTitle: 'DSH',
  activity: '在等 DeepSeek 回复导入规则',
  evidence: [],
};

test('没有第三方对话时，所有频道正常', () => {
  for (const channel of ['observe', 'test-pass', 'idle', 'companion']) {
    assert.equal(participationFor(channel, { thirdParty: false }).mode, 'normal');
  }
});

test('第三方对话中，屏幕频道静音', () => {
  for (const channel of ['observe', 'intent-predict', 'focus-milestone']) {
    assert.equal(participationFor(channel, { thirdParty: true }).mode, 'silent');
  }
});

test('第三方对话中，独立提醒放行（测试红绿只说事实）', () => {
  for (const channel of ['idle', 'return', 'test-pass', 'test-fail', 'companion', 'commitment']) {
    assert.equal(participationFor(channel, { thirdParty: true }).mode, 'independent');
  }
});

test('提示词按频道给 scope：第三方对话只允许独立提醒', () => {
  const text = buildProactiveUserPrompt(state, 'idle: 用户已经 30 分钟没有操作', {
    channel: 'idle',
    thirdParty: true,
  });
  assert.match(text, /<scope/);
  assert.match(text, /你只是旁观者/);
  assert.match(text, /回来、休息、时间、承诺/);
  assert.match(text, /不允许.*回答另一个 agent 的问题/s);
  // 第三方对话里连屏幕内容都不给模型，避免“顺手评论”
  assert.ok(!text.includes('在等 DeepSeek 回复导入规则'));
  assert.match(text, /本轮不提供屏幕内容/);
});

test('提示词在普通工作时不加旁观者约束', () => {
  const text = buildProactiveUserPrompt(state, 'observe: 在改 auth.ts', { channel: 'observe' });
  assert.match(text, /用户自己在做事/);
  assert.doesNotMatch(text, /旁观者/);
});
