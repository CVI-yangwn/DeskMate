# 改进记录 / CHANGELOG

> 这份文件按**时间**记录 DeskMate 的用户可见变化、关键实现和验证方式。
> 之前的改进散在 README、`docs/` 和各次 commit 里；从现在起，功能、策略、记忆结构的变化都先记到这里，再改 README。
>
> 约定：
> - 一条记录写清「改了什么、为什么、怎么验证」；
> - 设计取舍放 `docs/`，这里只放索引和结论；
> - 未提交的批次也记，标 `未提交`，合并后再改成 commit 范围；
> - 每次发版/合并前，把 `未发布` 归到日期下。

当前状态：`v0.1.0` 原型，本地仓库 `main`，最近一次完整验证是 **214 个测试 + typecheck + build 全通过**（2026-11-30）。

---

## 2026-11-30 — 记忆完成/清理更新（`c47677f`）

> 触发案例：用户说“实践表我已经完成了、发出去了”，同桌却先问“要我清掉吗”；随后“发邮箱”的待办也还留着，助手却回复“两条都清掉了”。

### 修复

- **新增 `complete_memory_item` 工具**：接受多条 `wiki` / `commitment` 目标，按 id 或原文匹配；完成的 wiki 条目写 `doneAt` / `doneReason` 和 Change Log，并同步 Markdown；承诺走 `completeCommitment`。
- **新增 `list_open_items` 工具**：列出所有未完成 wiki 条目/承诺，带 id、页面名、已挂天数；不确定是哪条时先查，不凭记忆猜。
- **聊天自动识别完成**：本地 `memoryUpdate.ts` 识别“完成/做完/发出/不用了/清掉”，只自动关闭“唯一且具体”的条目；多条/问句/否定（“还没完成”“先别清”“完成了吗？”）不自动关，交给模型确认。
- **不再假清空**：工具没成功、又没自动匹配时，如果回复出现“清掉了/已完成”，会追加“我先确认是哪条，暂时还没真正清掉”，避免像案例里那样声称已处理。
- **上下文补全**：wiki 条目带 `[i1]` id 和“N 天未动”；最近 30 天完成的条目会作为“最近已完成（不要再当待办）”注入；用户说“很久没弄”本身不等于完成，只有明确完成才关。
- **Dreaming prompt**：用户说完成/发出/取消/不用了，必须进 `closeItems`；同页关联条目一起完成的要一起关；只是很久没动不 close。

### 验证

```bash
npm run typecheck
npm test        # 214 pass
npm run build
node --experimental-strip-types --no-warnings --test \
  scripts/test-memory-update.mjs scripts/test-memory-complete.mjs
```

---

## 2026-11-26 — 别人在问 agent 时，别抢答（未提交）

> 背景：用户在跟工作服务器上的 DSH 对话，问它“导入规则写在哪”。DSH 界面上显示「DeepSeek 还在思考 8:58」，同桌弹了一句「8分58秒了，DeepSeek还在思考，要不要先翻下 capabilities.json？」。用户追问后它承认，`capabilities.json` 是它为了填补信息空白、顺着“配置/能力声明”常见命名编出来的。

### 根因（三层，不是同一个问题）

1. **把“等另一个 agent”误判成“用户卡住了”**：屏幕上确实有 `8:58` 和“DeepSeek 思考中”，视觉层也正确地写成了“在等 DeepSeek 回复”。但“等外部服务”不是“卡在代码里”，不该由同桌给下一步建议。
2. **没有“对话对象”概念**：前台窗口是用户和 DSH 的对话，同桌把自己当成了对话的一方，于是回答了一个问给别人的问题。上一轮的“只认前台窗口”解决不了这个：DSH 本身就是前台。
3. **文件名没有证据闸**：提示词里已经写了“提到的文件必须能在前台看到”，但模型会忽略。`capabilities.json` 不在任何 OCR/证据里，应该由代码拦住，而不是靠模型自觉。
4. **第一版修得太粗**：用一句“第三方对话就 `say=false`”整轮静音，会连“回来打个招呼”“到点休息”这类与对话无关的提醒一起压掉。正确做法不是堵死，而是**按消息来源分频道**：屏幕频道静音，独立频道放行。

### 改动

- **第三方对话门**（[dialogue.ts](src/main/dialogue.ts)）：纯函数。前台是 agent 聊天界面（DSH/ChatGPT/Claude/Copilot 等），或屏幕上明确在“等某个 agent 思考/回复”，或活动里明确在向 agent 提问——任一命中，判定为第三方对话。
  - 编辑器里改 `deepseek.ts`、笔记里写“DeepSeek 部署方案”不会被误判；OCR 里的 `thinking` 代码注释也不会。
- **参与策略按频道分级**（[participation.ts](src/main/participation.ts)）：第一版是“第三方对话 → 整轮闭嘴”，太粗，会压掉用户仍然需要的独立提醒。现在按消息来源分：
  - **屏幕频道**（普通观察、猜下一步、专注里程碑）：第三方对话中静音，`buildObservationEvent` 返回 null；
  - **独立频道**（回来、空闲、测试红绿、早晚问候、时间/承诺）：仍然放行。回来/空闲/测试用固定文案，不调模型、不提屏幕内容；早晚问候本来就用锚点和承诺，与屏幕无关。
- **编造产物的证据闸**（[artifact.ts](src/main/artifact.ts)）：按句判断。说“现在翻下/这个文件/打开”是当前语气，文件名必须在屏幕/证据里出现；说“你之前提到/昨天答应”是记忆语气，允许长期记忆、承诺、锚点里的名字。两边都查不到（`capabilities.json`）才拦。整句删空就闭嘴。
- **提示词按谱系给 scope**（[persona.ts](src/main/persona.ts)）：不再一刀切换 `say=false`。`<scope>` 里说明这一轮属于哪个频道；第三方对话时**连 `<foreground>`/`<background>`/`<evidence>` 都不提供**，从输入端断掉模型“顺手评论”的素材。系统提示词把“文件名必须可见”限定在“当前语气”，记忆提醒允许用记住的名字。聊天路径也加了“如果这话明明是问另一个 agent，不要替它答”。

