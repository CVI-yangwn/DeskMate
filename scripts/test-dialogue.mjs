import assert from 'node:assert/strict';
import test from 'node:test';
import { detectThirdPartyDialogue } from '../src/main/dialogue.ts';

test('DSH 前台 + DeepSeek 思考中：不插话', () => {
  const verdict = detectThirdPartyDialogue({
    app: 'Google Chrome',
    title: 'DSH — 工作台',
    activity: '在 DSH 里向工作 agent 提问导入规则，等 DeepSeek 回复',
    ocrText: 'DeepSeek 还在思考 8:58',
  });
  assert.equal(verdict.thirdParty, true);
  assert.match(verdict.reason, /agent/);
});

test('DSH 前台即使没看到等待信号，也不当普通工作插话', () => {
  const verdict = detectThirdPartyDialogue({ app: 'Safari', title: 'DSH' });
  assert.equal(verdict.thirdParty, true);
});

test('在编辑器里改 deepseek.ts 不算跟 agent 对话', () => {
  const verdict = detectThirdPartyDialogue({
    app: 'Visual Studio Code',
    title: 'deepseek.ts — Visual Studio Code',
    activity: '在改 deepseek.ts 的流式解析',
    ocrText: '// thinking: parse reasoning_content',
  });
  assert.equal(verdict.thirdParty, false);
  // OCR 里的 thinking 只是代码注释；看门的是 thirdParty，不是 waiting 这个中间量。
});

test('在笔记里写 DeepSeek 部署方案不算对话', () => {
  const verdict = detectThirdPartyDialogue({
    app: 'Obsidian',
    title: 'DeepSeek 本地部署笔记',
    activity: '在整理 DeepSeek 本地部署的步骤',
  });
  assert.equal(verdict.thirdParty, false);
  assert.equal(verdict.waiting, false);
});

test('没有聊天界面，但明确在等另一个 agent 回复：也不插话', () => {
  const verdict = detectThirdPartyDialogue({
    app: 'Google Chrome',
    title: '工作台',
    activity: '在等 DeepSeek 回答导入规则写在哪',
  });
  assert.equal(verdict.thirdParty, true);
});

test('Cursor 编辑器里的代码文件不误判成 Cursor 聊天', () => {
  const verdict = detectThirdPartyDialogue({
    app: 'Cursor',
    title: 'auth.ts — Cursor',
    activity: '在改 auth.ts 的登录校验',
    ocrText: 'thinking 是状态机的一个变量',
  });
  assert.equal(verdict.thirdParty, false);
});

test('终端里跑 claude 也算第三方对话', () => {
  const verdict = detectThirdPartyDialogue({ app: 'Terminal', title: 'claude' });
  assert.equal(verdict.thirdParty, true);
});

test('浏览器标签只写“工作服务器”，但屏幕上在等 DeepSeek：也不插话', () => {
  const verdict = detectThirdPartyDialogue({
    app: 'Google Chrome',
    title: '工作服务器',
    activity: '打开着工作 agent 的会话',
    ocrText: 'DeepSeek 还在思考 8:58',
  });
  assert.equal(verdict.thirdParty, true);
  assert.match(verdict.reason, /等另一个 agent/);
});

test('普通编辑器里干活不受影响', () => {
  const verdict = detectThirdPartyDialogue({
    app: 'Xcode',
    title: 'auth.ts',
    activity: '在改登录校验，测试还红着',
  });
  assert.equal(verdict.thirdParty, false);
});
