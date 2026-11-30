import type { OpenMemoryItem } from '../shared/types';

const COMPLETION = /(已经|都|早就|刚刚|终于)?[^。！？\n]{0,12}(完成|做完|弄完|搞定|发出|发出去|发了|交了|结束了|收尾|搞完|搞定了)/;
const REMOVAL = /(清掉|清理掉|删掉|去掉|不用了|不需要了|取消|别再提醒|不要提醒|别再提|别再拿)/;
const NEGATION = /(还没|没有完成|没做完|未完成|没弄完|没发出|别清|不用清|不要清|先别|不是这个|不算|别删|不用删)/;
const TOGETHER = /(都|一起|两条|全部|这几条|都清|都完成)/;

const STOP = new Set([
  '完成',
  '做完',
  '弄完',
  '搞定',
  '发出',
  '发出去',
  '发了',
  '交了',
  '结束',
  '收尾',
  '清掉',
  '清理',
  '删掉',
  '不用',
  '取消',
  '提醒',
  '待办',
  '那个',
  '这个',
  '项目',
  '事情',
  '邮件',
  '已经',
  '现在',
  '都',
  '一起',
  '两条',
  '全部',
]);

export interface CompletionDecision {
  cue: boolean;
  negated: boolean;
  removal: boolean;
  matches: OpenMemoryItem[];
  ambiguous: boolean;
  auto: OpenMemoryItem[];
}

function compact(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s，。！？、；：,.!?;:'"“”‘’（）()【】\[\]]/g, '');
}

function longestCommon(a: string, b: string): number {
  // 最长公共子串，O(a*b)。消息可能到 1000 字，别用枚举所有子串。
  let best = 0;
  let previous = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    const current = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] === b[j - 1]) {
        current[j] = previous[j - 1] + 1;
        if (current[j] > best) best = current[j];
      }
    }
    previous = current;
  }
  return best;
}

/**
 * 识别人话里的“完成/清掉”意图，并在当前 open items 里找候选。
 * 只有“唯一且足够具体”的候选才自动关闭；多条一律交给模型确认。
 */
export function decideCompletion(
  message: string,
  items: OpenMemoryItem[],
): CompletionDecision {
  const text = message.replace(/\s+/g, ' ').trim();
  const negated = NEGATION.test(text);
  const completion = COMPLETION.test(text);
  const removal = REMOVAL.test(text);
  const question = /[?？]\s*$|吗[?？]?$|呢[?？]?$|什么|哪些|哪条|哪一个|是否/.test(text);
  const imperative = /^(请|帮我|给我)?\s*(清掉|删掉|取消|不用了|别再提醒|不要提醒)/.test(text);
  const cue =
    (completion || removal) &&
    !negated &&
    (!question || (removal && imperative));
  const cleanMessage = compact(text);
  if (!cue) {
    return { cue: false, negated, removal, matches: [], ambiguous: false, auto: [] };
  }

  const scored = items
    .map((item) => {
      const cleanText = compact(item.text);
      const cleanPage = compact(item.pageName ?? '');
      const direct = cleanText.length >= 2 && cleanMessage.includes(cleanText);
      const textScore = longestCommon(cleanMessage, cleanText);
      const pageScore = cleanPage.length >= 3 ? longestCommon(cleanMessage, cleanPage) : 0;
      let score = Math.max(textScore, direct ? cleanText.length : 0);
      // 页面名只能算弱线索：同一页可能有很多待办，命中页面名不等于命中条目。
      if (score < 3 && pageScore >= 3) score = 2;
      return { item, score, direct };
    })
    .filter((entry) => entry.score >= 3 || entry.direct)
    .sort((left, right) => right.score - left.score);
  const matches = scored.map((entry) => entry.item);

  if (scored.length === 0) {
    return { cue, negated, removal, matches: [], ambiguous: false, auto: [] };
  }

  const top = scored[0];
  if (scored.length === 1) {
    return { cue, negated, removal, matches, ambiguous: false, auto: [top.item] };
  }

  // 多条时，只有“每条都被直接点名 + 用户说都/一起”才一起关；
  // 否则交给模型列出来确认，避免把同页无关条目清掉。
  const strong = scored.filter((entry) => entry.direct);
  if (strong.length > 1 && strong.length === scored.length && TOGETHER.test(text)) {
    return { cue, negated, removal, matches, ambiguous: false, auto: strong.map((entry) => entry.item) };
  }

  return { cue, negated, removal, matches, ambiguous: true, auto: [] };
}
