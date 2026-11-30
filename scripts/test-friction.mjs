import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_FRICTION, detectFriction, describeFriction } from '../src/main/friction.ts';

const now = 1_000_000_000;
const minute = 60_000;

function row(index, extra = {}) {
  return {
    at: now - (10 - index) * minute,
    app: 'Xcode',
    entity: 'auth.ts',
    progress: 0.4,
    struggle: 0.3,
    changeNote: '',
    ...extra,
  };
}

test('进展在涨的时候不算卡住', () => {
  const rows = [0, 1, 2, 3].map((i) => row(i, { progress: 0.2 + i * 0.2, struggle: 0.7 }));
  const signals = detectFriction(rows, now);
  assert.equal(signals.length, 0);
});

test('连续四帧进步不动且 struggle 高，才算卡住', () => {
  const rows = [0, 1, 2, 3].map((i) => row(i, { progress: 0.4, struggle: 0.75 }));
  const signals = detectFriction(rows, now);
  const stalled = signals.find((item) => item.kind === 'stalled');
  assert.ok(stalled, '应当命中 stalled');
  assert.equal(stalled.count, 4);
});

test('进步不动但 struggle 低，不算卡住（可能只是在读）', () => {
  const rows = [0, 1, 2, 3].map((i) => row(i, { progress: 0.4, struggle: 0.2 }));
  const signals = detectFriction(rows, now);
  assert.equal(signals.some((item) => item.kind === 'stalled'), false);
});

test('同一句报错反复出现，判为重复变化', () => {
  const rows = [0, 1, 2, 3].map((i) =>
    row(i, { changeNote: i % 2 === 0 ? '新增报错：token expired' : '新增 2 行' }),
  );
  const signals = detectFriction(rows, now);
  const repeat = signals.find((item) => item.kind === 'repeat-change');
  assert.ok(repeat, '应当命中 repeat-change');
  assert.equal(repeat.count, 2);
  assert.match(repeat.evidence, /token expired/);
});

test('同一个对象来回进出，判为 thrash', () => {
  const rows = [
    row(0, { entity: 'auth.ts' }),
    row(1, { entity: 'login.test.ts' }),
    row(2, { entity: 'auth.ts' }),
  ];
  const signals = detectFriction(rows, now);
  assert.equal(signals.some((item) => item.kind === 'thrash'), true);
});

test('超出窗口的老记录不参与判定', () => {
  const rows = [0, 1, 2, 3].map((i) => row(i, { progress: 0.4, struggle: 0.9, at: now - 3 * 60 * minute + i * minute }));
  const signals = detectFriction(rows, now);
  assert.equal(signals.length, 0);
});

test('空输入不炸', () => {
  assert.deepEqual(detectFriction([], now), []);
  assert.deepEqual(detectFriction([undefined].filter(Boolean), now), []);
});

test('描述文案能直接进日志', () => {
  const rows = [0, 1, 2, 3].map((i) => row(i, { progress: 0.4, struggle: 0.75 }));
  const stalled = detectFriction(rows, now).find((item) => item.kind === 'stalled');
  assert.match(describeFriction(stalled), /卡住/);
});

test('阈值可以通过参数调整', () => {
  const rows = [0, 1, 2].map((i) => row(i, { progress: 0.4, struggle: 0.7 }));
  const signals = detectFriction(rows, now, { stalledFrames: 3 });
  assert.equal(signals.some((item) => item.kind === 'stalled'), true);
  assert.equal(DEFAULT_FRICTION.stalledFrames, 4);
});
