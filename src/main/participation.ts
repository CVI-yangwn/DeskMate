/**
 * 参与策略：把“能不能说话”和“能说什么”分开。
 *
 * 上一版的做法是“前台是第三方对话 → 整轮闭嘴”。这太粗：
 * 用户在等 DSH 回复时，仍然可能需要“回来打个招呼”“到点休息”“昨天答应的材料还没交”
 * 这类与屏幕内容无关的提醒。被禁的应该只是**对当前屏幕/对话的参与**，不是所有提醒。
 *
 * 这里按“消息从哪来”分频道，而不是按“屏幕上有什么”一刀切：
 *   - screen：observe / 猜下一步 / 专注里程碑 / 测试红绿 —— 依赖当前屏幕，第三方对话中静音
 *   - independent：回来 / 空闲 / 早晚问候 / 时间与承诺 —— 不依赖对话内容，第三方对话中仍可发
 */

export type ProactiveChannel =
  | 'observe'
  | 'intent-predict'
  | 'focus-milestone'
  | 'test-pass'
  | 'test-fail'
  | 'idle'
  | 'return'
  | 'companion'
  | 'time-reminder'
  | 'commitment';

export interface ParticipationContext {
  /** 前台是不是用户与另一个 agent/助手的对话 */
  thirdParty: boolean;
}

export type ParticipationMode = 'normal' | 'independent' | 'silent';

export interface ParticipationDecision {
  mode: ParticipationMode;
  reason: string;
}

const SCREEN_CHANNELS: ReadonlySet<ProactiveChannel> = new Set([
  'observe',
  'intent-predict',
  'focus-milestone',
]);

const INDEPENDENT_CHANNELS: ReadonlySet<ProactiveChannel> = new Set([
  'idle',
  'return',
  // 测试红绿是客观事实，不是对对话的评论；第三方对话里用固定文案说，不让模型发挥。
  'test-pass',
  'test-fail',
  'companion',
  'time-reminder',
  'commitment',
]);

export function participationFor(
  channel: ProactiveChannel,
  context: ParticipationContext,
): ParticipationDecision {
  if (!context.thirdParty) {
    return { mode: 'normal', reason: '' };
  }
  if (SCREEN_CHANNELS.has(channel)) {
    return { mode: 'silent', reason: '第三方对话中，不参与屏幕内容' };
  }
  if (INDEPENDENT_CHANNELS.has(channel)) {
    return { mode: 'independent', reason: '只发与屏幕无关的独立提醒' };
  }
  return { mode: 'silent', reason: '未知频道，默认静音' };
}
