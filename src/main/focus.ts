import { sameFocusSubject } from './grounding.ts';

/**
 * “连续专注 N 分钟”的记账规则。
 *
 * 以前的算法只看两次扫描的间隔，不看中间换了什么：在知识库里忙二十多分钟，
 * 中途瞄一眼别的窗口，专注分钟数照样累加，于是“专注 25 分钟”其实横跨了好几件事。
 * 这里把前台任务变成计时单位：换应用/换文件就归零。
 *
 * 宁可少报一次里程碑，也不要把两件事拼成一件。
 */

export const FOCUS_IDLE_RESET_SEC = 300;
export const FOCUS_GAP_RESET_MS = 10 * 60_000;

export interface FocusInput {
  previousMin: number;
  previousAt?: number;
  now: number;
  idleSec: number;
  /** 上一次扫描的任务身份：`app|entity` */
  previousSubject?: string;
  /** 这一次扫描的任务身份：`app|entity` */
  subject?: string;
}

export function nextFocusMinutes(input: FocusInput): number {
  if (input.idleSec >= FOCUS_IDLE_RESET_SEC) return 0;
  if (!input.previousAt) return 0;

  const gap = input.now - input.previousAt;
  if (!Number.isFinite(gap) || gap < 0 || gap > FOCUS_GAP_RESET_MS) return 0;

  if (input.previousSubject && input.subject && !sameFocusSubject(input.previousSubject, input.subject)) {
    return 0;
  }

  return input.previousMin + Math.round(gap / 60_000);
}

/** 事件里带上“现在到底在哪个前台任务里”，让提醒模型没有别的窗口可借。 */
export function focusSubjectLabel(subject?: string): string {
  const raw = (subject ?? '').trim();
  if (!raw) return '';
  const [app, ...rest] = raw.split('|');
  const entity = rest.join('|').trim();
  return entity ? `${app}（${entity}）` : app;
}
