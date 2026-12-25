# leader-orchestration 变更记录

版本快照保存在 `snapshots/<version>/`，元数据在同目录的 `meta.json`。公开包保留 `v3.0` 至 `v3.13` 与当前 `v4.0` 的完整快照（`SKILL.md`、`references/`、`scripts/`）；回滚时把目标版本快照里的文件复制回技能根目录。

## v4.0（当前）

父版本 v3.13｜模式 feedback

### 关键变更

- **能力探测与单 Agent 模式**：加载后先确认是否有 leader 专用工具、项目是否已注册；任一不满足就切到单 Agent 模式（直接用本会话工具或通用通道），不套编排流程、不“演 leader”。补回“本技能不授予身份或工具权限”。
- **硬约束 17 → 6 条**：控制面优先（L0 小任务 leader 可直接执行）、证据裁决、授权不扩大、先设停点、先简后繁、用证据改技能；其余降为默认做法。主文件 181 行 / 26,687 字节 → 174 行 / 17,933 字节；预算改为 ≤180 行 / 18,000 字节。
- **任务分级（L0/L1/L2）与唯一簿记矩阵**：L0 无簿记；L1 不建 `worklists/`、仅可选 `runs/<id>.md`、不记 metrics/不写 episode；L2 必须任务页，边界卡在多成员或高风险时必须（单 owner 低风险可免），职能索引在同一职能 2+ 活跃任务或需路由时建，运行台账、归档 episode、MEMORY 为可选，收尾记一行 `runs/metrics.jsonl`。当前规则文件统一采用“启用时/仅 L2”限定（历史版本与历史快照保留原口径）。worklist.md 222→114 行，templates.md 284→203 行，economy.md 224→113 行，members.md 116→89 行，recovery.md 82→70 行。
- **对齐按风险缩放**：取消“每次派发先问两个选项”的强制仪式；简单明确直接做，高风险、有歧义、变更或不可逆才停下来问；补回 L2 显式假设记录、事实优先级一行、R1 同侪复核 vs R2 独立 verifier 的区分、通用付费门禁“生成参考图/付费调用前先向 Boss 确认次数与预算”。
- **移除强制豆包摘要关**：改为可选适配器；leader 直接写清楚命令，摘要助手不可用或失真时直发原文，不阻塞派工与停止。
- **环境解耦与工具名修复**：economy / members 去掉供应商档位与即梦门禁细则，改为通用付费门禁；成员表与启动脚本标注为示例适配，公开版不写死本机路径；成本属性迁入结构化 `cost-policy.json`。members.md 恢复 `mcp__dshbridge__*` 完整工具名（裸 `send_message` / `list_agents` 是子代理树工具，不是信箱工具）。
- **成本口径结构化（Boss 指定）**：新增 `references/cost-policy.json`（schema 1）：`lookupOrder` 为 `members` → `resources` → `defaults.unlistedMembers`；`members` 中 `cursor`、`jimeng` 的 `tier=paid`（Cursor 为账号额度、`requiresBudgetConfirmationEachCall=false`；即梦为按次扣费/扣积分、`requiresBudgetConfirmationEachCall=true`、`budgetGateRef` 指向 economy.md 第 6.2 节）；`resources` 中 `deepseek-api` 的 `tier=metered`；`defaults.unlistedMembers=free`、`defaults.deepseekApi=metered`、`defaults.paidMemberWithoutUsage` 为“Boss 仅指定为付费但未说明使用方式”的保守默认（`billing=per_use_credits`、`requiresBudgetConfirmationEachCall=true`、`budgetGateRef` 指向第 6.2 节）；`tiers.*.requiresTierDeclarationEachCall=false`；`owner=Boss`、`source` 说明成本属性无需每次指定、即梦每次付费调用前仍按第 6.2 节确认次数与预算。`SKILL.md` §5/§10/§11、`economy.md`、`members.md` 均指向该文件为唯一权威注册表；`validate-skill.ps1` 做闭包校验：根节点必须为 JSON 对象（拒绝 null/空/空白/数组/标量）、owner/source/lookupOrder、defaults 精确小写、paidMemberWithoutUsage、tiers 三档及布尔标记（大小写敏感，拒绝未知档位）、members/resources 非空、id 规范小写且跨区唯一、tier 属于 tiers、billing 枚举（大小写敏感）、aliases 字符串数组且与 ID 跨条目唯一（大小写不敏感）、requiresBudgetConfirmationEachCall 布尔与 budgetGateRef（成员与资源均校验）、顶层键/defaults 键/条目键/嵌套键均区分大小写（未知或大小写不正确的键报错）、cursor/jimeng/deepseek-api 的 tier 与 billing 及预算标记；`validate-repo.mjs` 必填清单加入该文件。Boss 新增付费成员时告知 leader 一次，由 leader 直接写入该文件后长期沿用（不再允许只写项目 `LEADER.md`/边界卡）；未说明使用方式时按保守默认，不猜成账号额度/订阅/免费。
- **结果度量闭环**：`runs/metrics.jsonl` 定义完整 schema（含 `blocked` / `stallStop` 与一致性约束）；新增 `scripts/check-metrics.ps1`（JSONL/字段/一致性校验）与 `scripts/summarize-metrics.ps1`（一次通过率、平均返工、阻塞/stall 率、失败归因、成本）；`validate-repo.mjs` 解析全部 JSONL 并校验 metrics 字段；`check-worklist.ps1` 调用 check-metrics；examples 改为已收尾的自洽示例（归档快照 + `runs/T-001-DOCS.md` + 首轮 1 项返修后通过的 metrics）。maintenance.md 增加“只加不减不许发”与“连续两个周期无收益即删除或降级”。
- **校验器按需化**：`check-worklist.ps1` 无 `worklists/` 直接 PASS（L0/L1）；单活跃任务页无索引仅警告；缺边界卡仅警告；`已做改动` 恢复为活跃任务页必填，`维护` 为软提醒；新增归档快照、`runs/*.md`、`worklists/README.md` 预算校验；`budgets.json` 增 `runLedger`（80 行/6KB）与 `worklistReadme`（30 行/2KB）；索引链接改为按索引目录解析 Markdown 链接目标后与任务页完整路径比较。`check-metrics.ps1` 严格类型校验（先判 `-is [string]`）；`summarize-metrics.ps1` 入口先调用 check-metrics。`new-version.ps1` 修复 `-Force` 可达性（排除目标自身选父版本）。CI 增加 metrics 校验/汇总步骤，`test-skill-tools.ps1` 增加 metrics 类型/汇总/按需校验/索引/Force 负向用例，以及 cost-policy null 根、id/别名冲突与未知档位被拒回归用例。
- **本机用户级副本**：`scripts/start-member.ps1` 升级为支持 `-QoderExe` / `-OpenCodeExe` / `-OpenCodeCliDir` / `-MailboxPath` 与环境变量覆盖，并保留本地默认路径；`references/members.md` 同步说明本地默认与覆盖方式；保留 Toonflow/即梦本地路径差异；未提交、未推送。
- **实证状态**：v4.0 的分级、风险缩放、可选摘要、结果度量规则目前是**待验证假设**，尚无真实模型对照试跑。计划验证场景（5 个）：无 leader 工具、L1 单 owner、L2 多成员、摘要助手不可用、指标记录；上线后按 metrics 汇总决定规则去留。

