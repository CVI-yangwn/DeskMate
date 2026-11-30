import { sameApp, sameEntity } from './intention.ts';

/**
 * 注意力归属的第二道闸：只认前台应用。
 *
 * 第一道闸在截图侧（perception.ts 把画面裁到前台窗口），
 * 这一道管模型输出：模型看到的画面里可能还有别的窗口（副屏、全屏截图回退），
 * 它会在 activity / headline 里顺手提一句“Word 里那栏还是空的”。
 * 那句话是真实的屏幕内容，但不是用户正在做的事。
 *
 * 这里用确定性的应用名匹配把这类句子剔掉，不调模型、可单测。
 * 它只处理“提到了别的应用名”这种硬串味；没有点名、只描述别处内容的，
 * 靠提示词里的 <background> 前置约束挡住。
 */

export interface WindowRef {
  app: string;
  title?: string;
}

export interface GroundingInput {
  foreground: WindowRef;
  background: WindowRef[];
  activity: string;
  headline: string;
}

export interface GroundingResult {
  activity: string;
  headline: string;
  /** 被剔掉的应用名/标题，用于日志和调试 */
  dropped: string[];
}

/** 厂商名只是应用名的一部分，单独出现太容易误伤。 */
const VENDOR_WORDS = new Set([
  'microsoft',
  'google',
  'apple',
  'adobe',
  'jetbrains',
  'the',
  'inc',
  'ltd',
  'corp',
  'corporation',
  'llc',
  'gmbh',
  'app',
  'apps',
  'beta',
  'preview',
]);

/** 常见应用的简称；长名字取末词，短名字补常用叫法。 */
const APP_ALIASES: Record<string, string[]> = {
  'microsoft word': ['word', 'ms word', 'winword'],
  'microsoft excel': ['excel'],
  'microsoft powerpoint': ['powerpoint', 'ppt'],
  'microsoft teams': ['teams'],
  'google chrome': ['chrome'],
  'visual studio code': ['vscode', 'vs code'],
  'sublime text': ['sublime'],
  'intellij idea': ['intellij'],
  'android studio': ['android studio'],
  'microsoft edge': ['edge'],
  'libreoffice writer': ['libreoffice'],
  'wps office': ['wps'],
  'wps writer': ['wps'],
  'tencent docs': ['腾讯文档'],
  'feishu': ['飞书', 'lark'],
  'wechat': ['微信'],
  'wecom': ['企业微信'],
  'dingtalk': ['钉钉'],
  'qq': ['qq'],
};

function compactApp(app: string): string {
  return app.replace(/\s+/g, ' ').trim().toLowerCase();
}

function isAsciiAlias(alias: string): boolean {
  return /^[a-z0-9][a-z0-9 ._-]*$/i.test(alias);
}

/** 应用名 → 可用于文本匹配的一组别名。中文名至少两字，英文至少三字母。 */
export function appAliases(app: string): string[] {
  const name = compactApp(app);
  if (!name) return [];

  const aliases = new Set<string>();
  const mapped = APP_ALIASES[name];
  if (mapped) for (const alias of mapped) aliases.add(alias);
  aliases.add(name);

  for (const token of name.split(/[^a-z0-9\u4e00-\u9fff]+/).filter(Boolean)) {
    if (VENDOR_WORDS.has(token)) continue;
    if (token.length < (isAsciiAlias(token) ? 3 : 2)) continue;
    aliases.add(token);
  }

  return [...aliases];
}

/** 窗口标题里的“那件事”：去掉应用后缀和扩展名，只留文档/页面名。 */
export function titleAliases(title?: string): string[] {
  const raw = (title ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  const head = raw.split(/\s+[—–\-|]\s+/)[0] ?? raw;
  const stem = head
    .replace(/\.(docx?|xlsx?|pptx?|pdf|md|txt|key|pages|numbers)\b/i, '')
    .replace(/^(预览|preview|编辑|edit|查看|view)\s*/i, '')
    .trim();
  if (stem.length < 4) return [];
  if (/^(untitled|未命名|无标题|新标签页|new tab)$/i.test(stem)) return [];
  return [stem.toLowerCase()];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 英文别名按词边界匹配，避免 word 命中 wordpress；中文按子串。 */
export function textMentionsAlias(text: string, alias: string): boolean {
  if (!text || !alias) return false;
  const lower = text.toLowerCase();
  if (isAsciiAlias(alias)) {
    const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(alias.toLowerCase())}([^a-z0-9]|$)`);
    return pattern.test(lower);
  }
  return lower.includes(alias.toLowerCase());
}

function sentences(text: string): string[] {
  return text.split(/(?<=[。！？!?\n；;])/).filter((sentence) => sentence.trim().length > 0);
}

function stripSentences(
  text: string,
  hit: (sentence: string) => string | undefined,
): { text: string; dropped: string[] } {
  if (!text) return { text: '', dropped: [] };
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const sentence of sentences(text)) {
    const match = hit(sentence);
    if (match) dropped.push(match);
    else kept.push(sentence);
  }
  return { text: kept.join('').trim(), dropped };
}

/**
 * 把 activity / headline 里点名提到“非前台应用”的句子删掉。
 *
 * 只删句子、不删整段：同一段里描述前台工作的部分要保住。
 * 全被删掉时返回空串，调用方按“本帧没看清”处理，不会把上一句错配到新应用。
 */
export function stripForeignAppMentions(input: GroundingInput): GroundingResult {
  const foregroundApp = input.foreground.app;
  if (!foregroundApp) {
    return { activity: input.activity, headline: input.headline, dropped: [] };
  }

  const foreign = input.background.filter(
    (window) => window.app && !sameApp(foregroundApp, window.app),
  );
  const names = foreign.flatMap((window) => [
    ...appAliases(window.app),
    ...titleAliases(window.title),
  ]);

  const hit = (sentence: string): string | undefined => {
    for (const name of names) {
      if (textMentionsAlias(sentence, name)) return name;
    }
    return undefined;
  };

  const activity = stripSentences(input.activity, hit);
  const headline = stripSentences(input.headline, hit);
  // 活动整句都来自别的应用时，headline 多半是同一句的缩写，一起清掉。
  const headlineText = activity.dropped.length > 0 && !activity.text ? '' : headline.text;
  return {
    activity: activity.text,
    headline: headlineText,
    dropped: [...activity.dropped, ...headline.dropped],
  };
}

/**
 * 模型自报的应用是否就是前台应用。
 * 不一致说明它读的是别的窗口（或截图回退失败），整帧活动都不可信。
 */
export function inspectionMatchesForeground(reportedApp: string, foregroundApp: string): boolean {
  if (!reportedApp || !foregroundApp) return true;
  return sameApp(reportedApp, foregroundApp);
}

/** 前台任务的身份：应用 + 实体。换任何一个都算换了任务。 */
export function sameFocusSubject(a?: string, b?: string): boolean {
  const left = (a ?? '').trim();
  const right = (b ?? '').trim();
  if (!left || !right) return left === right;

  const [leftApp, ...leftRest] = left.split('|');
  const [rightApp, ...rightRest] = right.split('|');
  return sameApp(leftApp, rightApp) && sameEntity(leftRest.join('|'), rightRest.join('|'));
}
