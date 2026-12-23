# leader-orchestration 变更记录

版本快照保存在 `snapshots/<version>/`，元数据在同目录的 `meta.json`。公开包保留 `v3.0`、`v3.1`、`v3.2`、`v3.3`、`v3.4`、`v3.5`、`v3.6`、`v3.7`、`v3.8` 与当前 `v3.9` 的完整快照（`SKILL.md`、`references/`、`scripts/`）；回滚时把目标版本快照里的文件复制回技能根目录。

## v3.9（当前）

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
