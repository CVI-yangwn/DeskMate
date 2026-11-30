/**
 * 把一天里零散的意图段聚成"几件事"。
 *
 * 这是方案里补"跨应用的一件事"的地方：意图段（intention）是按"换 App / 换实体 /
 * 断档 8 分钟"切的，所以"查文档 → 改代码 → 跑测试"会被切成三段，用户看到的
 * 就是三件不相干的事。
 *
 * 这里不再引入新模型：只按**时间间隔**把相邻的意图段连起来，跨应用也连。
 * 判据是"你还在同一件事上"，而不是"你在同一个窗口里"。
 */

import type { Intention } from '../shared/types';

export interface TaskGroup {
  /** 稳定标识，按天 + 序号生成，可以直接做数据库主键 */
  key: string;
  /** 这一件事的表述：取组内最具体的那一句 */
  text: string;
  startAt: number;
  endAt: number;
  /** 这件事涉及的应用，按首次出现顺序去重 */
  apps: string[];
  intentionIds: string[];
  spanMin: number;
}

export interface ClusterOptions {
  /** 两段之间的空档超过这个值，就认为换了一件事 */
  gapMs: number;
  /** 一件事最长算多久，超过就硬切 */
  maxSpanMs: number;
  /** 一天最多保留几件事，防止异常数据把面板刷爆 */
  maxGroups: number;
}

export const DEFAULT_CLUSTER: ClusterOptions = {
  gapMs: 25 * 60_000,
  maxSpanMs: 3 * 60 * 60_000,
  maxGroups: 12,
};

function dayKey(at: number): string {
  const date = new Date(at);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('');
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** 组内最能说明"在做什么"的一句：优先长句，同等长度取更晚的（信息更新）。 */
function pickText(intentions: Intention[]): string {
  let best = '';
  for (const intention of intentions) {
    const text = clean(intention.text);
    if (!text) continue;
    if (text.length >= best.length) best = text;
  }
  return best.slice(0, 120);
}

export function clusterIntentions(
  intentions: Intention[],
  options: Partial<ClusterOptions> = {},
): TaskGroup[] {
  const config = { ...DEFAULT_CLUSTER, ...options };
  const ordered = intentions
    .filter((intention) => Number.isFinite(intention.startAt) && clean(intention.text))
    .sort((left, right) => left.startAt - right.startAt);
  if (ordered.length === 0) return [];

  const groups: TaskGroup[] = [];
  let current: Intention[] = [];

  const flush = (): void => {
    if (current.length === 0) return;
    const startAt = current[0].startAt;
    const endAt = Math.max(...current.map((item) => item.endAt || item.startAt));
    const apps = [...new Set(current.map((item) => item.app).filter(Boolean))];
    groups.push({
      key: `task-${dayKey(startAt)}-${groups.length + 1}`,
      text: pickText(current),
      startAt,
      endAt,
      apps,
      intentionIds: current.map((item) => item.id),
      spanMin: Math.max(1, Math.round((endAt - startAt) / 60_000)),
    });
    current = [];
  };

  for (const intention of ordered) {
    if (current.length === 0) {
      current = [intention];
      continue;
    }
    const last = current[current.length - 1];
    const gap = intention.startAt - (last.endAt || last.startAt);
    const span = (intention.endAt || intention.startAt) - current[0].startAt;
    // 空档太大，或者这件事已经拖得太久 —— 都算换了一件事。
    if (gap > config.gapMs || span > config.maxSpanMs) {
      flush();
      current = [intention];
      continue;
    }
    current.push(intention);
  }
  flush();

  if (groups.length <= config.maxGroups) return groups;

  // 超出上限时保留最长的若干件（短的多半是瞥一眼），再按时间排回去。
  return groups
    .slice()
    .sort((left, right) => right.spanMin - left.spanMin)
    .slice(0, config.maxGroups)
    .sort((left, right) => left.startAt - right.startAt);
}

/** 某个时间点所在天的 task key 前缀，用来整批清掉那一天的旧分组。 */
export function dayPrefix(at: number): string {
  return `task-${dayKey(at)}-`;
}

/** 覆盖 [startAt, endAt] 的每一天的前缀，最多 8 天。 */
export function dayPrefixesBetween(startAt: number, endAt: number): string[] {
  const prefixes: string[] = [];
  const cursor = new Date(startAt);
  cursor.setHours(0, 0, 0, 0);
  for (let index = 0; index < 8; index += 1) {
    const at = cursor.getTime() + index * 24 * 60 * 60_000;
    if (at > endAt) break;
    prefixes.push(dayPrefix(at));
  }
  if (prefixes.length === 0) prefixes.push(dayPrefix(startAt));
  return prefixes;
}

/** 给日志/面板的一行说明。 */
export function describeTask(group: TaskGroup): string {
  const clock = (at: number): string => {
    const date = new Date(at);
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  };
  const apps = group.apps.length > 0 ? group.apps.join('→') : '未知应用';
  return `${clock(group.startAt)}–${clock(group.endAt)} ${group.text}（${apps}，${group.spanMin} 分钟）`;
}
