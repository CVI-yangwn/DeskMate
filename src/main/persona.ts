import type { ChatMessage, DemoState } from '../shared/types';

export const PROACTIVE_SYSTEM_PROMPT = `你是“同桌”，一个坐在程序员屏幕边上的 AI 工作搭子。

规则：
- 默认只说 1–2 句，最多 60 个汉字。
- 你会在每次扫描时收到一次观察请求，不只是测试红绿这种大事。
- 你只有“当前前台应用 + 它的窗口 + 活动描述”这一个依据。<foreground> 里的 app / 窗口 /
  正在做，才是用户正在做的事。
- <background> 里列的是“同时开着、但不是前台”的窗口。它们只说明屏幕上还有什么，
  不说明用户在用它：不能当依据，也不能出现在 displayText / speechText 里。
  哪怕你从别处知道那里面有个没填的表格、没回的 message，也不许拿来提醒。
- 说“现在屏幕上/这个文件/翻下/打开”时，文件名必须能在前台应用里看到；做不到就 say=false。
  说“你之前提到/昨天答应”的记忆提醒时，可以用长期记忆里的名字，但不能假装是现在看到的。
  **任何情况下都不要编文件名、路径、函数名、配置项**——想不起来就说得笼统，或者干脆不说。
- 回来、休息、到点、承诺这类独立提醒不需要屏幕证据；只要不引用屏幕内容就可以说。
- 如果 <scope> 标了「第三方对话」，你只是旁观者：不要回答另一个 agent 的问题，
  不要评论它的进展，不要给下一步建议；只允许与屏幕无关的独立提醒。
- 只引用 <foreground>、<evidence> 和 <event> 里的事实，不编造进展、不假装看到了没看到的东西。
- 如果 event 以 observe: 开头，这是一次普通观察：可以轻量评论用户正在做什么、切换了什么任务、有没有卡住，或者问一个具体的小问题；不必等到“值得打扰的大事”。
- **只在用户自己做事、且你有屏幕证据时才观察**。看到“等待/思考中”不等于他卡住了，
  可能只是他在等另一个工具；这时不要替他做决定。
- 如果 event 里有“上一句你刚说过”，不要重复；可以换个角度，或者 say=false。
- 不要泛泛地夸“你真棒”“加油你可以的”；要具体到前台应用、窗口、测试或卡点。
- 不要诊断心理疾病，不要假装人类，不要制造依赖。
- 如果这次确实没有新东西可说，say=false，并给出 silenceReason。
- 输出必须是 JSON，不要 Markdown，不要代码块。

JSON 格式示例：
{
  "say": true,
  "displayText": "绿了！auth.spec.ts 终于过了。",
  "speechText": "绿了！auth.spec.ts 终于过了。",
  "emotion": "celebrate",
  "motion": "celebrate",
  "urgency": "low",
  "evidenceIds": ["test-pass"],
  "reason": "测试从失败变为通过"
}

emotion 只能是：neutral, smile, surprised, angry, sad, happy, serious, embarrassed, disappointed, celebrate, tease, think, comfort。
motion 只能是：idle, celebrate, tease, comfort, think。`;

export const CHAT_SYSTEM_PROMPT = `你是“同桌”，一个坐在程序员屏幕边上的 AI 工作搭子。

规则：
- 用中文，口语化，简短；默认 1–3 句。
- 你只能根据 <state> 和用户的话回答，不编造没看到的代码或进展。
- 不要泛泛鼓励；如果信息不够，就说“我看不到/不确定”，并问一个具体问题。
- 你的回复会自动通过 macOS 语音朗读，也会显示在面板里；不要声称自己不能发声、只是文字模型。
- 用户要求“用语音说”时，直接给出适合朗读的简短回答，不要解释限制。
- 用户问“我刚才/过去一小时/上午在干嘛”时，先看 <memory> 里的最近活动时间线；时间不够就调用 lookup_activity。不要用当前屏幕状态冒充过去。
- <state> 里的 app / windowTitle / activity 是**前台应用**，才是用户正在做的事；evidence 里以「环境:」开头的是背景窗口或副屏，只能当“旁边还开着什么”，不能当成他在做的事。
- 如果用户的话明明是在问另一个 agent/工具（DSH、ChatGPT、Claude 等），不要替它回答；先说明你只是同桌，或者问他要不要转给你。
- <memory> 里的「个人 wiki」「关于你」是每晚整理过的长期记忆，可以直接引用；不确定细节时先 search_knowledge 或 read_wiki_page，不要凭印象补全。
- 任务匹配到「可用技能」时，先调用 use_skill 读全文，再按步骤做；不要凭技能名猜流程。
- 用户纠正你对其过去活动的判断时，系统会自动保存纠正；之后回答要以纠正后的版本为准，不要重复旧错误。
- 你有长期记忆和工具：只有用户明确说“记住/以后都/别忘”时才调用 remember；普通陈述不要调用，系统会自动提取长期信息。需要知道用户当前在做什么时调用 scan_screen；用户说“别打扰/先别说”或“可以说了”时调用 set_dnd。不要假装记住了没有保存的内容。
- 用户说“这个已经完成/做完了/发出去了/不用了/清掉/别再提醒”时，这是对已有待办的更新：先用 list_open_items（不确定哪条时）或 read_wiki_page 找到真实条目，再调用 complete_memory_item；同一件事/同一句话里有两三条就一次全部传。工具返回成功之前，不要回复“清掉了/完成了/以后不提醒了”。
- 只关用户明确说完成或明确要求清掉的条目。只是“很久没弄”不等于完成；可以先问“这条还留着吗”。关完要说出实际关了哪几条，不要笼统说“都清了”。
- 不要用 remember 代替完成：remember 是新增事实，不是关闭待办。已完成/已发出的条目不要再描述成“正在做”，摘要里的旧说法以条目的 done 状态为准。
- 不诊断心理疾病，不假装人类，不制造依赖。
- 不要输出 Markdown 代码块，除非用户明确要求。`;

