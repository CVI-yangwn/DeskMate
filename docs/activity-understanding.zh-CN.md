# 活动理解方案 v3（两轮对抗评审后）

> 目标：让 DeskMate **更清楚"我在干什么"**，不是省调用。
> 粒度：**B（这一两小时在解决什么问题）为主体，C（这几天项目主线）当记忆，A（当下哪个文件）只作证据**。
> v1 于 2026-11-24 写成；两轮对抗评审后推翻四处断言，其中改动 1 被完整重写。本篇为 v3。

---

## 0. 结论

**v1 的四个改动里：一条被重写、一条换数据源、一条换实现、一条降级。** 按优先级排序：

| 序 | 改动 | v1 判定 | 现在判定 |
|---|---|---|---|
| **1** | **段内滚动意图 + 短上下文注入**（不是把 steps 灌进提示） | 没有（v1/v2 都漏了） | **新增，两轮评审后机制重写** |
| 2 | 落盘 `progress`/`struggle` + 段内卡点判据 | 用 diff 重算 | **换数据源** |
| 3 | 夜间 Task 归并 | 新建 tasks 表 | **塞进已有 daily digest** |
| 4 | Decay | 给 facts 加列 | **facts 只改排序；wiki 才加字段** |
| 5 | 项目归属（git remote） | 排第一 | **推后/可选** |

如果只能做一条：**第 1 条**。它是唯一能覆盖"一两小时"跨度的改动；代价是本方案唯一新增的模型调用（段内每 5 分钟一次）。

---

## 1. 被推翻的四处断言（附证据）

| v1 说 | 实际 | 证据 |
|---|---|---|
| friction 要靠 `diffLines` / `firstErrorLine` 回看段内变化 | **模型每 60 秒已经在答 `progress` 和 `struggle`**，只是被丢弃 | 产出 `deepseek.ts:543`；`types.ts:370-371` 有字段；`appendObservation` 的 INSERT 只有 11 列，无这两列 `memory.ts:2479`；全仓无第二处引用 `progress` |
| 历史数据可用来回放验收 | **历史 OCR 与光标全文已被清空**，且 `evals/` 没有活动时序数据 | v2 迁移一次性 `UPDATE activity_log SET ocr_text=NULL, focus_text=NULL` `memory.ts:985`；`evals/` 只有 GUI grounding 与记忆检索 |
| `facts` 缺 confidence 列，要加 | **已有 `confidence` 和 `use_count`，只是没进排序** | 表定义 `memory.ts:712`；排序是 `pinned DESC, use_count DESC, updated_at DESC` `memory.ts:1122` |

另外 v1 的一个**方法性错误**：把"实时那一路缺上下文"误诊成"证据不全所以要夜里做"。夜里聚合补不出 B 层，因为源头数据里就没有连续性。

**评审还抓到一处更深的归因错位**：v2 把 B 层失败归因于 `:491` 那条规则，而 v2 自己**根本没改**那条规则。真正缺的是跨帧归纳通道的**调用时机**（`labelIntention` 只在段末跑），不是上下文不足。这是本方案唯一被完整推翻并重写的一条（见 §2 改动 1）。

**同时纠正评审的一处过头**：反方称"schema 只有 `activity` 一个字段"，不成立 —— `inspectionSchema` 里还有 `progress`、`struggle`、`confidence`、`evidence`、`ambient`（`deepseek.ts:67-76`）。这一点很关键：**B 层的结构化通道其实已经存在**，只是产出后被丢弃（`progress` 全仓无第二处引用）。所以改动 2 不是"新增基础设施"，是"接住已有的输出"。

---

## 2. 最终方案

### 改动 1（先做）：段内滚动意图，而不是灌 steps

**v2 的写法被评审推翻。** v2 说"把段起点 + 最近 3 步 + 上次 activity 写回视觉提示，activity 就会升到 B 层"。反方判决**不成立**，理由成立：

- `deepseek.ts:491`「只写截图里能看见的事实，不要猜」这条规则 v2 **根本没改**，只加上下文不可能突破它；
- `IntentionStep` 只有点时间戳、无步内时长（`intention.ts:11-28`）；60 秒一帧下"最近 3 步"≈3 分钟，**撑不起"一两小时"**；
- 更糟：`acc.steps[].activity` 本身就是单帧 A 层输出，**拿 A 喂 A**；
- 而且 `salience.ts:101` 把相似 ≥0.55 判为"同一件事"且 `stable=true` —— **复述旧句会被门控奖励**，没有机制区分"真延续"和"鹦鹉学舌"。

**正确的机制**：覆盖"一两小时"的信号只能来自**归纳**，不能来自堆叠。

1. **段内滚动意图**：段内每 5 步（约 5 分钟）跑一次轻量归纳，得到一句"目前看是在做什么"。复用 `labelIntention`（`deepseek.ts:875`）的提示形态，但改成"**目前**、允许未完成"而不是"这段做了什么"。这是唯一能横跨小时级跨度的信号。
2. **注入短上下文**：只把「滚动意图 + 上一句 activity」（合计 ≤80 字）注入 `inspectScreens`，不注入整段 steps —— 控制提示长度，也减少锚定。
3. **改 `:491` 为限定版**：允许沿用段内**已确认**的事实，禁止据旧段落推断新事实；保留 `:492` 前台屏限定与 `:495` 禁"一边……一边……"。
4. **放宽 `activity` 上限**：schema 是 `max(240)`（`deepseek.ts:70`），提示里却写 ≤60 汉字，改成 ≤120，让"还在改 auth 校验，测试又挂了"这种双句塞得下。
5. **防鹦鹉学舌（改 `salience.ts:101`）**：相似但 `progress` 不涨且 `struggle` 不降时，判 `stalled` 而不是 `stable`。**用 progress/struggle 区分"同一件事在推进"和"同一件事没动"**——这条同时解决门控奖励复述的问题。

