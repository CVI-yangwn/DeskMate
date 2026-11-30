/**
 * “这是用户在跟别人说话，不是在跟我说话”的判断。
 *
 * 触发案例：用户在对工作服务器上的 DSH 提问，DSH 界面上显示「DeepSeek 还在思考 8:58」。
 * 同桌把“等另一个 agent 回复”当成“用户卡住了”，于是插话建议去翻一个它编出来的
 * capabilities.json。技术上它看到的是真屏幕，错在**把自己当成了对话的一方**。
 *
 * 这里用确定性信号判断前台是不是“第三方对话”：聊天/agent 界面 + 正在等回复 /
 * 正在向另一个 agent 提问。命中就整轮不主动开口。
 *
 * 不调模型、可单测。宁可漏判（少插一句），也不要在别人对话里抢答。
 */

export interface DialogueContext {
  app?: string;
  title?: string;
  activity?: string;
  ocrText?: string;
}

export interface DialogueVerdict {
  thirdParty: boolean;
  reason: string;
  /** 是否看到“正在思考/生成/等待回复”这类信号 */
  waiting: boolean;
}

/** 明确的 agent 聊天产品名。只放产品名，不把 DeepSeek 这类模型名单独当聊天界面，
 *  否则「DeepSeek 部署笔记」也会被误判。 */
const CHAT_PRODUCTS =
  /\b(dsh|chatgpt|chat\s*gpt|claude|copilot|gemini|bard|kimi|doubao|chatbox|lobe\s*chat|open\s*webui|librechat|windsurf|aider|qwen|tongyi|ernie|wenxin|zhipu|chatglm)\b|豆包|通义|文心|智谱|清言|元宝|星火|Kimi/i;

/** 标题里出现这些词，说明这是一个对话窗口，而不是一个文档/编辑器。 */
const CHAT_WORDS = /对话|聊天|会话|chat|assistant|助手|conversation/i;

/** agent 的名字：只用于“正在等它回复”的上下文，单独出现不算聊天界面。 */
const AGENT_NAMES =
  /\b(dsh|deepseek|chatgpt|openai|claude|anthropic|copilot|gemini|kimi|doubao|qwen|tongyi|ernie|wenxin|zhipu|chatglm|ollama|mistral|llama)\b|豆包|通义|文心|智谱|清言|元宝|星火/i;

/** 正在思考/生成/等待回复。 */
const WAITING =
  /(正在|还在|仍在|等待|等候)\s*(思考|推理|生成|回复)|(思考|推理|生成|回复)(中|了|着)|(等待|等候)(中)?(回复|回答|响应)|thinking|generating|streaming|waiting\s+(for|on)/i;

/** 正在向另一个 agent 提问/等它答。 */
const ASKING_OTHER =
  /(问|向|让|叫|等|催|请).{0,12}(deepseek|chatgpt|claude|copilot|gemini|agent|助手|模型|dsh).{0,16}(回复|回答|生成|写|查|说|给)|(向|让).{0,8}(agent|助手|模型).{0,8}(提问|问)/i;

/** 标题是代码文件时，优先认为是编辑器，不是聊天窗口。 */
const CODE_FILE =
  /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|swift|c|h|cpp|hpp|cs|rb|php|sh|zsh|bash|sql|html|css|scss|vue|svelte|md|json|ya?ml|toml|ini|conf|lock|gradle|plist|xml)\b/i;

function textOf(...parts: Array<string | undefined>): string {
  return parts
    .filter((part): part is string => Boolean(part))
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectThirdPartyDialogue(context: DialogueContext): DialogueVerdict {
  const title = (context.title ?? '').trim();
  const app = (context.app ?? '').trim();
  const surface = textOf(app, title);
  const content = textOf(context.activity, context.ocrText);

  const waiting = WAITING.test(content);
  const asking = ASKING_OTHER.test(content);
  const agentNamed = AGENT_NAMES.test(content) || AGENT_NAMES.test(surface);
  const editingCode = CODE_FILE.test(title) && !CHAT_WORDS.test(title);
  const chatProduct = CHAT_PRODUCTS.test(surface);

  if (asking) {
    return { thirdParty: true, reason: '正在向另一个 agent 提问/等它回复', waiting };
  }

  if (editingCode) {
    // 在编辑器里改 deepseek.ts、标题里写着 thinking，都不算在跟 agent 对话。
    return { thirdParty: false, reason: '', waiting };
  }

  // 看不到聊天产品名时，只要屏幕上明确在“等某个 agent 思考/回复”，也算。
  // 这条覆盖浏览器标签只写“工作服务器”的情况。
  if (waiting && agentNamed) {
    return { thirdParty: true, reason: '屏幕上正在等另一个 agent 回复', waiting };
  }

  if (chatProduct) {
    return {
      thirdParty: true,
      reason: waiting ? '前台是 agent 对话，且正在等回复' : '前台是 agent 对话界面',
      waiting,
    };
  }

  return { thirdParty: false, reason: '', waiting };
}