### 验证

- 公开源与用户级副本的 `scripts/validate-skill.ps1` 均通过；公开源 `check-worklist.ps1 -Root examples`、`check-metrics.ps1`、`summarize-metrics.ps1`、`scripts/test-skill-tools.ps1`、`node scripts/validate-repo.mjs`、`node scripts/check-public-safe.mjs` 均通过；v4.0 快照与根目录一致。独立审查子代理复审记录见交付说明。

## v3.13

父版本 v3.12｜模式 feedback

### 关键变更

- **worklist 重写为项目记忆系统**（按人类记忆类比分层）：工作记忆（边界卡、活跃索引、任务页）→ 收尾写情景 episode（importance 1–5、tags、证据、晋升）→ importance ≥4 晋升语义记忆 `worklists/MEMORY.md`（M-xxx、active / superseded）→ 低重要性季度折叠；原始证据不删；按任务 ID / 关键词 / 标签检索，不预加载。
- **新增 `worklists/MEMORY.md`**（≤50 行 / 4KB）与 `importance` 评分（5：安全/权限/支付/数据删除/不可逆/重大事故；4：接口/架构/契约变化、跨任务依赖、可复用解法、严重返工根因；3：可复用；1–2：例行）。仅 ≥4 留完整快照；≤3 只留 episode 行 + 证据指针；被取代只改状态不改正文。
- **模板与预算同步**：templates.md 新增 4.1 语义记忆模板、任务页加「相关记忆」、归档 episode 模板；context-and-budget.md 文件表加入 MEMORY.md；budgets.json 新增 `project.memory`（50 行 / 4KB）；examples 加 MEMORY.md 与相关记忆示例。
- **校验增强**：check-worklist.ps1 校验 MEMORY 预算、活跃任务页不得为已完成/已通过/已取消/已终止/已归档状态；不再把 MEMORY.md 当职能索引；validate-skill.ps1 同步校验 memory 预算文档。
- SKILL.md 新增硬约束 17（记忆分层）、§7.1 加记忆分层条、§9/§11 指向收尾与记忆分层；主文件 181 行 / 26,687 字节（v3.12: 179 行 / 25,676 字节）。

