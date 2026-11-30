/**
 * 卡点判据。
 *
 * 模型每 60 秒已经在答 `progress`（0–1）和 `struggle`（0–1），以前这两个数被直接丢弃。
 * 这里不重新推导"卡不卡"，只把它们和已有的变化摘要组合成确定性信号。
 *
 * 三条判据都不调模型、可单测：
 *   stalled       连续若干帧 progress 不涨，且 struggle 够高
 *   repeat-change 同一句变化摘要反复出现（典型是同一个报错又来了）
 *   thrash        同一个对象在短时间内反复进出
 */

export type FrictionKind = 'stalled' | 'repeat-change' | 'thrash';

export interface FrictionInput {
  at: number;
  app?: string;
  entity?: string;
  progress?: number;
  struggle?: number;
  changeNote?: string;
}

export interface FrictionSignal {
  kind: FrictionKind;
  /** 命中次数（stalled 是连续帧数，repeat-change 是重复次数，thrash 是切换次数） */
  count: number;
  firstAt: number;
  lastAt: number;
  evidence: string;
}

export interface FrictionOptions {
  /** stalled 需要连续多少帧 progress 不涨 */
  stalledFrames: number;
  /** stalled 的 struggle 下限 */
  stalledStruggle: number;
  /** repeat-change 的窗口 */
  repeatWindowMs: number;
  /** thrash 的窗口 */
  thrashWindowMs: number;
  /** 只看这个时间窗内的记录 */
  maxWindowMs: number;
}

export const DEFAULT_FRICTION: FrictionOptions = {
  stalledFrames: 4,
  stalledStruggle: 0.6,
  repeatWindowMs: 30 * 60_000,
  thrashWindowMs: 20 * 60_000,
  maxWindowMs: 60 * 60_000,
};

function normalizeNote(note: string | undefined): string {
  return (note ?? '').replace(/\s+/g, ' ').trim();
}

function numberOr(value: number | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(1, Math.max(0, value));
}

/** 从尾部往前数：连续多少帧 progress 没有上升 */
function countFlatProgress(rows: FrictionInput[]): number {
  let count = 0;
  let previous = numberOr(rows[rows.length - 1]?.progress);
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const current = numberOr(rows[index].progress);
    if (current === null) break;
    if (index === rows.length - 1) {
      count = 1;
      continue;
    }
    if (previous !== null && current >= previous) {
      count += 1;
      previous = current;
      continue;
    }
    break;
  }
  return count;
}

export function detectFriction(
  rows: FrictionInput[],
  now: number = Date.now(),
  options: Partial<FrictionOptions> = {},
): FrictionSignal[] {
  const config = { ...DEFAULT_FRICTION, ...options };
  const window = rows.filter((row) => now - row.at <= config.maxWindowMs).sort((a, b) => a.at - b.at);
  if (window.length === 0) return [];

  const signals: FrictionSignal[] = [];

  // stalled：连续 progress 不涨 + struggle 偏高。
  const flat = countFlatProgress(window);
  const struggle = numberOr(window[window.length - 1]?.struggle) ?? 0;
  if (flat >= config.stalledFrames && struggle >= config.stalledStruggle) {
    const tail = window.slice(-flat);
    signals.push({
      kind: 'stalled',
      count: flat,
      firstAt: tail[0].at,
      lastAt: tail[tail.length - 1].at,
      evidence: `连续 ${flat} 帧没有进展，struggle=${struggle.toFixed(2)}`,
    });
  }

  // repeat-change：同一句变化摘要反复出现。
  const noteMap = new Map<string, FrictionInput[]>();
  for (const row of window) {
    const note = normalizeNote(row.changeNote);
    if (!note) continue;
    const list = noteMap.get(note) ?? [];
    list.push(row);
    noteMap.set(note, list);
  }
  for (const [note, list] of noteMap) {
    if (list.length < 2) continue;
    if (list[list.length - 1].at - list[0].at > config.repeatWindowMs) continue;
    signals.push({
      kind: 'repeat-change',
      count: list.length,
      firstAt: list[0].at,
      lastAt: list[list.length - 1].at,
      evidence: note.slice(0, 80),
    });
  }

  // thrash：同一个对象在短时间内反复进出（A→B→A 这种"回头"）。
  const keyOf = (row: FrictionInput): string => `${row.app ?? ''}|${row.entity ?? ''}`;
  const recent = window.filter((row) => now - row.at <= config.thrashWindowMs);
  let returns = 0;
  let firstReturnAt = 0;
  for (let index = 2; index < recent.length; index += 1) {
    const [back, middle, current] = [recent[index - 2], recent[index - 1], recent[index]];
    const backKey = keyOf(back);
    if (backKey === keyOf(current) && keyOf(middle) !== backKey) {
      if (returns === 0) firstReturnAt = recent[index - 1].at;
      returns += 1;
    }
  }
  if (returns >= 1 && recent.length >= 3) {
    signals.push({
      kind: 'thrash',
      count: returns + 1,
      firstAt: firstReturnAt || recent[0].at,
      lastAt: recent[recent.length - 1].at,
      evidence: `同一对象在 ${Math.round(config.thrashWindowMs / 60_000)} 分钟内反复进出`,
    });
  }

  return signals;
}

/** 给日志/面板用的一行说明。 */
export function describeFriction(signal: FrictionSignal): string {
  switch (signal.kind) {
    case 'stalled':
      return `卡住了（${signal.evidence}）`;
    case 'repeat-change':
      return `同一个变化重复出现 ${signal.count} 次（${signal.evidence}）`;
    case 'thrash':
      return `来回切换 ${signal.count} 次（${signal.evidence}）`;
  }
}
