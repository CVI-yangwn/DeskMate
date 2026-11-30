import type { TokenUsageSummary } from '../shared/types';

export function formatTokens(value: number): string {
  const n = Math.max(0, Math.round(value));
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function formatUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0';
  if (value < 0.0001) return '<$0.0001';
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

export function usageLine(usage?: TokenUsageSummary | null): string | null {
  if (!usage || usage.calls <= 0) return null;
  const total = usage.promptTokens + usage.completionTokens;
  return `今日 ${usage.calls} 次 · ${formatTokens(total)} tok · ${formatUsd(usage.costUsd)}`;
}

export function usageDetail(usage?: TokenUsageSummary | null): string {
  if (!usage || usage.calls <= 0) return '今日还没有模型调用';
  return [
    `今日 ${usage.calls} 次`,
    `输入 ${formatTokens(usage.promptTokens)}`,
    `输出 ${formatTokens(usage.completionTokens)}`,
    `缓存命中 ${formatTokens(usage.cacheHitTokens)}`,
    `按官方峰谷价估算 ${formatUsd(usage.costUsd)}`,
  ].join(' · ');
}
