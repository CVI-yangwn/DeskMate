import assert from 'node:assert/strict';
import test from 'node:test';
import { estimateTokenCost, isPeak, localDayKey, modelTier } from '../src/main/pricing.ts';

const MONDAY_PEAK = Date.UTC(2026, 10, 30, 2, 0); // 2026-11-30 02:00 UTC, Monday
const MONDAY_OFF = Date.UTC(2026, 10, 30, 12, 0); // 12:00 UTC, off-peak
const SATURDAY = Date.UTC(2026, 10, 28, 2, 0); // Saturday, always off-peak

test('峰时窗口：UTC 01–04 / 06–10，工作日；周末全谷时', () => {
  assert.equal(isPeak(MONDAY_PEAK), true);
  assert.equal(isPeak(MONDAY_OFF), false);
  assert.equal(isPeak(SATURDAY), false);
  assert.equal(isPeak(Date.UTC(2026, 10, 30, 5, 0)), false);
  assert.equal(isPeak(Date.UTC(2026, 10, 30, 9, 0)), true);
});

test('flash 谷时：1M 未命中 + 1M 输出 = $0.75', () => {
  const usage = estimateTokenCost({
    model: 'DeepSeek-V4.1-Flash',
    at: MONDAY_OFF,
    promptTokens: 1_000_000,
    completionTokens: 1_000_000,
    cacheMissTokens: 1_000_000,
  });
  assert.equal(usage.costUsd, 0.75);
  assert.equal(usage.day, localDayKey(MONDAY_OFF));
});

test('flash 峰时：1M 未命中 + 1M 输出 = $1.50', () => {
  const usage = estimateTokenCost({
    model: 'DeepSeek-V4.1-Flash',
    at: MONDAY_PEAK,
    promptTokens: 1_000_000,
    completionTokens: 1_000_000,
  });
  assert.equal(usage.costUsd, 1.5);
});

test('缓存命中按 $0.003 / 1M（flash 谷时）', () => {
  const usage = estimateTokenCost({
    model: 'DeepSeek-V4-Flash-Vision-Exp',
    at: MONDAY_OFF,
    promptTokens: 1_000_000,
    completionTokens: 0,
    cacheHitTokens: 1_000_000,
  });
  assert.equal(usage.costUsd, 0.003);
  assert.equal(modelTier('DeepSeek-V4-Flash-Vision-Exp'), 'flash');
});

test('pro 峰时：1M 未命中 + 1M 输出 = $5.28', () => {
  const usage = estimateTokenCost({
    model: 'DeepSeek-V4-Pro',
    at: MONDAY_PEAK,
    promptTokens: 1_000_000,
    completionTokens: 1_000_000,
    cacheMissTokens: 1_000_000,
  });
  assert.equal(usage.costUsd, 5.28);
  assert.equal(modelTier('DeepSeek-V4-Pro'), 'pro');
});

test('只给 prompt_tokens 时剩余部分按未命中计', () => {
  const usage = estimateTokenCost({
    model: 'DeepSeek-V4.1-Flash',
    at: MONDAY_OFF,
    promptTokens: 1_000_000,
    completionTokens: 0,
    cacheHitTokens: 250_000,
  });
  assert.equal(usage.cacheHitTokens, 250_000);
  assert.equal(usage.cacheMissTokens, 750_000);
  // 750k miss × $0.15/M + 250k hit × $0.003/M = 0.1125 + 0.00075
  assert.equal(usage.costUsd, 0.11325);
});