### 验证

```bash
node --experimental-strip-types --no-warnings --test scripts/test-*.mjs  # 200 pass（新增 24 个）
tsc -p tsconfig.node.json --noEmit && tsc -p tsconfig.web.json --noEmit # pass
electron-vite build                                                     # pass
```

单测覆盖：DSH/通用浏览器等待 agent、终端 claude、编辑器里的 deepseek.ts 不误判、Cursor 代码文件不误判；频道分级（屏幕频道静音、独立频道放行）；`capabilities.json` 被拦、屏上真出现的文件名放行、记忆里的文件名按“过去”语气放行、“翻下”这种当前语气即使记忆里有也要求屏上可见；按句删除保留其它句子。

### 取舍

- **对话门宁可漏判，不可抢答**。信号是启发式的（产品名 + 等待措辞 + 提问措辞）；看不到这些信号时仍可能插话，但不会因为“看到思考中”就替用户做决定。
- **不是所有提醒都静音**。被压的只是“对当前屏幕/对话的参与”；回来、休息、测试红绿、早晚问候、承诺仍然可用。
- **测试红绿用固定文案**。它在第三方对话里仍会播，但只说“测试从失败变通过了”，不评价、不建议，避免又变成对另一个 agent 的评论。
- **文件名闸只查“像文件”的词**，不查自然语言；`package.json` 这种通用名也要求屏幕或记忆里有依据。
- **只压主动提醒，不是永久静音**。用户主动找同桌聊天不受影响。

---

## 2026-11-25 — 只认前台窗口，别把别的应用拼进「你在做什么」（未提交）

> 背景：用户收到一句「专注 25 分钟了，实践内容那栏还没动笔？」。25 分钟确实花在知识库上，但「实践内容」在后台 Word 的登记表里——两件不相干的事被拼成了一句。复盘的结论不是模型笨，是**输入里同时塞了前台和背景**：整屏截图、全屏 OCR、`ambient` 证据、整份 state JSON 都进了视觉/提醒提示词。

### 改动

- **截图裁到前台窗口**（[perception.ts](src/main/perception.ts)）：新增 `captureForegroundScene()`。第 1 张从前台显示器截图里按窗口 `bounds` 裁切，同屏背景窗口直接不进画面；裁不出来才退回窗口源截图。前台屏不再整屏截图，副屏仍拍但标成「环境」。
- **提示词分清前台/背景**（[deepseek.ts](src/main/deepseek.ts)、[persona.ts](src/main/persona.ts)）：视觉提示词明确「第 1 张已裁到前台窗口」；新增 `<background>` 名单，列出同时开着但不是前台的窗口，并明令不得写进 `activity`/`headline`/`evidence`。提醒提示词不再 dump 整份 `DemoState` JSON，只给前台应用、窗口、活动、专注分钟和前台证据。
- **代码闸**（[grounding.ts](src/main/grounding.ts)）：纯函数、可单测。模型自报应用 ≠ 前台应用时整帧活动作废；`activity`/`headline` 里点名提到非前台应用的句子按句剔除（英文按词边界，避免 Word 命中 WordPress）；活动整段被剔空时 headline 一起清掉。
- **专注按前台任务计时**（[focus.ts](src/main/focus.ts)）：`focusMin` 不再跨应用累加，换应用或换文件（`app|entity`）就归零；里程碑事件带上当前前台任务，提醒模型没有第二个任务可借。
- **OCR 分前台/副屏**：变化检测和 `OCR:` 证据只看前台窗口；副屏 OCR 单独作为 `<ambient-ocr>`，不参与“在做的事”。

### 验证

```bash
node --experimental-strip-types --no-warnings --test scripts/test-*.mjs  # 176 pass（新增 14 个）
tsc -p tsconfig.node.json --noEmit && tsc -p tsconfig.web.json --noEmit # pass
electron-vite build                                                     # pass
```

单测覆盖：别名与词边界、标题去后缀、按句剔除、同应用不同写法不误删、整段串味清空、应用自报不一致、专注换任务归零、提醒提示词包含 `<background>` 且过滤 `环境:` 证据。

### 取舍

- **裁掉的是同屏背景窗口，不是副屏**。副屏可能是同一个任务的终端/日志，保留 `ambient` 通道；但副屏永远不进 `activity`。
- **应用名匹配是启发式**。它只处理“点名提到别的应用”的硬串味；不点名的串味靠截图裁切和 `<background>` 前置约束。宁可少说一句，也不把两个应用拼成一句。
- **专注变严格**：瞄一眼微信也会把 25 分钟清零。这是有意的——宁可少报里程碑，也不要把两件事算成一件。

---

## 2026-11-24 — 夜里把一天的意图聚成「几件事」（未提交）

> 背景：意图段是按「换 App / 换实体 / 断档 8 分钟」切的，所以「查文档 → 改代码 → 跑测试」被切成三段，用户看到的像是三件不相干的事。这是 `docs/intent-layer.zh-CN.md` §6 自己记下的第一条已知不足。

### 改动

- **新增 [tasks.ts](src/main/tasks.ts)**：纯函数聚组，不调模型。按**时间间隔**把相邻意图段连起来，**跨应用也连**——判据是"你还在同一件事上"，不是"你在同一个窗口里"。
  - 空档 > 25 分钟、或一件事拖过 3 小时 → 切开；
  - 组内表述取最具体的一句（最长、同等长度取更晚的），不是最早那句；
  - 一天最多保留 12 件，超出留最长的（短的多半是瞥一眼）。
