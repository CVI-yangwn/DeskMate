import assert from 'node:assert/strict';
import test from 'node:test';
import {
  stripUnsupportedArtifactSentences,
  stripUnsupportedArtifactSentencesIn,
  unsupportedArtifacts,
  unsupportedArtifactsIn,
} from '../src/main/artifact.ts';

test('编出来的文件名会被抓出来', () => {
  const text = '8分58秒了，DeepSeek还在思考，要不要先翻下 capabilities.json？';
  assert.deepEqual(unsupportedArtifacts(text, 'DSH 工作台\nDeepSeek 思考中 8:58'), [
    'capabilities.json',
  ]);
});

test('屏幕上真的出现了文件名就不算编', () => {
  const text = '先看 capabilities.json 里的能力声明。';
  assert.deepEqual(
    unsupportedArtifacts(text, '文件树：capabilities.json\npackage.json\nREADME.md'),
    [],
  );
});

test('证据里只显示文件名时，路径也算有依据', () => {
  const text = '问题在 src/main/brain.ts 的扫描分支。';
  assert.deepEqual(unsupportedArtifacts(text, '正在编辑 brain.ts'), []);
});

test('按句删掉没有依据的文件名，保住其它句子', () => {
  const result = stripUnsupportedArtifactSentences(
    '刚扫到测试输出。要不要先翻下 capabilities.json？',
    '测试输出：2 failed',
  );
  assert.equal(result.text, '刚扫到测试输出。');
  assert.deepEqual(result.dropped, ['capabilities.json']);
});

test('整句都是编的文件名时删空，调用方按沉默处理', () => {
  const result = stripUnsupportedArtifactSentences(
    '要不要先翻下 capabilities.json？',
    'DSH 工作台\nDeepSeek 思考中 8:58',
  );
  assert.equal(result.text, '');
  assert.deepEqual(result.dropped, ['capabilities.json']);
});

test('没提文件名的正常提醒不受影响', () => {
  const result = stripUnsupportedArtifactSentences(
    '测试从失败变通过了，auth.spec.ts 绿了。',
    'auth.spec.ts 2 passed',
  );
  assert.equal(result.text, '测试从失败变通过了，auth.spec.ts 绿了。');
  assert.deepEqual(result.dropped, []);
});

test('记忆里有的文件名，按“过去”的语气可以说', () => {
  const result = stripUnsupportedArtifactSentencesIn(
    '你昨天说要把 auth.ts 的登录校验补上，今天还惦记着吗？',
    { visibleText: 'DSH 工作台', memoryText: '昨天说要改 auth.ts' },
  );
  assert.equal(result.text, '你昨天说要把 auth.ts 的登录校验补上，今天还惦记着吗？');
  assert.deepEqual(result.dropped, []);
});

test('“翻下/打开”是当前语气，记忆里有也不算数', () => {
  const result = stripUnsupportedArtifactSentencesIn(
    '要不要先翻下 capabilities.json？',
    { visibleText: 'DSH 工作台', memoryText: 'capabilities.json 是能力声明' },
  );
  assert.equal(result.text, '');
  assert.deepEqual(result.dropped, ['capabilities.json']);
});

test('既不在屏幕也不在记忆里的文件名，仍然拦', () => {
  const result = unsupportedArtifactsIn('你之前提到的 auth.ts 还没改。', {
    visibleText: 'DSH 工作台',
    memoryText: '昨天说要改导入规则',
  });
  assert.deepEqual(result, ['auth.ts']);
});

test('中性语气但记忆里有时，允许', () => {
  const result = unsupportedArtifactsIn('auth.ts 那边还没动。', {
    visibleText: '',
    memoryText: 'auth.ts 是登录校验的文件',
  });
  assert.deepEqual(result, []);
});
