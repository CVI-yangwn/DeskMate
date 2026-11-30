import assert from 'node:assert/strict';
import test from 'node:test';
import { focusSubjectLabel, nextFocusMinutes } from '../src/main/focus.ts';
import { buildProactiveUserPrompt } from '../src/main/persona.ts';

const minute = 60_000;

test('同一前台任务持续计时', () => {
  const value = nextFocusMinutes({
    previousMin: 24,
    previousAt: 1_000_000,
    now: 1_000_000 + minute,
    idleSec: 10,
    previousSubject: 'Obsidian|Phone Use Agent',
    subject: 'Obsidian|Phone Use Agent',
  });
  assert.equal(value, 25);
});

test('换应用就归零，不把知识库和时间拼在一起', () => {
  const value = nextFocusMinutes({
    previousMin: 24,
    previousAt: 1_000_000,
    now: 1_000_000 + minute,
    idleSec: 10,
    previousSubject: 'Obsidian|Phone Use Agent',
    subject: 'Microsoft Word|硕士生教学社会实践登记表',
  });
  assert.equal(value, 0);
});

test('同一个应用里换了文件也归零', () => {
  const value = nextFocusMinutes({
    previousMin: 24,
    previousAt: 1_000_000,
    now: 1_000_000 + minute,
    idleSec: 10,
    previousSubject: 'Obsidian|Phone Use Agent',
    subject: 'Obsidian|硕士生教学社会实践登记表',
  });
  assert.equal(value, 0);
});

test('空闲超过 5 分钟、或两次扫描断档超过 10 分钟，都归零', () => {
  assert.equal(
    nextFocusMinutes({
      previousMin: 24,
      previousAt: 1_000_000,
      now: 1_000_000 + minute,
      idleSec: 300,
    }),
    0,
  );
  assert.equal(
    nextFocusMinutes({
      previousMin: 24,
      previousAt: 1_000_000,
      now: 1_000_000 + 11 * minute,
      idleSec: 10,
    }),
    0,
  );
});

test('事件里的任务标签只给应用和实体', () => {
  assert.equal(focusSubjectLabel('Obsidian|Phone Use Agent'), 'Obsidian（Phone Use Agent）');
  assert.equal(focusSubjectLabel('Obsidian'), 'Obsidian');
  assert.equal(focusSubjectLabel(''), '');
});

test('主动提醒的提示词只给前台依据，并点名排除背景应用', () => {
  const state = {
    testResult: 'none',
    focusMin: 25,
    idleSec: 0,
    lastUpdated: 0,
    app: 'Obsidian',
    windowTitle: 'Phone Use Agent',
    activity: '在整理 Phone Use Agent 的周报结构',
    headline: '整理 Phone Use Agent 周报',
    evidence: ['环境: Word 里实践内容栏为空', 'OCR: Phone Use Agent 周报'],
  };
  const text = buildProactiveUserPrompt(state, 'focus-milestone: 连续专注 25 分钟', {
    background: [{ app: 'Microsoft Word', title: '硕士生教学社会实践登记表.docx' }],
  });

  assert.match(text, /<foreground/);
  assert.match(text, /Microsoft Word「硕士生教学社会实践登记表.docx」/);
  assert.match(text, /不是前台，不是用户在做的事/);
  // 副屏/环境证据不能混进“正在做”的依据
  assert.ok(!text.includes('环境: Word'));
  assert.ok(text.includes('OCR: Phone Use Agent 周报'));
  // 以前整份 state JSON 塞进去，模型能看到所有字段；现在只给前台几项
  assert.ok(!text.includes('"activity"'));
  assert.ok(!text.includes('"evidence"'));
});
