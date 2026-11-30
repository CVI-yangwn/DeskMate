/**
 * 文件名/路径的证据闸。
 *
 * 触发案例：同桌在用户等 DSH 回复时，建议“先翻一下 capabilities.json”。
 * 用户项目里没有这个文件，它是模型为了填补信息空白现编的。
 *
 * 但“文件名必须出现在当前屏幕”也不能一刀切：
 *   - “要不要先翻下 capabilities.json”是**当前动作**，必须有屏幕依据；
 *   - “你昨天说要改 auth.ts”是**记忆引用**，只要长期记忆/承诺里有，就可以说。
 * 所以这里按句判断：当前语气要求可见证据，记忆语气允许记忆证据。
 *
 * 只查文件名/路径，不查自然语言，避免把“导入规则”误判。
 */

/** 常见文本/配置/代码文件后缀。只在句子里找“像文件”的词。 */
const FILE_PATTERN =
  /(?:[\w.-]+\/)*[\w.-]+\.(?:json|ya?ml|toml|ini|conf|env|md|txt|ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|swift|c|h|cpp|hpp|cs|rb|php|sh|zsh|bash|sql|html|css|scss|vue|svelte|lock|gradle|plist|xml|cfg|properties)\b/gi;

/** “现在/眼前”的语气：必须有可见证据。 */
const CURRENT_CLAIM =
  /(现在|目前|当前|正在|我看到|屏幕上|这个文件|这份文件|打开着|显示|里面|翻(一下|下)?|看(一下|下)?|检查(一下|下)?|打开|改成|报错)/;

/** “记忆/过去”的语气：允许用长期记忆里的名字。 */
const MEMORY_FRAME = /(之前|上次|昨天|前几天|记得|你说过|你提到|答应|记录|历史)/;

export interface ArtifactContext {
  /** 当前屏幕/证据里能看到的文本 */
  visibleText: string;
  /** 长期记忆、承诺、锚点里能查到的文本 */
  memoryText?: string;
}

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

function basename(value: string): string {
  const parts = value.split('/');
  return parts[parts.length - 1] ?? value;
}

function contains(corpus: string, value: string): boolean {
  if (!corpus || !value) return false;
  return corpus.includes(value);
}

function isSupported(name: string, sentence: string, context: ArtifactContext): boolean {
  const full = normalize(name);
  const base = basename(full);
  const visible = normalize(context.visibleText);
  const memory = normalize(context.memoryText ?? '');

  // 屏幕上确实出现过，永远算有依据。
  if (contains(visible, full) || contains(visible, base)) return true;

  // “现在/翻下/打开”这类当前语气，必须能在屏幕上看到；
  // 但如果同一句里有“之前/上次”，按记忆引用处理。
  if (CURRENT_CLAIM.test(sentence) && !MEMORY_FRAME.test(sentence)) return false;

  return contains(memory, full) || contains(memory, base);
}

function sentences(text: string): string[] {
  return text.split(/(?<=[。！？!?\n；;])/).filter((sentence) => sentence.trim().length > 0);
}

function unsupportedInSentence(sentence: string, context: ArtifactContext): string[] {
  const found: string[] = [];
  for (const match of sentence.matchAll(FILE_PATTERN)) {
    const raw = match[0];
    if (!isSupported(raw, sentence, context)) found.push(raw);
  }
  return found;
}

/** 返回文案里提到、但既不在屏幕也不在记忆里的文件名/路径。 */
export function unsupportedArtifactsIn(text: string, context: ArtifactContext): string[] {
  const found = new Set<string>();
  for (const sentence of sentences(text)) {
    for (const name of unsupportedInSentence(sentence, context)) found.add(name);
  }
  return [...found];
}

/** 兼容旧调用：只给屏幕证据，按最严格的当前语气处理。 */
export function unsupportedArtifacts(text: string, visibleText: string): string[] {
  return unsupportedArtifactsIn(text, { visibleText });
}

export interface ArtifactStripResult {
  text: string;
  dropped: string[];
}

export function stripUnsupportedArtifactSentencesIn(
  text: string,
  context: ArtifactContext,
): ArtifactStripResult {
  if (!text) return { text: '', dropped: [] };
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const sentence of sentences(text)) {
    const unsupported = unsupportedInSentence(sentence, context);
    if (unsupported.length > 0) dropped.push(...unsupported);
    else kept.push(sentence);
  }
  return { text: kept.join('').trim(), dropped: [...new Set(dropped)] };
}

/** 兼容旧调用：只给屏幕证据。 */
export function stripUnsupportedArtifactSentences(
  text: string,
  visibleText: string,
): ArtifactStripResult {
  return stripUnsupportedArtifactSentencesIn(text, { visibleText });
}
