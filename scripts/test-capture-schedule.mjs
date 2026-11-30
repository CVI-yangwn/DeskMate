import assert from 'node:assert/strict';
import test from 'node:test';
import { CaptureSchedule, DEFAULT_SCHEDULE, delayFor, tierOf } from '../src/main/captureSchedule.ts';

test('正常状态是 active，插电用 1 秒', () => {
  assert.equal(tierOf({ locked: false, suspended: false, dnd: false, idleSec: 5 }), 'active');
  assert.equal(delayFor('active', false), 1_000);
  assert.equal(delayFor('active', true), 3_000);
});

test('锁屏、睡眠、勿扰都直接暂停', () => {
  assert.equal(tierOf({ locked: true, suspended: false, dnd: false, idleSec: 0 }), 'paused');
  assert.equal(tierOf({ locked: false, suspended: true, dnd: false, idleSec: 0 }), 'paused');
  assert.equal(tierOf({ locked: false, suspended: false, dnd: true, idleSec: 0 }), 'paused');
});

test('长时间没输入只降档，不暂停', () => {
  const tier = tierOf({ locked: false, suspended: false, dnd: false, idleSec: 600 });
  assert.equal(tier, 'slow');
  assert.equal(delayFor(tier, false), DEFAULT_SCHEDULE.slowMs);
});

test('看视频时 idle 很大但屏幕在变，不该进入暂停', () => {
  // 软信号只降档：即便 idle 一小时，也仍然是 slow 而不是 paused。
  const schedule = new CaptureSchedule();
  schedule.update({ idleSec: 3_600 });
  assert.equal(schedule.tier, 'slow');
  assert.equal(schedule.paused, false);
});

test('paused 仍有兜底间隔，避免休眠事件丢失后彻底不再采集', () => {
  assert.equal(delayFor('paused', false), DEFAULT_SCHEDULE.pausedPollMs);
  assert.ok(Number.isFinite(delayFor('paused', true)));
});

test('解锁后立刻回到 active 节奏', () => {
  const schedule = new CaptureSchedule();
  schedule.update({ locked: true });
  assert.equal(schedule.delay(), DEFAULT_SCHEDULE.pausedPollMs);
  schedule.update({ locked: false, idleSec: 0 });
  assert.equal(schedule.tier, 'active');
  assert.equal(schedule.delay(), 1_000);
});

test('统计能反映省下的比例', () => {
  const schedule = new CaptureSchedule();
  schedule.noteScan();
  schedule.noteSkip();
  schedule.noteSkip();
  schedule.noteSkip();
  const stats = schedule.stats();
  assert.equal(stats.scans, 1);
  assert.equal(stats.skipped, 3);
  assert.equal(stats.avoidedScans, 3);
  assert.equal(stats.savedRatio, 0.75);
});

test('被省掉的次数按 active 档折算，而不是按轮询次数', () => {
  const schedule = new CaptureSchedule({ activeMs: 1_000, pausedPollMs: 60_000 });
  schedule.noteSkip(60);
  const stats = schedule.stats();
  assert.equal(stats.skipped, 1);
  assert.equal(stats.avoidedScans, 60);
});

test('自定义配置可以覆盖默认值', () => {
  const schedule = new CaptureSchedule({ activeMs: 60_000, idleSlowSec: 300 });
  schedule.update({ idleSec: 100 });
  assert.equal(schedule.tier, 'active');
  assert.equal(schedule.delay(), 60_000);
  schedule.update({ idleSec: 400 });
  assert.equal(schedule.tier, 'slow');
});