### 验证

- `scripts/validate-skill.ps1`、`scripts/check-worklist.ps1 -Root examples`、`scripts/test-skill-tools.ps1`、`node scripts/validate-repo.mjs`、`node scripts/check-public-safe.mjs` 全部通过；`v3.13` 快照与根目录一致。

## v3.12

父版本 v3.11｜模式 feedback

### 关键变更

- **纠正成本口径（Boss 指定）**：付费成员仅 **Cursor、即梦**；其他成员**默认免费**；**DeepSeek API**（leader 与 leader 派出的 DSH worker / `deepseek-harness`）是宝贵但可用的计量资源。移除“leader 的 token 最宝贵”“付费/免费不可观测”等表述。
- **新增 leader 注意力纪律与派活辨析**：economy.md 重写为“成本分层、注意力与调度”——成本分层表（付费 / DeepSeek 宝贵计量 / 默认免费）、注意力预算（活跃线程默认 1–2 条、批量、异常才升级）、DeepSeek API 与 leader 注意力纪律、6.4 派活辨析（准确 / 速度 / 经济性取舍、三者来源、反例）。
- SKILL.md 硬约束 16 改为“成本分层：先保准确，再平衡速度与经济性”；§0 导航与 §5 预算指针同步；members.md 成本口径同步。
- 主文件 179 行 / 25,676 字节（v3.11: 179 行 / 25,620 字节）；economy.md 224 行 / 21,632 字节。

### 验证

- `scripts/validate-skill.ps1`、`scripts/check-worklist.ps1 -Root examples`、`scripts/test-skill-tools.ps1`、`node scripts/validate-repo.mjs`、`node scripts/check-public-safe.mjs` 全部通过；`v3.12` 快照与根目录一致。

## v3.11

父版本 v3.10｜模式 feedback

### 关键变更

- **成员经济预算集中到单一来源 [references/economy.md](references/economy.md)**：合并散落在 SKILL.md、context-and-budget.md、members.md、scheduling.md 的成本/预算/档位/门禁规则；确立原则“准确性优先，再选最经济；leader 的 token 最宝贵；付费/免费不可观测；不臆造数字”；成本模型、四类上限、leader token 纪律、会话经济、成员预算总表、验证经济学、停点、场景默认与自检统一在一处。
- **Cursor 与即梦纳入**：Cursor 推理等级/上下文档位（原 context-and-budget.md 第 5 节）与即梦门禁（原 members.md「即梦参考图门禁」）移入 economy.md 第 6.2 / 6.3 节；成员表与各处只留指针。
- **删除 `references/scheduling.md`**（内容并入 economy.md）；context-and-budget.md 改为只负责上下文窗口与文件卫生（原第 3/4/5 节移出，第 6 节顺延为第 3 节）；members.md 的即梦门禁改为指针；recovery.md、maintenance.md、validate-repo 必填清单同步。
- 主文件 179 行 / 25,620 字节（v3.10: 180 行 / 25,521 字节）；硬约束 16 改为“经济预算单一来源：先保准确，再选最经济”。

### 验证

- `scripts/validate-skill.ps1`、`scripts/check-worklist.ps1 -Root examples`、`scripts/test-skill-tools.ps1`、`node scripts/validate-repo.mjs`、`node scripts/check-public-safe.mjs` 全部通过；`v3.11` 快照与根目录一致。

## v3.10

父版本 v3.9｜模式 feedback

### 关键变更

