import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appAliases,
  inspectionMatchesForeground,
  sameFocusSubject,
  stripForeignAppMentions,
  textMentionsAlias,
  titleAliases,
} from '../src/main/grounding.ts';

test('应用名别名：去掉厂商词，保留可识别的简称', () => {
  const word = appAliases('Microsoft Word');
  assert.ok(word.includes('word'));
  assert.ok(!word.includes('microsoft'));
  assert.ok(appAliases('Google Chrome').includes('chrome'));
  assert.ok(appAliases('Visual Studio Code').includes('vs code'));
  assert.ok(appAliases('飞书').includes('飞书'));
});

test('英文别名按词边界匹配，不会把 WordPress 当成 Word', () => {
  assert.equal(textMentionsAlias('Word 里那栏还是空的', 'word'), true);
  assert.equal(textMentionsAlias('在 WordPress 后台改主题', 'word'), false);
  assert.equal(textMentionsAlias('用 vscode 打开文件', 'vs code'), false);
  assert.equal(textMentionsAlias('用 VS Code 打开文件', 'vs code'), true);
});

test('窗口标题去掉应用后缀和扩展名，只留文档名', () => {
  assert.deepEqual(
    titleAliases('硕士生教学社会实践登记表.docx - Microsoft Word'),
    ['硕士生教学社会实践登记表'],
  );
  assert.deepEqual(titleAliases('Untitled - Notes'), []);
});

test('剔掉点名提到非前台应用的句子，保住前台工作那部分', () => {
  const result = stripForeignAppMentions({
    foreground: { app: 'Obsidian', title: 'Phone Use Agent' },
    background: [{ app: 'Microsoft Word', title: '硕士生教学社会实践登记表.docx' }],
    activity: '在整理 Phone Use Agent 的周报结构。Word 里实践内容那栏还是空的。',
    headline: '整理 Phone Use Agent 周报',
  });

  assert.equal(result.activity, '在整理 Phone Use Agent 的周报结构。');
  assert.equal(result.headline, '整理 Phone Use Agent 周报');
  assert.deepEqual(result.dropped, ['word']);
});

test('同一应用的不同写法不算别的应用，不误删', () => {
  const result = stripForeignAppMentions({
    foreground: { app: 'Microsoft Word', title: '登记表' },
    background: [{ app: 'Word', title: '登记表' }],
    activity: '在 Word 里填实践内容。',
    headline: '填实践内容',
  });

  assert.equal(result.activity, '在 Word 里填实践内容。');
  assert.equal(result.headline, '填实践内容');
  assert.deepEqual(result.dropped, []);
});

test('整段都在说别的应用时清空，调用方按“没看清”处理', () => {
  const result = stripForeignAppMentions({
    foreground: { app: 'Obsidian', title: '周报' },
    background: [{ app: 'Microsoft Word' }],
    activity: 'Word 里实践内容栏还没动笔。',
    headline: '提醒填实践内容',
  });

  assert.equal(result.activity, '');
  assert.equal(result.headline, '');
});

test('模型自报应用和前台不一致时整帧不可信', () => {
  assert.equal(inspectionMatchesForeground('Microsoft Word', 'Obsidian'), false);
  assert.equal(inspectionMatchesForeground('Chrome', 'Google Chrome'), true);
  assert.equal(inspectionMatchesForeground('', 'Obsidian'), true);
});

test('专注计时身份：换应用或换实体都算换任务', () => {
  assert.equal(sameFocusSubject('Obsidian|Phone Use Agent', 'Obsidian|Phone Use Agent'), true);
  assert.equal(
    sameFocusSubject('Obsidian|Phone Use Agent', 'Obsidian|硕士生教学社会实践登记表'),
    false,
  );
  assert.equal(sameFocusSubject('Obsidian|周报', 'Microsoft Word|周报'), false);
  assert.equal(sameFocusSubject(undefined, undefined), true);
});