- **存储**：新表 `task_groups`（key / text / 起止 / apps / intention_ids / span_min）；`intentions` 加 `task_key` 列，归组后回写。
- **`dreaming.ts` 接线**：日结写完后跑一次聚组，`INSERT OR REPLACE` + 按天前缀清理，**夜里重跑幂等**；结果进 `notes`，并在日志里打最后三件（`[task]`）。

### 验证

```bash
npm test                 # 162 pass（新增 12 个）
tsc --noEmit（node/web）  # pass
electron-vite build      # pass
```

单测覆盖：跨应用合成一件（Safari→Xcode→iTerm）、空档切开、拖太久硬切、取最具体的一句、超上限保留最长的、key 稳定性；集成测试覆盖回写 `task_key`、重跑不重复、新增一件单独成组、未归组为空。

### 取舍

- **不用模型**。方案原写"复用 daily digest 多要一段 tasks JSON"，但日结是给人读的 Markdown，硬塞 JSON 会让格式变脆；聚组本来就是时间间隔的确定性判断，交给代码更稳。数量上也不再加调用。
- **没新建 IPC/面板入口**。先让它夜里默默跑，攒几天数据看分组像不像样，再决定怎么呈现。
- 顺带被测试逮到一处真问题：新表没加进 `MEMORY_TABLES` 时「清空记忆」不会删它——`test-memory-hardening` 的 schema 清单断言直接挂了，已补上。

---

## 2026-11-24 — 接住 progress/struggle，加上卡点判据（未提交）

> 背景：视觉模型每 60 秒都在答 `progress` 和 `struggle` 两个 0–1 分数，但 `activity_log` 的 INSERT 里没有这两列，全仓也没有第二处引用——**已经付过钱的答案被直接丢掉**，下游只好拿内存里的 diff 重新猜"卡不卡"。

### 改动

- **落库**：`activity_log` 加 `progress` / `struggle` 两列（含迁移）；缺省值是 `NULL` 而不是 `0`——`0` 会被误读成"一点进展都没有"。分数超出 0–1 自动夹住。
- **判据模块 [friction.ts](src/main/friction.ts)**：纯函数，三条确定性规则，不调模型
  - `stalled`：连续 4 帧 `progress` 不涨且 `struggle ≥ 0.6`
  - `repeat-change`：同一句变化摘要 30 分钟内出现 ≥2 次（典型是同一个报错反复来）
  - `thrash`：同一对象 20 分钟内 A→B→A 反复进出
- **接线**：`brain.ts` 维护一个 12 步的内存窗口喂给判据，**只在出现新信号时写一行日志**（`[friction] …`），不重复刷屏。
- 顺带把 `extractEntity` 的重复调用合并成一次（原来在同一个块里调了两遍）。

### 验证

```bash
tsc -p tsconfig.node.json --noEmit   # pass
tsc -p tsconfig.web.json --noEmit    # pass
npm test                             # 150 pass（新增 13 个）
electron-vite build                  # pass
```

新增用例分两组：`friction.ts` 的九条纯逻辑（进展在涨不算卡、struggle 低不算卡、重复报错命中、老记录不参与、空输入不炸、阈值可调）；`MemoryStore` 的四条集成（落盘、缺省 NULL、超界夹住、重开后仍在）。

### 取舍

- **只在日志里暴露，还没进 UI、也没写 `open_question`**。先积累几天真实数据，再决定阈值，避免一上来就把误报推给用户。
- 判据用的是内存窗口而不是查库：避免每次扫描多一次 SQL，代价是重启后窗口为空、要重新攒几帧。这是有意的。
- `stalled` 要求 `struggle` 同时偏高，是为了避开"读文档读很久"这种正常的长思考——单看 progress 不动会误报。

---

## 2026-11-24 — 拆分记忆字段与展示字段（未提交）

> 反馈：`activity` 被压到 60 字太严。查下来这不是模型或存储的限制，是**面板一行的行长预算漏进了提示词**——同一个字段既要当记忆（供后续推理），又要当面板那一行字。用展示的预算压了记忆的内容。

### 改动

- **拆成两个字段**：
  - `activity` = 记忆，提示词放宽到 **200 汉字**，明确要求写清「在解决什么、做到哪一步、卡在哪」，有报错就抄关键一句；
  - 新增 `headline` = 展示，≤40 汉字，动词开头，只给面板和气泡用。
  同一次视觉调用产出，不多花钱。
- **超长改为截断，不再清空**：`z.string().max(n).catch('')` 一旦超长会把整条变成空串，那一步观测被静默丢弃。新增 [clip.ts](src/main/clip.ts)，改成「先兜类型、再保留前 n 字符」。
- **溢出交给展示层**：面板优先显示 `headline`，`.activity` 加 `line-clamp: 2` + `title` 悬停看全。不再靠模型压字数。
- **口播的长度规范留在原处**：`persona.ts` 的 60 字、主动消息的 60 字不动——那是说话，不是记忆。
- 落库：`activity_log` 加 `headline` 列（含迁移），`appendObservation` 与 `DemoState` 同步。

### 验证

```bash
tsc -p tsconfig.node.json --noEmit   # pass
tsc -p tsconfig.web.json --noEmit    # pass
npm test                             # 137 pass（新增 5 个）
electron-vite build                  # pass
```

新增用例覆盖：截断不清空、200 字中文原样保留、超 240 字截断、`headline` 缺失不拖累 `activity`、字段类型错时兜底。

### 取舍

- `activity` 变长会略微增加后续提示词体积（240 字约 120 token），相对每次几千字的 OCR 可忽略。
- 面板只显示第一行/两行，长内容靠悬停——这是有意的：卡片要稳，记忆要全。
- 只改了字段与长度，还没接 `progress`/`struggle` 落库，也还没做段内滚动意图（见 `docs/activity-understanding.zh-CN.md` 的改动 1、2）。

---

## 2026-11-24 — 采集节奏改为受电脑状态约束（未提交）

