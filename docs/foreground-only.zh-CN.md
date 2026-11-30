# 前台归因：为什么「只认前台窗口」（2026-11-25）

> 触发案例：用户在知识库里连续工作了二十多分钟，屏幕另一处开着 Word 的《硕士生教学社会实践登记表》，「实践内容」栏是空的。DeskMate 弹了一句「专注 25 分钟了，实践内容那栏还没动笔？」。
>
> 25 分钟是真的，「实践内容」也是真的，但两者不是同一件事。这是一次**跨应用串味**，不是模型能力问题。

## 1. 串味是怎么发生的

DeskMate 一次扫描的输入有四个来源，以前四个都混在一起：

| 输入 | 以前 | 问题 |
|---|---|---|
| 截图 | 前台屏整屏 + 副屏整屏 | 同屏背景的 Word 也在画面里 |
| OCR | 所有截图的文本拼成一段 | Word 的「实践内容」进了同一段文本 |
| 视觉输出 | `activity` / `headline` / `evidence` / `ambient` | 模型把背景窗口写进 `activity` / `evidence` |
| 提醒提示词 | 整份 `DemoState` JSON | `evidence`、`ambient` 全部进模型，没有“这是背景”的边界 |

于是那句提醒的推理链是：`专注 25 分钟（知识库）+ evidence 里有“实践内容栏为空”（Word）= 提醒填实践内容`。每一步都“有据”，合起来是错的。

## 2. 四层修复

### 2.1 输入端：裁到前台窗口

`perception.ts` 的 `captureForegroundScene()`：

- 第 1 张 = 前台显示器截图按 `active.bounds` 裁出的窗口矩形；
- 裁切失败（窗口最小化/坐标越界）才退回窗口源截图，仍然只含这个窗口；
- 前台显示器**不再整屏截图**，同屏背景窗口在输入端就没有素材；
- 副屏仍然拍，但 `app` 标成「环境」，只作背景。

裁剪比例用 `display.bounds`（DIP）与缩略图宽度换算，兼容 Retina 和副屏原点偏移。

### 2.2 视觉提示词：给背景起名字，并明令排除

`deepseek.ts` 的 `inspectScreens` 新增 `<background>` 名单：

```
<background note="同时开着、但不是前台；不是用户在做的事，不能写进 activity/headline/evidence">
- Microsoft Word「硕士生教学社会实践登记表.docx」
</background>
```

同时明确：`activity` 只能来自第 1 张（已裁到前台窗口）；副屏只在支撑前台任务时进 `evidence`，其余进 `ambient`。

### 2.3 代码闸：点名串味的句子直接剔除

`grounding.ts` 是纯函数，不调模型：

- `inspectionMatchesForeground()`：模型自报应用 ≠ 前台应用 → 整帧 `activity`/`headline` 作废；
- `stripForeignAppMentions()`：`activity`/`headline` 里点名提到非前台应用的**句子**删掉，保留同段里前台工作的部分；
- 英文别名按词边界匹配（`word` 不会命中 `wordpress`）；同一应用的不同写法（`Microsoft Word` vs `Word`）不误删；
- 活动整段被剔空时，`headline` 一起清掉，按“本帧没看清”处理。

它只处理“点名”的硬串味；不点名的内容靠 2.1 和 2.2 挡住。

### 2.4 提醒提示词：不再 dump 整份 state

`persona.ts` 的 `buildProactiveUserPrompt()` 只给：

```
<foreground> 应用 / 窗口 / 正在做 / 一句话 / 专注分钟 / 测试 </foreground>
<background note="不是用户在做的事"> ... </background>
<evidence note="只来自前台窗口"> ... </evidence>
```

`环境:` 开头的证据在提示词里被过滤；系统提示词增加一条硬规则：**提醒里提到的应用/文件/栏位必须能在前台应用里看到，做不到就 `say=false`**。

## 3. 专注分钟也按前台任务算

`focus.ts` 把计时单位从“扫描间隔”改成“前台任务身份” `app|entity`：

- 换应用、或同一个应用里换文件 → 归零；
- 空闲 ≥5 分钟、或两次扫描断档 >10 分钟 → 归零；
- 里程碑事件带上前台任务：`连续专注 25 分钟，当前前台任务只有「Obsidian（Phone Use Agent）」`。

代价是瞄一眼别的应用也会清零。这是有意的取舍：**宁可少报一次里程碑，也不要把两件事算成一件。**

## 4. 怎么验证

```bash
node --experimental-strip-types --no-warnings --test scripts/test-grounding.mjs scripts/test-focus.mjs
```

覆盖：别名/词边界、标题去后缀、按句剔除、同应用不误删、整段清空、自报应用不一致、专注换任务归零、提醒提示词含 `<background>` 且过滤 `环境:` 证据。

## 5. 已知边界

- **应用名匹配是启发式**。背景应用如果只被描述内容、不被点名（“那栏还空着”），代码闸抓不到；依赖截图裁切 + `<background>` 约束。
- **标题别名可能误伤**。前台在写一篇提到背景文档名的笔记时，该句会被当成串味删掉。宁可少说。
- **副屏仍是环境**。副屏上的终端/日志可以作为 `evidence` 支撑前台任务，但永远不进 `activity`。
