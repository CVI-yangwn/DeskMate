import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MemoryStore } from '../src/main/memory.ts';
import { applyWikiDraft } from '../src/main/wiki.ts';

function createStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-complete-test-'));
  return { dir, store: new MemoryStore(dir) };
}

test('完成 wiki 条目会落 doneAt/doneReason 和 Change Log', () => {
  const { dir, store } = createStore();
  try {
    const refs = new Map([['msg:1', { label: '证据', excerpt: '实践表已发出', at: Date.now() }]]);
    const page = applyWikiDraft(
      null,
      {
        name: '实践表',
        type: 'project',
        summary: '实践表相关 [[msg:1]]',
        newItems: ['实践表', '发邮箱给王老师'],
        sources: ['msg:1'],
      },
      refs,
    ).page;
    store.saveWikiPage(page);
    assert.equal(store.listOpenMemoryItems('', 100).length, 2);

    const result = store.completeWikiItem(page.id, 'i1', '用户说已经发出去了');
    assert.ok(result);
    assert.equal(result.already, false);
    assert.equal(result.page.items[0].status, 'done');
    assert.ok(result.page.items[0].doneAt);
    assert.equal(result.page.items[0].doneReason, '用户说已经发出去了');
    assert.match(result.page.changeLog[0].note, /完成/);
    assert.equal(
      store.listOpenMemoryItems('', 100).some((item) => item.text === '实践表'),
      false,
    );

    const again = store.completeWikiItem(page.id, 'i1', '重复');
    assert.equal(again?.already, true);
    store.clear();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('按文字完成承诺，未完成列表同步减少', () => {
  const { dir, store } = createStore();
  try {
    store.addCommitment('发邮箱给王老师', '今天');
    assert.equal(store.getCommitments('open').length, 1);
    const result = store.completeCommitmentByText('发邮箱');
    assert.ok(result);
    assert.equal(result.already, false);
    assert.equal(store.getCommitments('open').length, 0);
    assert.equal(store.getCommitments('done').length, 1);
    store.clear();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