- **新增 [references/economy.md](references/economy.md)（调度经济学；v3.10 时名为 scheduling.md，v3.11 起并入并改名）**：把“准确性优先下的 token 最优”落成可执行规则——成本模型、一个任务一个会话（任务内续聊、任务间新开）、`ask_acp` 一次性 vs `ask_dsh` 的 `session_id` / `cursor_code` 的 `continueSession`、通道差异表、不频繁轮询/不取 thoughts、任务粒度、模型档位、验证经济学、停点、按场景默认调度与派工前自检。
- **按 Anthropic Agent Skills 规范重构**：§0 改为“需要时读什么”的渐进披露导航表；新增硬约束 16（按任务定会话、先算 token 再调度）；§7.2/§8/§9/§11 去掉与 references 重复的细则，改为最短规则 + 指针；§13 技能维护细则移入 [references/maintenance.md](references/maintenance.md)；members.md 新增 `ask_dsh` 行；recovery.md 增加可续聊通道处置；超过 100 行的 references 补目录。
- **预算收紧**：`scripts/budgets.json` 主文件上限改为 ≤185 行 / 27,000 字节；主文件 180 行 / 25,521 字节（v3.9: 183 行 / 27,436 字节）。
- `scripts/validate-repo.mjs` 必填清单加入 `references/economy.md`（v3.10 时为 scheduling.md）与 `references/maintenance.md`。

### 验证

- `scripts/validate-skill.ps1`、`scripts/check-worklist.ps1 -Root examples`、`scripts/test-skill-tools.ps1`、`node scripts/validate-repo.mjs`、`node scripts/check-public-safe.mjs` 全部通过；`v3.10` 快照与根目录一致。

## v3.9

父版本 v3.8｜模式 feedback

### 关键变更

- **参考 Anthropic《Equipping agents with Agent Skills》与 Agent Skills 写作规范**：description 开头增加「多 Agent 编排」触发词；正文顶部新增一行默认流程；§7.1 工作清单细则压缩为 4 条并指向 `worklist.md`；§4.6 任务页维护方式改指 `worklist.md` 第 9 节。
- 主文件 183 行 / 27,436 字节（v3.8: 182 行 / 28,258 字节）。

### 验证

- `scripts/validate-skill.ps1`、`scripts/check-worklist.ps1 -Root examples`、`scripts/test-skill-tools.ps1`、`node scripts/validate-repo.mjs`、`node scripts/check-public-safe.mjs` 全部通过；`v3.9` 快照与根目录一致。

## v3.8

父版本 v3.7｜模式 feedback

### 关键变更

- **重写 frontmatter description**：参考 Agent Skills 描述规范（第三人称、先说何时使用、保留触发关键词、压缩内部机制），从约 190 字压到约 115 字。以「当需要以 leader 角色协调多个 Agent…时使用」开头，删去摘要关、即梦门禁、分页清单等加载后才需要的内部细节；成员名单只留示例。
- 主文件 182 行 / 28,258 字节，仍在 195 行 / 30,000 字节预算内。

### 验证

- `scripts/validate-skill.ps1`、`scripts/check-worklist.ps1 -Root examples`、`scripts/test-skill-tools.ps1`、`node scripts/validate-repo.mjs`、`node scripts/check-public-safe.mjs` 全部通过；`v3.8` 快照与根目录一致。

## v3.7

父版本 v3.6｜模式 feedback

### 关键变更

- **新增优化成本门禁**：每次技能/文字优化先评估 token 消耗，并向 Boss 询问是否需要第二步对照试跑；不需要就直接进入第三步压缩（去重、删检查表/重复段、细节移入 references），不得自行大量试跑；需要时按 §13.7 小样本验证。
- 主文件 §13 技能维护新增第 3 条，原 3–7 顺延为 4–8；第 7 条小样本验证改为「经 Boss 确认需要试跑时」条件触发。

### 验证

- `scripts/validate-skill.ps1`、`scripts/check-worklist.ps1 -Root examples`、`scripts/test-skill-tools.ps1`、`node scripts/validate-repo.mjs`、`node scripts/check-public-safe.mjs` 全部通过；`v3.7` 快照与根目录一致。

## v3.6

父版本 v3.5｜模式 feedback

### 关键变更

- **第二步（实证）**：多 Agent 有/无对照试跑 token 成本高，按 Boss 指示直接进入第三步；未新增实证，行为规则仍按 §1.14 / §13.2 标为待验证假设。
- **第三步（压缩）**：删除 §13 快速检查表（复述 §1–§10）；删除 §4、§8 中重复的状态不一致条目；把即梦门禁、文字准则、状态不一致、文件治理、与其他 skill 关系、使用方法压缩为指针/短句。
- 主文件 207→182 行、31,614→27,965 字节（约 -11.5%）；原 §14/§15 顺延为 §13/§14，§ 引用同步。
- `scripts/budgets.json` 主文件上限收紧为 ≤195 行 / 30,000 字节。

