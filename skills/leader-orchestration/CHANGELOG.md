# leader-orchestration 变更记录

版本快照保存在 `snapshots/<version>/`，元数据在同目录的 `meta.json`。公开包保留 `v3.0`、`v3.1` 与当前 `v3.2` 的完整快照（`SKILL.md`、`references/`、`scripts/`）；回滚时把目标版本快照里的文件复制回技能根目录。

## v3.2（当前）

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