> 背景：60 秒定时扫描在锁屏、睡眠、人已经离开时照样在跑，晚上白烧 CPU 和视觉调用；而真正错过瞬时事件的原因不是频率太高，是**没有变化门**。这一步只动采集节奏，不碰阈值和 prompt。

### 改动

- **新增 `src/main/captureSchedule.ts`**：把“多久看一次”拆成三档 `paused` / `slow` / `active`。
  - **硬信号**（锁屏、系统睡眠、勿扰）→ 直接暂停，只留 60 秒兜底心跳，防事件丢失后彻底不再采集；
  - **软信号**（idle 时长）→ 只降档，不暂停。看视频、读长文档时 idle 很大但屏幕在剧烈变化，一刀切暂停会瞎掉。
- **`index.ts` 接线**：订阅 `powerMonitor` 的 `lock-screen` / `unlock-screen` / `suspend` / `resume` / `on-ac` / `on-battery`；**解锁、唤醒、前台窗口切换时立刻扫一帧**，不等下一拍。重复启动时先解绑旧的监听。
- **默认行为不变**：`active` 档仍然用设置里的 `scanIntervalMs`，`slow` 用 180 秒、`idleSlowSec` 用 300 秒，与改动前的 `nextDelay` 一致。只有 `DESKMATE_FAST_CAPTURE=1` 才启用 1 秒 / 电池 3 秒 / idle 15 秒的快速档。
- **统计口径**：`noteSkip(avoided)` 按 `active` 档折算被省掉的**等价采集次数**——暂停时每轮询一次算省掉 60 次，而不是 1 次，否则数字会小两个数量级。

### 验证

```bash
npx tsc -p tsconfig.node.json --noEmit   # pass
npm test                                 # 132 pass（新增 9 个）
```

新增用例覆盖：三档判定、锁屏/睡眠/勿扰即暂停、idle 只降档、paused 仍有兜底间隔、解锁回 active、省下次数按 active 折算、自定义配置覆盖。

### 取舍

- **1 秒档默认关闭**。它必须配合帧差门（下一步）才有意义，否则视觉调用量会直接涨一个量级。现在打开只会在暂停/降档时省调用。
- **没做显示器睡眠检测**。Electron 没有对应 API，`CGDisplayIsAsleep` 要原生模块。显示器睡眠但系统未锁屏时仍会空抓，实际由后续帧差门兜住（全黑帧不产生新行，不会进视觉模型）。
- **`foregroundTimer` 实为 12 秒轮询**，不是之前说的 300 毫秒；口径以代码为准。
- 电池档 3 秒与插电 1 秒的体验差别很小，真正值钱的是“锁屏真的停”和“解锁立刻看”，这两件已经生效。

---

## 2026-11-26 — token 用量与费用估算（未提交）

> DeepSeek 官方价：`deepseek-flash` 峰时缓存命中 `$0.006`、未命中 `$0.30`、输出 `$1.20` / 1M tokens；谷时是峰时的一半。峰时是 UTC 01:00–04:00、06:00–10:00 的工作日，其余（含周末）谷时。

### 改动

- **采集**：`DeepSeekClient.post()` 统一解析响应里的 `usage`（prompt / completion / `prompt_cache_hit_tokens` / `prompt_cache_miss_tokens`，兼容 `prompt_tokens_details.cached_tokens`），按调用时间、模型、token 数和官方峰谷价算出 `cost_usd`。
- **计价**（`src/main/pricing.ts`）：Flash 与 Pro 两档；模型名含 `pro` 走 Pro 价，其余（含 legacy 的 `deepseek-v4-flash-vision-exp`）走 Flash 价；峰时按 UTC 工作日时段判断；费用单位 USD。
- **存储**：Memory 新增 `token_usage` 表（按天聚合），`clearMemory` 时会一并清掉；`AppStatus` 增加 `usageToday`。
- **展示**：此刻页遥测行显示 `今日 $0.00xx`，悬停给出完整明细；「细节与连接」增加今日调用次数/输入/输出/缓存命中/费用；知识页「记忆健康」也显示今日费用。
- **测试**：新增 `scripts/test-pricing.mjs`，覆盖峰谷时、缓存命中/未命中、Flash/Pro、缺少 cache 字段的兜底；当前 `npm test` 206 pass。

### 取舍

- 没有接中国法定节假日表：节假日官方按谷时计，这里会按峰时算，属于偏保守的估算（最多高估一倍）。
- 单价是官方公开价，不是 oneapi 内部结算价；实际账单以 provider 为准。
- 如果 provider 不返回 `usage`，这次调用不会记账，面板显示 `—`/不增加，而不是用字符数瞎估。
- 费用按 USD 展示；没有做汇率换算。

---

## 2026-11-23 — 暖纸浅色 + 小黑（未提交）

> 反馈：上一版“台灯下的同桌”**色调太暗**；Haru 太大，想要一个**卡通的小小的**形象。这一版把纸翻到正面，并把同桌换成一只坐在桌角的黑猫。

### 改动

- **色调翻成暖纸浅色**：`#efe5d2` 纸底、`#241c12` 墨字、`#a8591a` 琥珀强调；`color-scheme: light`。顶部保留一点白色灯光渐层，去掉暗色玻璃和发光。状态色改成适合浅底的深绿/砖红/赭黄。
- **去掉右下角「同桌 · 在线」角标和所有投影**：头像只留猫和气泡；气泡不再带 box-shadow，猫脚下也没有投影。窗口本身是透明的，预览 PNG 带 alpha，白色只是看图器的底。
- **点击区域按猫的轮廓走**：渲染端把模型画到一张离屏 RenderTexture，按 4px 网格生成 alpha 掩码，主进程用掩码判断光标是否在猫身上；气泡单独给一个矩形。这样透明区域可以点击穿透，不会再出现“整块矩形都能点”的感觉。
- **头像换成 hijiki 小黑猫**（Cubism 2）：
  - 资源放在 `assets/live2d/hijiki/`（`hijiki.moc` + 贴图 + 8 个动作 + pose）；
  - 运行时 `assets/live2d.min.js`；`Live2DStage` 改为从 `pixi-live2d-display` 根入口加载，Cubism 2/4 都能用，Haru 仍可切回；
  - 默认 `config/avatar.json`：`scale: 0.6`，无表情文件，动作映射到 `idle` + 8 个 `mtn`；
  - 头像窗口从 240×360 收到 **240×300**，猫只占下半部，上方留给气泡；没有角标、没有脚下投影。