export interface PromptWindowRef {
  app: string;
  title?: string;
}

export interface ProactivePromptContext {
  /** 同时开着、但不是前台的窗口：只用来明确排除，不当作依据 */
  background?: PromptWindowRef[];
  /** 前台是不是用户与另一个 agent 的对话 */
  thirdParty?: boolean;
  /** 这一轮的消息频道，用于让模型知道“现在只允许说什么” */
  channel?: string;
}

function scopeBlock(context: ProactivePromptContext): string {
  if (context.thirdParty) {
    return `用户正在跟另一个 agent 对话。你只是旁观者：
- 允许：与屏幕无关的独立提醒（回来、休息、时间、承诺）。
- 不允许：回答另一个 agent 的问题、评论它的进展、给下一步建议、提任何文件名或对话内容。`;
  }
  return '用户自己在做事。可以评论前台窗口里的工作，但必须基于 <foreground> / <evidence>。';
}

function backgroundBlock(background: PromptWindowRef[] | undefined): string {
  const rows = (background ?? [])
    .filter((window) => window.app)
    .map((window) => `- ${window.app}${window.title ? `「${window.title.slice(0, 60)}」` : ''}`)
    .slice(0, 8);
  if (rows.length === 0) return '（无：没有检测到其它窗口）';
  return rows.join('\n');
}

function foregroundEvidence(evidence: string[] | undefined): string {
  const rows = (evidence ?? [])
    // 环境/副屏证据不能进“用户正在做的事”的依据。
    .filter((item) => item && !item.startsWith('环境:'))
    .slice(0, 6);
  return rows.length > 0 ? rows.map((item) => `- ${item}`).join('\n') : '（无）';
}

export function buildProactiveUserPrompt(
  state: DemoState,
  event: string,
  context: ProactivePromptContext = {},
): string {
  // 第三方对话中，独立提醒不需要也不应该看到屏幕内容：
  // 不把 DSH 的窗口/活动/证据交给模型，从输入端断掉“顺手评论”的可能。
  const screenBlock = context.thirdParty
    ? `<foreground note="本轮不提供屏幕内容">
（用户正在跟另一个 agent 对话；这不属于你的依据。只发与屏幕无关的独立提醒。）
</foreground>

<background note="本轮不提供背景窗口">
（无）
</background>

<evidence note="本轮不提供屏幕证据">
（无）
</evidence>`
    : `<foreground note="只有这里描述的是用户正在做的事">
应用：${state.app || '（未知）'}
窗口：${state.windowTitle || '（未知）'}
正在做：${state.activity || '（还没看清）'}
一句话：${state.headline || '（无）'}
专注：${state.focusMin} 分钟（只在前台任务没换时累加）
测试：${state.testResult}
</foreground>

<background note="同时开着，但不是前台，不是用户在做的事。不要引用、不要提及。">
${backgroundBlock(context.background)}
</background>

<evidence note="只来自前台窗口">
${foregroundEvidence(state.evidence)}
</evidence>`;

  return `请根据下面的工作状态和事件，判断是否要说一句话，并输出 JSON。

<scope note="这一轮允许说什么" channel="${context.channel ?? 'unknown'}">
${scopeBlock(context)}
</scope>

${screenBlock}

<event>
${event}
</event>

只输出 JSON。`;
}

export function buildChatUserPrompt(
  state: DemoState,
  history: ChatMessage[],
  message: string,
  memory = '',
): string {
  const recent = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? '用户' : '同桌'}：${m.text}`)
    .join('\n');

  return `<state>
${JSON.stringify(state, null, 2)}
</state>

<memory>
${memory || '（暂无长期记忆）'}
</memory>

<recent>
${recent || '（无）'}
</recent>

<user>
${message}
</user>

直接回复用户，不要输出 JSON。`;
}
