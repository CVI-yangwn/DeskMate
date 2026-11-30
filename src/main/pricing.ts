/**
 * DeepSeek 官方价（USD / 1M tokens），2026-11-26 取自
 * https://api-docs.deepseek.com/quick_start/pricing
 *
 * - deepseek-flash: 缓存命中 $0.006 / 未命中 $0.30 / 输出 $1.20（峰时）
 * - deepseek-v4-pro: 缓存命中 $0.044 / 未命中 $1.32 / 输出 $3.96（峰时）
 * - 谷时是峰时的一半。
 * - 峰时：UTC 01:00–04:00 和 06:00–10:00，周一至周五；其余时间（含周末）谷时。
 * - 官方说明：legacy 的 deepseek-v4-flash / deepseek-v4-flash-vision-exp 仍按 Flash 价计。
 * - 中国法定节假日官方按谷时计；这里没有接节假日表，会按峰时算，属于略保守的估算。
 */
import type { TokenUsageRecord } from '../shared/types';

export type PriceTier = 'flash' | 'pro';

interface Rates {
  cacheHit: number;
  cacheMiss: number;
  output: number;
}

const PER_MILLION: Record<PriceTier, { peak: Rates; offPeak: Rates }> = {
  flash: {
    peak: { cacheHit: 0.006, cacheMiss: 0.3, output: 1.2 },
    offPeak: { cacheHit: 0.003, cacheMiss: 0.15, output: 0.6 },
  },
  pro: {
    peak: { cacheHit: 0.044, cacheMiss: 1.32, output: 3.96 },
    offPeak: { cacheHit: 0.022, cacheMiss: 0.66, output: 1.98 },
  },
};

export interface TokenUsageInput {
  model: string;
  at: number;
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens?: number;
  cacheMissTokens?: number;
}

/** 模型名里带 pro 的按 pro 价，其余（Flash / Vision legacy）都按 Flash 价。 */
export function modelTier(model: string): PriceTier {
  return /pro/i.test(model) ? 'pro' : 'flash';
}

/** UTC 峰时：01–04、06–10，周一到周五。 */
export function isPeak(at: number): boolean {
  const date = new Date(at);
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const hour = date.getUTCHours();
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10);
}

/** 本地日期 key，用来按“今天”聚合。 */
export function localDayKey(at: number): string {
  const date = new Date(at);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function estimateTokenCost(input: TokenUsageInput): TokenUsageRecord {
  const promptTokens = Math.max(0, Math.round(input.promptTokens));
  const completionTokens = Math.max(0, Math.round(input.completionTokens));
  const cacheHitTokens = Math.max(0, Math.min(promptTokens, Math.round(input.cacheHitTokens ?? 0)));
  const cacheMissTokens = Math.max(
    0,
    Math.min(
      promptTokens - cacheHitTokens,
      Math.round(
        input.cacheMissTokens ?? Math.max(0, promptTokens - cacheHitTokens),
      ),
    ),
  );

  const tier = modelTier(input.model);
  const rates = isPeak(input.at) ? PER_MILLION[tier].peak : PER_MILLION[tier].offPeak;
  const costUsd =
    (cacheHitTokens * rates.cacheHit +
      cacheMissTokens * rates.cacheMiss +
      completionTokens * rates.output) /
    1_000_000;

  return {
    at: input.at,
    day: localDayKey(input.at),
    model: input.model,
    promptTokens,
    completionTokens,
    cacheHitTokens,
    cacheMissTokens,
    costUsd: Number(costUsd.toFixed(8)),
  };
}