- **配置与文案**：`config/avatar.haru.json` → `config/avatar.json`（旧文件保留作备选）；托盘“把 Haru 叫到当前屏幕” → “把小黑叫到当前屏幕”；聊天副标题改成“语音已开/关”，不再出现 Haru。
- **弹层**：遮罩改成 38% 暖棕 + 2.5px 模糊；设置里的 textarea 关掉拖拽手柄，避免浅色下出现灰色斜纹。
- **模型校验**：`scripts/check-live2d-model.mjs` 同时支持 Cubism 2 和 Cubism 3/4；`npm run check:model` 默认检查小黑。
- **文档**：`assets/live2d/README.md`、`assets/live2d/hijiki/README.md`、主 README 和预览图同步更新。

### 验证

```bash
npm run typecheck   # pass
npm test            # 78 pass
npm run build       # pass
npm run check:model # missing: []
```

真机截图：`assets/panel-preview.png`（暖纸「此刻」）和 `assets/bubble-preview.png`（小黑 + 气泡，无角标）。应用已重启，头像窗口尺寸、浅色底和轮廓命中生效。

### 取舍

- 小黑是 Cubism 2 模型，没有表情文件，也没有独立口型参数；情绪反馈主要靠 8 个动作和气泡文字。要更细的表情，需要换 Cubism 3/4 模型或自己做表情。
- 黑猫在深色桌面上对比会弱一些；没有脚下投影，浅色桌面很清楚。若常用深色壁纸，可以换 `tororo`（白猫）或把 `scale` 调大。
- 浅色主题在强光下更清楚，但不再有“深夜台灯”的氛围；两种主题的令牌都集中在 `:root`，后续可以做成可切换主题。

---

## 2026-11-23 — 界面重构：台灯下的同桌（未提交）

> 用户对前几版“紫色玻璃 + 卡片套卡片 + 8px 小字”的界面持续不满意。这次不再调间距，按 frontend-design 的流程先定世界，再重做整套视觉语言。

### 方向

- **世界**：深夜书桌。暖黑桌面、米白纸感文字、一盏琥珀色的灯；同桌是坐在灯下的人，不是一块发光的玻璃。
- **不做什么**：没有紫色渐变、玻璃拟态、发光阴影、卡片套卡片、胶囊按钮、全大写 eyebrow、`·` 分隔的元信息、箭头 CTA。
- **层级靠什么**：字号、留白、细线；只有一个强调色（琥珀），只给“正在发生 / 可以按”的东西。

### 改动

- **设计令牌**（`src/renderer/styles.css` 整体重写）：暖黑 `#16120d`、纸白 `#f2e8d8`、琥珀 `#e3a05d`；宋体负责“同桌说话”（应用名、活动、气泡、提问），PingFang 负责界面，等宽负责机器事实（时间、扫描、置信度、路径）。
- **面板外壳**：品牌区收成一个印章 + 字标；四个标签改成下划线式文字导航；删掉底部状态条，语音/勿扰/感知状态收进「此刻」的安静工具行。
- **此刻**：从 4 张卡片改为编辑式单栏——时间与感知状态、应用名（29px 宋体）、活动（17px 宋体）、意图、下一步猜测（压成一行，可确认/否定）、一条等宽遥测、一个主行动「看一眼屏幕」、细节折叠、安静工具行、三个提问入口。模拟通过/失败降级为「演示」小字；测试连接收进「细节与连接」。
- **对话**：去掉气泡，改成书信式排版；同桌用宋体，用户用右对齐 + 琥珀竖线；只在说话人切换时显示“谁 · 几点”；输入区改成一条底线 + 圆形发送键。
- **今天**：改成日记页；锚点/承诺用时间 + 类型 + 正文的行式条目；空状态合成一句“今天还没有锚点，也没有答应的事”+ 一个「记下第一件」，不再三段重复的空话。
- **知识**：去掉卡片墙，改成小节 + 细线的目录；“现在整理”从实心按钮降为琥珀下划线文字；wiki 页、规则、技能都改成行式条目。
- **弹层与气泡**：设置/记忆/陪伴弹层改成暖黑纸张 + 细线分区；Haru 的气泡从紫色玻璃改成米白便签 + 宋体，头像角落只留一个墨色“同桌 · 在线”。
- **窗口底色**：`BrowserWindow.backgroundColor` 从 `#15131f` 改为 `#16120e`，避免启动/缩放时闪紫。

### 验证

```bash
npm run typecheck   # pass
npm test            # 78 pass
npm run build       # pass
```

真机截图：`assets/panel-preview.png`（480×781，Retina 2x 截取后缩放）和 `assets/bubble-preview.png`（Haru 气泡）；另检查了「对话 / 今天 / 知识」、设置与记忆弹层。

### 取舍

- 没有引入新的字体文件：宋体用 macOS 自带的 Songti SC / New York，等宽用 SF Mono；跨平台会退到 Noto Serif / 系统 mono。
- 保留了原生红黄绿窗口按钮和内嵌 `<select>` / `<input type="time">`，没有为了统一外观重造控件。
- 首屏内容仍然可能因活动文字长度或“下一步”猜测而超出一屏；页面可滚动，不再为了塞下所有东西而压字号。