### 验证

- `scripts/validate-skill.ps1`、`scripts/check-worklist.ps1 -Root examples`、`scripts/test-skill-tools.ps1`、`node scripts/validate-repo.mjs`、`node scripts/check-public-safe.mjs` 全部通过；`v3.6` 快照与根目录一致。

## v3.5

父版本 v3.4｜模式 feedback

### 关键变更

- **确定性治理（自查第 1 步）**：CI 新增 `check-worklist.ps1 -Root examples`；工作清单预算改由 `scripts/budgets.json` 单一来源，`check-worklist.ps1` 读取它。
- `validate-skill.ps1` 增加主文件预算（≤215 行 / 32KB，见 `budgets.json`）、`context-and-budget.md` 预算表与配置同步校验、`meta.json` parent_version 顺序校验。
- 新增 `scripts/new-version.ps1`：生成新快照与 `meta.json`，并更新 README 徽章与 `validate-repo.mjs` 必填清单。
- `validate-repo.mjs` 增加版本一致性 lint：README 徽章、CHANGELOG 当前标题、必填清单、最新快照必须一致。
- 新增 `scripts/test-skill-tools.ps1`：5 组负向测试覆盖主文件超限、预算文档漂移、`check-worklist.ps1` 读取 `budgets.json`、README 徽章漂移、`new-version.ps1` 生成与指针更新；已接入 CI。
- 主文件 §7.1 边界卡预算补 `/2KB`；§14 技能维护改指向 `new-version.ps1` 与预算校验；`context-and-budget.md` 标注预算单一来源。

### 验证

- `scripts/validate-skill.ps1`、`scripts/check-worklist.ps1 -Root examples`、`scripts/test-skill-tools.ps1`、`node scripts/validate-repo.mjs`、`node scripts/check-public-safe.mjs` 全部通过；`v3.5` 快照与根目录一致。

## v3.4

父版本 v3.3｜模式 feedback

### 关键变更

- **新增「项目与记录不一致先问 Boss」门禁**：项目实际状态（文件、git 分支/工作树、产物）与 Agent 记录（任务页、台账、边界卡、索引、交接）不一致时，先暂停受影响工作、向 Boss 展示差异，并用 `ask_user_question` 问清是「按当前项目状态增量开发」还是「回退到记录状态后再开发」；Boss 确认前不得修改、不得回退或覆盖，不得盲目回退。
- 主文件 §1 新增硬约束 15，§3 新增变更控制第 6 条，§4 新增开工核对第 7 条，§8 新增监控条目，§13 新增检查项 12；`recovery.md`、`worklist.md`、`templates.md` 同步异常处置、冲突裁决与边界卡模板。

### 验证

- `scripts/validate-skill.ps1`：frontmatter、相对链接、§ 引用、`v3.4` 快照一致性。
- 本轮为 Boss 给定准则入库，尚无对照试跑。

## v3.3

父版本 v3.2｜模式 feedback

### 关键变更

- **新增「可执行优先，文字要实证」准则**：编写任何面向 Agent 的非结构化文本（`AGENTS.md`、skills、cursor rules、架构/规格说明类 markdown）前，先尽可能用可执行代码、类型、lint 规则、测试或校验脚本替代；替代不了才写文字，并用实证（对照试跑/消融、真实失败样本）说明哪些文字值得占用上下文窗口。无实证的猜测只标假设，不写成硬规则。
- 主文件 §1 新增硬约束 14，§13 新增检查项 11，§14 技能维护新增第 2 条并顺延；`context-and-budget.md` 新增第 6 节给出执行顺序与证据口径。

### 验证

- `scripts/validate-skill.ps1`：frontmatter、相对链接、§ 引用、`v3.3` 快照一致性。
- 本轮为 Boss 给定准则入库，尚无对照试跑；文字本身的上下文收益待后续按该准则验证。

## v3.2

父版本 v3.1｜模式 feedback

### 关键变更