**成本**：段内每 5 分钟一次归纳，一段 10–45 分钟 = 2–9 次extra 调用。这是本方案唯一增加的调用，也是我认为值得付的地方。

**判据**：人工标 20 段，看 `activity` 是否开始出现"在解决什么"而非"在用什么"。若滚动意图只是复述上一句，这条判失败并回退。

### 改动 2：落盘 `progress` / `struggle`，段内算卡点 —— **已落地 2026-11-24**

- `activity_log` 加两列 `progress`、`struggle`（缺省 `NULL`，不用 `0` 冒充"没进展"）；`appendObservation` 与 INSERT 各加一处。
- 判据在 [friction.ts](src/main/friction.ts)，纯函数、不查库、不调模型：
  - `stalled`：`progress` 连续 4 帧不涨且 `struggle ≥ 0.6`
  - `repeat-change`：同一句变化摘要 30 分钟内出现 ≥ 2 次
  - `thrash`：同一 `app|entity` 在 20 分钟内 A→B→A 反复进出
- `brain.ts` 维护 12 步内存窗口，**只在出现新信号时写一行 `[friction]` 日志**。
- **尚未做**：写进 `intentions.open_question`、进面板、按真实数据调阈值。

### 改动 3：夜间 Task 归并 —— **已落地 2026-11-24（实现方式改了）**

- **原计划**：复用 `generateDailyDigest` 多要一段 tasks JSON。
- **实际**：日结是给人读的 Markdown，硬塞 JSON 会让格式变脆；聚组本来就是"时间间隔 + 跨应用"的确定性判断，所以改成 [tasks.ts](src/main/tasks.ts) 纯函数，**不调模型、不加调用**。
- 规则：空档 > 25 分钟或拖过 3 小时就切开；组内取最具体的一句；一天最多 12 件。
- 存储：新表 `task_groups` + `intentions.task_key` 回写；夜里重跑幂等。
- 职责：**只负责 C（项目主线）**，不负责 B。
- **尚未做**：面板/IPC 呈现，以及跨天的"这件事还在继续"（现在按天重算，跨天会被切成两件）。

### 改动 4：Decay

- `facts`：**只改排序**，把 `confidence` 与 recency 合成分数，替换 `pinned/use_count/updated_at` 裸排序。
- `wiki_pages`：才真的需要加 `confidence` / `decay` / `last_reinforced_at`（现在只有 `last_dreamed_at`）。
- 降权不删除，保留历史可回溯。

### 改动 5（可选，推后）：项目归属

`extractEntity` 主动标题优先、丢弃目录（`intention.ts:121`）。要做 git remote 归属，必须**另存原始 `focus.doc`**，不动 entity 语义。C 层聚类用现有 `app + entity` 已够，故推后。

---

## 3. 顺序与验收

```text
先建验收夹具（目前没有活动时序数据，这是真正的工作量）
    ↓
改动 1（实时段上下文）—— 决定 B 层能否成立
    ↓
改动 2（progress/struggle + 段内卡点）
    ↓
改动 3（夜间归并，只做 C）
    ↓
改动 4（decay，影响所有检索，最后）
```

**验收**：先做一个能录活动时序的夹具（截图/OCR 不必留，但 `activity` / `change` / `entity` / 时间码要留），人工标 20–30 个段作基准。没有基线的改动不算完成。

---

## 4. 风险

| 风险 | 缓解 |
|---|---|
| 把段喂回提示造成锚定自我强化 | 只喂事实、不要求延续；`gateActivity` 的 0.55 去重仍生效；system 里明确"不得据旧段落推断新事实" |
| 提示变长挤压注意力 | `segmentToPrompt` 已只取最近 12 步；`ongoing` 再截到 3 步 |
| B 层判据难量化 | 先用"人工标 20 段 + 是否说出'在解决什么'而非'在用什么'"这种粗判 |

---

## 5. 明确不做

- 不改段边界规则（现有 8 分钟 / 45 分钟 / 实体变化 / 70 分钟硬上限，见 `intention.ts:48-52`）
- 不引进 ActivityWatch 的 watcher/bucket/heartbeat server（`activity_log` 已是那张表）
- 不抄 `chunk_events_by_key`（已 deprecated，且有 `events[-1]` 的 bug）
- 不做实时跨段聚类
- 不为"更清楚"提高采集频率（碎片化的是结构不是密度）

---

## 6. 借鉴来源（只留真正用到的）

| 来源 | 用在哪 |
|---|---|
| GUM `Proposition` + `REVISE_PROMPT` | 改动 3 的归并语义；改动 4 的 confidence/decay 双标度 |
| wakatime-cli `pkg/project/git.go` | 改动 5（已推后） |
| ActivityWatch `classify.py` | 改动 2 的规则引擎形态 |
| Coco `sensing` | 采样侧的分段与"增量记忆更新"写法 |
| screenpipe / ulogme | 不用（license / 场景不合） |