---

## 2026-11-20 — 试用前 P0 修复（`7c4b139`）

> 五个 agent 的发布评审一致给出“有条件值得（3/5）”：内部 dogfood 可以，外部试用不行。下面只修评审里明确的 P0，不扩功能。

### 修复

- **单实例锁**：第二个实例直接退出；`second-instance` 时打开面板，避免两个进程抢同一个 `memory.db`/事件桥端口、双份扫描和双份整理。
- **渲染进程崩溃恢复**：avatar `render-process-gone` 自动重建窗口并重新定位；panel 崩溃/无响应自动 reload；拖动中崩溃 10 秒后复位 `avatarDragging`，避免点击穿透永久关闭。
- **清空 vs 夜间整理**：`clearMemory()` 递增 `dreamEpoch`，正在跑的 Dreaming 在下一页/规则/日结/摘要写回前检查 epoch，命中就中止；`clear()` 的 DELETE 包事务。
- **显式记忆保护**：facts 满 100 时按 pinned → source（auto/migration 先删，tool 次之，explicit 最后）→ use_count → updated_at 淘汰，不再让自动事实挤掉“记住：…”。
- **脱敏旁路**：`state.evidence` 的 OCR 预览、光标 80 字、报错变化，`labelIntention` 的 focus 300 字，以及活动时间线现在都过 `redactSensitive`；补 `password=`、`Bearer`、`AIza` 模式。
- **迁移安全**：旧库升级前自动备份 `memory.db.bak-v{version}-{timestamp}`；清 OCR 后 `wal_checkpoint(TRUNCATE)`，降低旧正文留在 WAL 的概率。
- **演示不污染真实状态**：模拟通过/失败只发气泡/语音，不再改 `state.testResult`/`focusMin`。
- **UI 诚实**：清空/删页确认文案与实际行为一致；facts 为空时也能“清空全部”；README 修正“首次运行会请求辅助功能”的说法（实际不会自动弹窗）。

### 验证

```bash
npm run typecheck
npm test        # 78 pass
npm run build
```

### 仍然拦在“外部试用”之外

- 全屏/副屏截图仍会送视觉模型；公司代码/客户资料场景需先关自动扫描或改抓前台窗口。
- 无 DMG/签名、无 CI、无 Electron UI 自动化；只能源码 dev 模式内部试用。
- 无 SQLCipher/加密卷；Time Machine/APFS/iCloud 可能在应用外留副本。
- DeepSeek 解析失败/模型漂移仍缺契约测试；真实 oneapi 需冒烟。

---

## 2026-11-20 — 记忆隐私、删除与证据硬化（`3931b50`）

> 起因：对 Anthropic 四层记忆设计的辩论结论是“不做四层，先修已经暴露的隐私/删除/留存问题”。
> 基线 commit：`bed3aba`（intent 层 + knowledge base + skills 的检查点）。

### 修复

- **删除是真删除**：`clear()` 改为按 `MEMORY_TABLES` 单一清单清表，并删 `wiki/`、`agent-memory/` 文件；删除单个 wiki 页会 unlink 对应 Markdown；清空后 `secure_delete` + `VACUUM`，降低 strings 从 DB/WAL 捡到旧 OCR 的概率。
- **tombstone 脱敏**：从明文页面名改为 SHA-256 hash，升级时自动迁移旧行；页面名不再长期留在 DB。
- **导出权限**：JSON/Markdown 导出强制 0600，并在保存对话框提示不要放 iCloud/共享目录。
- **OCR/光标正文不落盘**：`activity_log.ocr_text/focus_text` 对新记录写 NULL；升级时一次性清空旧版本留下的正文；`activity_log` 只保留活动摘要。
- **secure field**：`native/ax.swift` 同时检查 secure input、`AXSecureTextField` role/subrole；密码框直接不读。

### 变更

- messages 从 200 条提升到 **1000 条 + 7 天**双上限；Dreaming 取数从 60 条提升到 **300 条**。
- activity 从 2000 行硬顶改为 **7 天 + 20000 行**安全上限，避免“所谓 7 天实际只有 33 小时”。
- `WikiSource` 增加 200–300 字 `excerpt` 快照：原 `msg:`/`activity:` 行被裁剪后，页面仍能解释这条记忆。
- wiki 查询先去掉引号/问号等标点，并跳过“现在/什么/状态”等停用词；自然问句能命中页面名。
- `getWikiContext` 在非空查询无命中时不再硬塞最近 4 页，避免挤掉规则/技能；注入顺序改为 summary → rules → skills → wiki，总预算仍 4200 字。
- 知识页新增「记忆健康」：页面/对话/活动数、注入字符、无来源页、过期来源、90 天僵尸页、重复未完成项。

### 新增

- `src/main/redact.ts`：证据送模前脱敏常见私钥、API key、JWT、邮箱、手机号、身份证、卡号；接入 Dreaming 证据、主动消息复盘、视觉 OCR/光标文本。
- `scripts/eval-memory.mjs` + `evals/`：零模型检索体检（`--auto` 用现有页面出题；`--questions` 读真实 30 题），默认复制 DB 到临时目录，不碰线上库。
- `scripts/test-memory-hardening.mjs`、`scripts/test-redact.mjs`；全量测试 **75** 个通过。

### 验证

```bash
npm run typecheck
npm test        # 75 pass
npm run build
npm run eval:memory
```

### 已知限制

- 仍然没有 SQLCipher/加密卷；Time Machine、APFS 快照、iCloud 同步可能在应用外保留副本。
- 截图本身仍会发给视觉模型；脱敏只覆盖文本证据，不覆盖图像像素。
- 没有全量 transcript/events 层；按当前规模，先修留存和来源快照，不引入双写。
- 记忆健康里的“过期来源”包含按策略裁剪的 ref，不是全部都是异常；面板用它提示“这条已不可回查”。