- **表达修正：先保证准确，再保证经济性。** 即梦门禁改为先确认目标、验收、参考图/提示词足以准确满足要求，再在可行方案中选更经济的方式；不能为省钱牺牲准确性。
- 主文件硬约束/§4/§13、`members.md`、`context-and-budget.md` 与即梦接入说明同步措辞；流程、Boss 二选一、参考图确认、豆包生成和成本控制不变。

### 验证

- `scripts/validate-skill.ps1`：frontmatter、相对链接、§ 引用、`v3.2` 快照一致性。

## v3.1

父版本 v3.0｜模式 feedback

### 关键变更

- **即梦参考图与费用门禁**：使用即梦网页 Agent 前，leader 先用 `ask_user_question` 问 Boss `1. 有参考图` / `2. 无参考图`；有图→Boss 提供并确认无误后再开工；无图→纯文字优先，确需参考图才让豆包生成用于参考。
- **成本控制**：真实发送按页面实际扣费；先用 `--attach-only` 验证参考图附加，不提交提示词；设发送次数/预算上限，同一失败不反复重试，到限即停并回报 Boss。
- **落盘与核对**：任务页记录 Boss 选择、参考图来源与张数、确认状态、模式（纯文字/文字+参考图）、发送次数/预算、未验证项；缺 Boss 选择或 Boss 提供图未确认不得启动即梦。主文件 §4/§13、`members.md`、`context-and-budget.md` 同步。

### 升级提示

- 从 v3.0 升级：无需迁移文件；在现有流程中执行即梦参考图门禁与只附加验证。

### 验证

- `scripts/validate-skill.ps1`：frontmatter、相对链接、§ 引用、`v3.1` 快照一致性。
- 规则检查覆盖：有参考图需 Boss 确认、无参考图纯文字优先、确需图时豆包生成、缺确认阻断、发送次数/预算到限停止。

## v3.0

父版本 v2.2｜模式 research

### 关键变更

- **分页式工作清单**：每个职能一份逻辑清单 = 职能索引 `worklists/<function>.md` + 任务页 `worklists/<function>/<T-id>.md` + 季度冷归档 `worklists/<function>/archive/<YYYY-QN>/`；索引 ≤60 行/4KB、任务页 ≤40 行/3KB、归档 ≤100 行/8KB。
- **项目边界卡**：新增 `worklists/BOUNDARIES.md`（≤30 行），固定 B-1 目标/非目标、B-2 授权与红线、B-3 写域/共享资源、B-4 验收底线、B-5 变更规则；所有成员开工必读，仅 leader 维护。
- **任务页 = 任务包 + 工作清单块**：契约与当前状态快照合一，一页一写者；旧细节压成证据指针，不再累积流水账。
- **只读相关内容协议**：成员默认只读边界卡、自己的任务页与依赖页被指向的 `## 交接`/`## 当前状态` 段；跳过无关索引、任务页、归档与日志。
- **可增长文件治理**：为工作清单、`AGENTS.md`/`LEADER.md`/`SLOTS.md`、`runs/<task-id>.md`、证据/日志、交接/回报设默认预算与分页归档规则。
- **领导与审查能力**：新增 `references/leadership-and-review.md`，覆盖 commander's intent、授权、教练、决策、风险、复盘，以及 R0/R1/R2 风险分级、独立 verifier、多视角审查、blocker/major/minor/nit 发现分级与复审闭环。
- **模板与恢复更新**：`templates.md`、`recovery.md`、`members.md`、`context-and-budget.md` 同步新模型（边界卡、任务页超限、摘要降级、审查争议等）。
- **校验脚本**：新增 `scripts/validate-skill.ps1`（frontmatter、相对链接、§ 引用、meta.json、快照一致性）与 `scripts/check-worklist.ps1`（边界卡、索引、任务页、归档的必填项与预算）。
- **开源整理**：移除个人路径、账号与内部流水，`scripts/start-member.ps1` 改为可配置路径；保留控制协议与可复用规则。

### 升级提示

- 从 v2.2 升级：先建 `worklists/BOUNDARIES.md`，再按 `references/worklist.md` 的「存量迁移」把旧的职能单文件清单拆成索引 + 任务页 + 季度归档；只压缩，不丢关键事实与证据指针。

### 验证

- 在技能目录运行 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\validate-skill.ps1`：通过 frontmatter、相对链接、§ 引用与 v3.0 快照一致性校验。
- `scripts/check-worklist.ps1` 只做结构/预算校验，不判断内容质量；真实多 Agent 场景的规则效果需在使用中验证。
