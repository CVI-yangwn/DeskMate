import assert from 'node:assert/strict';
import test from 'node:test';
import { decideCompletion } from '../src/main/memoryUpdate.ts';

const item = (text, pageName = '实践表') => ({
  kind: 'wiki',
  id: text,
  text,
  pageId: 'p1',
  pageName,
  ageDays: 20,
});

test('明确说完成时只自动关唯一匹配的条目', () => {
  const decision = decideCompletion('实践表我肯定完成了呀，我都已经发出去了', [
    item('实践表'),
    item('手机 benchmark', '手机 benchmark'),
  ]);
  assert.equal(decision.cue, true);
  assert.equal(decision.ambiguous, false);
  assert.equal(decision.auto.length, 1);
  assert.equal(decision.auto[0].text, '实践表');
});

test('“发邮箱”能匹配到更长条目，并自动关闭', () => {
  const decision = decideCompletion('发邮箱的那个待办，就是跟实践表一起的，我都完成了', [
    item('发邮箱给王老师', '邮件'),
    item('手机 benchmark', '手机 benchmark'),
  ]);
  assert.equal(decision.cue, true);
  assert.equal(decision.auto.length, 1);
  assert.equal(decision.auto[0].text, '发邮箱给王老师');
});

test('真实对话里的补一句“发邮箱也完成了”能命中唯一承诺', () => {
  const decision = decideCompletion(
    '并且发邮箱的那个待办，就是跟实践表一起的，我都完成了，你怎么还存着',
    [item('发邮箱给王老师', '邮件')],
  );
  assert.equal(decision.cue, true);
  assert.equal(decision.auto.length, 1);
  assert.equal(decision.auto[0].text, '发邮箱给王老师');
});

test('“还没完成”“先别清”和问句不会误关', () => {
  for (const text of ['实践表还没完成', '那个待办先别清', '发邮箱我还没发', '实践表完成了吗？', '要清掉吗？', '这个待办要取消吗？']) {
    const decision = decideCompletion(text, [item('实践表'), item('发邮箱给王老师', '邮件')]);
    assert.equal(decision.auto.length, 0);
  }
});

test('没有点名条目时不自动关，交给 list_open_items 确认', () => {
  const decision = decideCompletion('那两条都完成了吧', [
    item('实践表'),
    item('发邮箱给王老师', '邮件'),
  ]);
  assert.equal(decision.cue, true);
  assert.equal(decision.auto.length, 0);
});

test('多条但每条都被直接点名且说“都”时可以一起关', () => {
  const decision = decideCompletion('实践表和发邮箱给王老师都完成了', [
    item('实践表'),
    item('发邮箱给王老师', '邮件'),
  ]);
  assert.equal(decision.ambiguous, false);
  assert.equal(decision.auto.length, 2);
});