---

## 2026-11-20 — 从 Linger 吸收：知识库、夜间整理、提醒规则、技能（`bed3aba`）

> 参考：[simplexai-labs/linger](https://github.com/simplexai-labs/linger) `c8564ed`。只吸收 agent harness / 产品层，不碰本地模型。
> 设计说明：[Linger 架构对照](docs/linger-lessons.zh-CN.md) · 实现说明：[知识库与夜间整理](docs/knowledge-and-dreaming.zh-CN.md)

### 新增

- **个人 wiki**：项目 / 人物 / 话题三类页面，一页一个实体，带摘要、未完成条目、来源、Change Log；`summary + items` 只写变化，未提到的条目不丢；引用必须来自证据；同名页数据库层拒绝；删除留 tombstone，不会夜间自动复活。
  - 代码：[wiki.ts](src/main/wiki.ts)、[memory.ts](src/main/memory.ts)
  - 文件：`userData/wiki/<type>/<slug>.md`
- **夜间整理（Dreaming）**：每天 23:30 后（可配；超过 30 小时没整理会补跑）把对话、锚点、承诺、意图、屏幕活动、主动消息反馈收敛成 wiki、规则、日结和“关于你”的摘要；最多 5 页；没 key 时本地日结 + 项目页迁移。
  - 代码：[dreaming.ts](src/main/dreaming.ts)
  - 文件：`userData/agent-memory/{summary.md,MEMORY.md}`
- **提醒规则学习**：`tell_now / follow_up_later / stay_silent`，支持时间窗；明确表达直接成规则，含糊表达先记线索、同类两次升级；“先别说话”算临时收声，不变成永久静默；气泡 14 天内被关 3 次会沉淀为 `stay_silent`。
  - 代码：[proactiveRules.ts](src/main/proactiveRules.ts)、[brain.ts](src/main/brain.ts)
  - 每次主动说话前过规则；被压住的消息也记 `proactive_deliveries`，夜间可复盘。
- **技能（Skills）**：`skills/<name>/SKILL.md`，frontmatter 描述常驻、正文按需加载；用户目录 `~/Library/Application Support/DeskMate/skills/` 优先于内置。
  - 代码：[skills.ts](src/main/skills.ts)
  - 内置：[daily-review](skills/daily-review/SKILL.md)、[debug-timeline](skills/debug-timeline/SKILL.md)、[meeting-prep](skills/meeting-prep/SKILL.md)、[weekly-review](skills/weekly-review/SKILL.md)
- **知识面板**：面板新增「知识」标签页，展示日结、wiki 页面、规则、线索、技能和“它现在对你的印象”；支持“现在整理”、删除页面、暂停/删除规则、打开 wiki 文件夹。
  - 代码：[KnowledgePanel.tsx](src/renderer/KnowledgePanel.tsx)
- **新工具**：`search_knowledge`、`read_wiki_page`、`list_skills`、`use_skill`；`lookup_activity` 增加 `daysAgo`，为周报取任意一天。
  - 代码：[agentTools.ts](src/main/agentTools.ts)
- **后台模型调用**：实体路由、页面写作、反馈判断、规则学习、日结、记忆摘要；比聊天/视觉有更长的超时和更低的温度。
  - 代码：[deepseek.ts](src/main/deepseek.ts)

### 变更

- 主动策略从“写死冷却 + 同类静默”升级为“规则门控 + 冷却 + 勿扰/安静时段”；规则可暂停/删除，暂停时会清掉旧的 7 天静默。
- `AppStatus` 增加 `wikiPageCount`、`ruleCount`、`skillCount`、`lastDreamAt`、`autoDream`、`dreamingAt`、`proactiveLearning`。
- `AgentSettings` 增加 `autoDream`、`dreamingAt`、`proactiveLearning`；设置面板可配自动整理时间和“从反馈学习”开关。
- 记忆导出（JSON/Markdown）包含 wiki 页面和提醒规则。
- 聊天上下文注入：个人 wiki、夜间摘要、提醒规则、技能目录；`user-persona` 与原有长期记忆并存。
- 新增 4 个测试文件（`test-wiki`、`test-proactive-rules`、`test-skills`、`test-dreaming`）；全量 **67** 个用例通过。

### 验证

```bash
npm run typecheck
npm test        # 67 pass
npm run build
```

### 已知限制

- 没有真机跑过 oneapi 的夜间整理和知识面板视觉验收；编排层用 fake client 单测覆盖。
- 没有实现 Linger 的 Routine/延迟重放：`follow_up_later` 目前是“窗口内先别打扰”，依赖承诺/锚点做后续跟进。
- 没有任务委派和审批卡；没有语义/向量检索。
- 夜间整理会把聊天文本和活动摘要发给模型，暂未做额外脱敏。

---

## 2026-11-16 — 意图层与可信感知（随 `bed3aba` 检查点）

> 设计说明：[意图层](docs/intent-layer.zh-CN.md) · [光标上下文](docs/caret-context.zh-CN.md)


### 新增

- **意图层**：把连续扫描归成“在 Xcode 里修 auth 校验”这样的段；换应用 / 断档 8 分钟 / 同应用超 45 分钟自动收尾；命名走 DeepSeek，失败回退本地模板。
  - 代码：[intention.ts](src/main/intention.ts)
  - 数据：`intentions`、`intention_predictions`
  - 测试：`test-intention.mjs`、`test-intention-store.mjs`
- **下一步预测**：最近 6 条意图 + 时段 + 行为画像，只猜“下一步”；置信度 ≥ 0.60 才开口；面板可点“对 / 不是”，“不是”会在 2 小时内压掉相似猜测；`DESKMATE_INTENT_PREDICT=0` 可关。
- **光标上下文**：`native/ax.swift` 通过 macOS 辅助功能读光标附近已提交文本；主进程 1.5s 超时并静默降级，不监听键盘。
  - 代码：[ax.ts](src/main/ax.ts)
  - 文档：[caret-context.zh-CN.md](docs/caret-context.zh-CN.md)
- **文本变化**：OCR 行级 diff，只把“新出现的报错行”当成值得说的变化，避免时钟/滚动噪音；同时算“在不在打字”的增量。
  - 代码：[change.ts](src/main/change.ts)
  - 测试：`test-change.mjs`
- **注意力归属**：前台屏说了算，副屏只作 `ambient` 线索；同一应用里冒出的新说法要连续两帧才确认，通知/弹窗不会把“在做什么”带偏。
  - 代码：[salience.ts](src/main/salience.ts)
  - 测试：`test-salience.mjs`

### 变更

- 活动时间线在原有基础上补充 `ocr_text`、`focus_text`、`change_note`、`entity`，并在聊天上下文里带“最近意图 / 活动时间线 / 用户纠正”。
- 扫描流水线串起来：截图 → OCR → 光标文本 → 变化检测 → 视觉分析 → 注意力平滑 → 意图分段。
- 聊天工具仍保持少量：`remember`、`search_memory`、`lookup_activity`、`scan_screen`、`set_dnd`（此时尚未加知识库工具）。

---

## 2026-11-13 — 陪伴记忆、多屏感知、活动时间线

> 对应提交：`6f8f438`、`740e208`、`5eff6ca`、`fafeff4`、`36ed43a`

### 新增

- **陪伴记忆**：每天最多 8 个锚点（自动从聊天抽 1–2 个，也可手动加/编辑）、承诺清单、次日一次 callback、晚间一句；不做全量时间线。
- **自动锚点**：测试红→绿、连续专注 60/90 分钟、测试红着卡住 30 分钟自动记一条；每天最多 2 条；删掉的不会自动重建。
- **闭嘴反馈**：气泡关闭/点开回传；同类连续被关 2 次静默 7 天；全屏、会议、安静时段不主动说话。
- **声音与人格**：macOS `say` 音色/语速可配，可写 persona（称呼/语气/边界/绝对不说）。
- **多屏感知**：抓所有显示器整屏（聚焦屏优先），每块屏跑本地 OCR；任意屏出现隐私排除应用时退回前台窗口截图。
  - 文档：README「扫描当前屏幕 / 多屏隐私回退」与已知问题小节
- **活动时间线**：每次扫描把应用、窗口、活动写入 SQLite，保留 7 天；`lookup_activity` 可查更久。
- **自我纠正**：用户说“不对，我刚才在写周报”时，提取正确活动和覆盖时间写入纠正表；之后回答“刚才在干嘛”优先用纠正版。
- **记忆导出**：长期记忆、锚点、承诺、日结导出 JSON/Markdown。
- **自动记忆**：稳定偏好/项目从聊天沉淀，相似记忆合并；可关闭。

### 修复

- 纠正识别支持句尾否定，跳过不可用的观察（`36ed43a`）。
- 多屏截图 / 隐私回退的边界说明补齐（`5eff6ca`）。

---

## 2026-11-12 — 原型、感知与运行时硬化

> 对应提交：从 `d5f0bb9` 初始化到 `deb87e3`

### 新增

- **独立 macOS 原型**：Electron 透明窗 + Haru Live2D + 可拖动/点击穿透 + 托盘 + 全局快捷键 + 面板双窗口。
- **感知**：前台窗口（`get-windows`）+ 聚焦显示器截图 + macOS Vision 本地 OCR + 空闲时间；无 VS Code 依赖。
- **大脑**：DeepSeek 文本 / 视觉 / JSON / tool calls；key 缺失或 401 时回退本地 mock。
- **记忆**：SQLite + FTS5，事实分类、置顶、搜索、编辑、删除、来源/置信度/使用次数。
- **嘴巴**：macOS `say`，气泡/口型同步；新语音打断上一条。
- **事件桥**：`127.0.0.1:39876/event`，`demo:pass` / `demo:fail` 手动触发红绿。
- **主动策略**：启动问候、手动扫描反馈、专注 25 分钟、空闲 10 分钟、离开回来欢迎、测试红→绿祝贺。
- **面板**：此刻 / 对话 / 今天三页；状态、证据、扫描统计、隐私/勿扰/语音开关。

### 修复 / 硬化

- 截图只抓聚焦显示器，不再抓整个活动窗口（`09e864b`）。
- 前台应用以 OS 为准，不被视觉输出带偏（`0ec4fee`）。
- 窗口/截图调用加超时，避免卡死扫描（`76ea379`）。
- 扫描并发保护，修复 focus/proactive 状态（`4c71021`）。
- FTS 搜索保留事实元数据（`c17bb9f`）。
- 事件桥拒绝非本机 Origin 和非 JSON（`71e0ad4`）。
- 打包后从 userData 读 `.env.local` 和 `config/avatar.haru.json`（`22eaecf`）。
- 系统 Node 缺失/过旧时回退项目自带 `.node`（`192809d`），并清掉 `ELECTRON_RUN_AS_NODE`（`44b0b22`、`12d678e`）。
- 面板视觉层级重做（`0c7d08e`），气泡可打开面板、记忆列表刷新（`3985b1d`）。
- 首次扫描允许开口（`deb87e3`）；空闲重置专注里程碑（`e27a07d`）。

### 测试

- `test-memory.mjs`、`test-event-bridge.mjs`、`test-companion.mjs`、`test-correction.mjs` 等基础套件。

---

## 怎么继续维护

1. 改功能前先在「未发布」下加一条，写清动机和验证方式。
2. 合并/发版时把「未发布」改成日期，补 commit 范围。
3. 设计取舍写进 `docs/`，这里只留一句结论 + 链接。
4. 每次发版前跑：
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```
5. 查历史：
   ```bash
   git log --oneline --decorate
   git diff --stat
   ```
