<div align="center">

# leader-orchestration

**让多个 Agent 成为一支可验收的队伍。**

一份可执行的控制协议，加一组可运行的通信桥：把 DeepSeek Harness 与豆包、Cursor、Marvis、WorkBuddy 接起来，并为 OpenCode、Qoder CN 提供 MCP 接入与双向信箱。

[![Platform: Windows](https://img.shields.io/badge/platform-Windows-0078D4)](#边界)
[![Node >= 20](https://img.shields.io/badge/node-%3E%3D20-339933)](#最短上手)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Skill v4.0](https://img.shields.io/badge/skill-v4.0-8b5cf6)](skills/leader-orchestration/SKILL.md)

</div>

多个 Agent 会写代码，但不会自动协作。多开几个窗口，最后还是要人来回搬上下文、催进度、核对谁真的改了文件。`leader-orchestration` 把协作规则和通信工具放在一起：**先探测能力、按任务分级；L0 小任务 leader 可直接执行，复杂任务才启用边界卡、任务页和项目记忆；其余工作交给成员，leader 负责控制、纠偏和验收。**

## 让 Agent 快速安装

把下面这段话发给能操作本机的 Agent：

> 把 `https://github.com/LeXiang-Peng/leader-orchestration` 里的 `skills/leader-orchestration/` 安装到当前 DSH 用户级技能目录（通常是 `%USERPROFILE%\.agents\skills\leader-orchestration`），然后运行 `scripts/validate-skill.ps1`，确认 PASS 后告诉我实际版本和路径。

或直接执行（Windows PowerShell）：

```powershell
$src = Join-Path $env:TEMP ('leader-orchestration-' + [guid]::NewGuid().ToString('N'))
git clone --depth 1 https://github.com/LeXiang-Peng/leader-orchestration.git $src
Copy-Item "$src\skills\leader-orchestration" "$env:USERPROFILE\.agents\skills\leader-orchestration" -Recurse -Force
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.agents\skills\leader-orchestration\scripts\validate-skill.ps1"
```

其他 Agent 只需把仓库中的 `skills/leader-orchestration/` 目录复制到 `~/.agents/skills/leader-orchestration`，不需要 npm 安装。

## 核心特性

- **先探测，再决定模式** — 加载后先确认是否有 leader 专用工具、项目是否已注册；不满足就切到单 Agent 模式，不套编排流程、不“演 leader”。
- **六条硬原则，其余是默认做法** — 控制面优先（L0 小任务 leader 可直接执行）、证据裁决、授权不扩大、先设停点、先简后繁、用证据改技能；其他规则可按现场裁量。
- **按任务分级，簿记按需启用** — L0 直接执行零簿记；L1 单 owner 只留可选台账；L2（多成员/高风险/需交接/长周期）才用任务页，边界卡、索引、台账与记忆按触发条件启用。不为流程而流程。
- **对齐按风险缩放** — 简单明确的任务复述后直接开工；高风险、有歧义、改范围/权限/预算或不可逆时才停下来问。
- **证据验收 + 结果度量** — 打开实际产物，按风险做独立复核；每个 L2 任务记一行 `runs/metrics.jsonl`（返工轮数、一次通过、独立验证、阻塞/停转、失败归因），由 `check-metrics.ps1` / `summarize-metrics.ps1` 校验与汇总，用数据决定规则去留，而不是只看格式校验。
- **环境适配可选可替换** — 摘要/代拟助手、付费生成工具、成员名单与启动脚本都是可插拔示例，不是核心流程的硬依赖。
- **成本口径结构化** — [`references/cost-policy.json`](skills/leader-orchestration/references/cost-policy.json) 记录 Boss 指定的付费成员、计量资源与默认免费口径（查表顺序 `members` → `resources` → `defaults.unlistedMembers`）；leader 每次派工读取，无需重复指定，Boss 变更时改文件即可。
- **多 Agent 通信桥** — ACP、MCP、CDP 三条主路径，另有 CLI headless 传输；覆盖 Cursor、OpenCode、Qoder CN、豆包、Marvis、WorkBuddy、DSH 自身，以及即梦网页 Agent 的实验脚本。
- **可自适配** — 提供从能力探测到测试发布的 [`bridge-authoring`](docs/bridge-authoring.md) 流程。

## 最短上手

1. **加载技能**：按上文「让 Agent 快速安装」放入用户级 skills 目录，然后新开一个会话或刷新页面。
2. **接通一个 Agent**：从 [`docs/compatibility.md`](docs/compatibility.md) 选一条最短通道。Qoder CN / OpenCode 走 [`dsh-bridge-mcp`](bridges/dsh-bridge-mcp/README.md)；Cursor 走 ACP 或 `cursor_code`；豆包 / Marvis / WorkBuddy 从 `bridges/` 安装对应本地插件。
3. **跑第一轮**：在 DSH 里说：

   ```text
   加载 leader-orchestration 技能，作为 leader 执行：
   目标：<可观察结果>
   验收：<可检查条件>
   预算：<时间与返工上限>
   复杂或有歧义先复述并让我确认；简单明确就直接做。
   ```

技能会先做能力探测：没有 leader 专用工具或项目未注册时，直接按单 Agent 模式执行，不套流程。进入编排后按任务分级：L0/L1 不建 `worklists/`；只有 L2（多成员/高风险/需交接/长周期）才建任务页，边界卡、索引、台账、归档与记忆按触发条件启用；收尾时按规则收尾任务页，仅 L2 且启用归档/记忆才按重要性写 episode、决定是否晋升 `MEMORY.md`，未启用则跳过。可以从 [`examples/worklists/`](examples/README.md) 复制一份最小示例。

> 桌面桥需要本机安装并登录对应 Agent；本仓库不提供账号、额度或绕过服务条款的能力。ACP 与 MCP 桥的配置都在各 Agent 文档里，先确认工具出现，再派第一张卡。

## 实际效果

桥的集成测试（Windows，Node 24；全部使用假 ACP，不联网、不消耗额度）：

```text
$ cd bridges/dsh-bridge-mcp && npm test
PASS  mailbox unit: send, inbox, reply, wait, errors
PASS  mailbox unit: stale lock recovery and concurrent writers
PASS  mcp: initialize, tools/list, ping, protocol errors
PASS  mcp: ask_dsh wait=true, config options, session continuation
PASS  mcp: ask_dsh async job, polling, timeout, busy, cancel
PASS  mcp: permission auto-approve and reject
PASS  mcp: prompt failure and worker crash recovery
PASS  mcp: idle worker shutdown, list_dsh_sessions, resume after shutdown
PASS  mcp: mailbox messaging between qoder and dsh instances

All 9 tests passed
```

公开源的实际校验输出（数字随仓库增长）：

```text
$ node scripts/validate-repo.mjs
PASS: 75 required files, 162 markdown files, 40 JSON files, 1 JSONL files checked

$ node scripts/check-public-safe.mjs
PASS: privacy scan clean (317 public text files checked)

$ powershell -NoProfile -ExecutionPolicy Bypass -File skills\leader-orchestration\scripts\validate-skill.ps1
PASS: frontmatter, links, section refs, snapshot consistency

$ powershell -NoProfile -ExecutionPolicy Bypass -File skills\leader-orchestration\scripts\check-worklist.ps1 -Root examples
PASS: 0 warning(s)

$ powershell -NoProfile -ExecutionPolicy Bypass -File skills\leader-orchestration\scripts\check-metrics.ps1 -Path examples\runs\metrics.jsonl
PASS: 1 metrics row(s) valid

$ powershell -NoProfile -ExecutionPolicy Bypass -File skills\leader-orchestration\scripts\summarize-metrics.ps1 -Path examples\runs\metrics.jsonl
Metrics summary: examples\runs\metrics.jsonl
  tasks                : 1
  firstPassRate        : 0.0% (0/1)
  avgReworkRounds      : 1.00
```

项目发布前已做敏感信息处理。

leader 交付时的口吻不是“我派了”，而是（示意）：

```text
T-001 验收：通过
证据：<PROJECT_ROOT>/docs/install/README.md；validate-repo PASS；独立复核记录
未验证：目标系统上的干净机安装（需要在发布前补跑）
```

## 仓库导航

| 目录 / 文档 | 用途 |
|---|---|
| [`skills/leader-orchestration/`](skills/leader-orchestration/SKILL.md) | 技能全文、references、校验脚本、当前版本快照 |
| [`bridges/dsh-bridge-mcp/`](bridges/dsh-bridge-mcp/README.md) | Qoder CN / OpenCode ↔ DSH：ACP 调 dsh + 共享信箱 |
| [`bridges/dsh-doubao/`](bridges/dsh-doubao/README.md) | 豆包桌面端 CDP 桥 |
| [`bridges/dsh-marvis/`](bridges/dsh-marvis/README.md) | Marvis 桌面端 CDP 桥（实验性） |
| [`bridges/dsh-wb/`](bridges/dsh-wb/README.md) | WorkBuddy：记忆/技能同步、无界面执行、GUI 驱动、对话面板 |
| [`bridges/jimeng-web/`](bridges/jimeng-web/README.md) | 即梦网页 Agent 实验脚本（专用 Edge CDP） |
| [`docs/compatibility.md`](docs/compatibility.md) | 各 Agent 的通道、工具、前提、验证状态与限制 |
| [`docs/bridge-authoring.md`](docs/bridge-authoring.md) | 给其他 Agent 做桥的分步流程、示例与反模式 |
| [`docs/architecture.md`](docs/architecture.md) | 控制面/执行面、ACP/MCP/CDP 架构与安全边界 |
| [`docs/permissions.md`](docs/permissions.md) | 最高权限/去重复确认经验、代价与回滚 |
| [`examples/worklists/`](examples/README.md) | 可复制的最小边界卡、索引、任务页与 `MEMORY.md` 示例 |
| [`docs/publishing.md`](docs/publishing.md) | 发布前检查清单 |

## 支持的 Agent（最短通道）

| Agent | 最短通道 | DSH 侧工具 | 关键前提 / 限制 |
|---|---|---|---|
| **Cursor** | ACP `ask_acp`，或 `cursor_code` | `ask_acp` / `cursor_code` | `ask_acp` 是一次性子代理，完成后不能 follow-up；`cursor_code` 可用 `continueSession` 续聊；Windows 需 `cmd.exe` 包装 `.cmd` 并加 `--trust acp` |
| **OpenCode** | MCP + 共享信箱（`dsh-bridge-mcp`） | `mcp__dshbridge__*` | 主要方向是 OpenCode → DSH；DSH → 它们是拉取式信箱，不能唤醒；需要提示词让对方查收件箱 |
| **Qoder CN** | MCP + 共享信箱（`dsh-bridge-mcp`） | `mcp__dshbridge__*` | 主要方向是 Qoder CN → DSH；DSH → 它们是拉取式信箱，不能唤醒；修改 `~/.qoder-cn/settings.json` 后重启 Qoder，默认保留工具确认 |
| **豆包** | 桌面 CDP | `doubao_status` / `doubao_send` / `doubao_read` | 需带 `--remote-debugging-port=9222` 启动；UI 选择器随版本变化 |
| **Marvis** | 桌面 CDP | `marvis_status` / `marvis_send` / `marvis_read` | 实验性；需 9333 端口且工作目录为安装目录；作者环境历史验证，未在本仓库复测 |
| **即梦 Agent（网页）** | 专用 Edge + CDP 脚本 | `bridges/jimeng-web`（非 DSH 插件） | 实验性；需登录即梦并消耗积分；选择器随页面变；见 [即梦接入](docs/agents/jimeng.md) |
| **WorkBuddy** | 桌面 CDP 或 headless CLI | `wb_gui_*` / `wb_run_agent` 等 | GUI 作者环境已验证；headless 作者环境 2026-12-19 因未登录返回 `Authentication required`，本仓库未复测 |
| **DSH 自身** | ACP `dsh --profile acp` / MCP 信箱 | `ask_acp` / `mcp__dshbridge__ask_dsh` / `mcp__dshbridge__*` | `mcp__dshbridge__ask_dsh` 驱动独立 ACP worker，与桌面会话分开计会话 |

完整矩阵、配置与验证状态见 [`docs/compatibility.md`](docs/compatibility.md)。

## 任务页与项目记忆（仅 L2 按需启用）

L0 直接执行、L1 单 owner 不建边界卡与任务页；只有多成员并行、高风险/不可逆、跨会话交接或长周期任务才使用下面的结构。任务页模板：

```markdown
## 契约
- 状态 / Owner / 维护：执行中｜docs-editor｜自维护
- 结果：新用户按安装文档可在干净环境跑通
- 验收：AC1 每条命令有预期输出（验证：实际运行）；AC2 相对链接有效
- 输入 / 指针：<PROJECT_ROOT>/docs/install/README.md；边界见 B-2/B-3/B-4
- 边界 / 写域：只写 docs/install/**；不改产品代码、不对外发布
- 预算 / 停点：≤45 分钟；返工 ≤2 轮；缺前置先回报 leader
- 相关记忆：M-001（只读该条）
```

任务页是成员开工所需的全部上下文：读边界卡 + 本页 + 依赖指针，不看聊天记录也能开始和交付。完整模板在 [`references/templates.md`](skills/leader-orchestration/references/templates.md)。

项目记忆按寿命分层，重要的晋升、琐碎的衰减、按线索取用：

| 层 | 文件 | 默认读？ |
|---|---|---|
| 工作记忆 | `BOUNDARIES.md`、`<function>.md`、`<function>/<T-id>.md` | 成员读边界卡 + 本任务页；leader 读边界卡 + 索引 + 任务页 + `MEMORY.md` active |
| 情景记忆 | `archive/<YYYY-QN>.md` 的 episode 行（importance / tags / 证据 / 晋升） | 默认不读；按任务 ID / 关键词 / 标签检索 |
| 语义记忆 | `worklists/MEMORY.md`（M-xxx，active / superseded，≤50 行） | leader 读 active；成员只读任务页点名的条目 |
| 原始证据 | `evidence/`、`runs/` | 只给指针，不整份读；永不删除 |

每个 L2 任务收尾在 `runs/metrics.jsonl` 记一行结果指标（返工轮数、是否一次通过、独立验证、阻塞/停转、失败归因、成本），由 `scripts/check-metrics.ps1` 校验字段与一致性、`scripts/summarize-metrics.ps1` 汇总；每 10 个任务或每月对比改版前后或用/不用某条规则的样本，连续两个周期无收益或增加摩擦的规则删除或降级为建议。

## DSH 版本要求

**请先看这一句：** 本仓库按 DSH **0.3.0-rc.4** 验证；低于此版本不保证兼容。

- 通用 ACP 通道（`ask_acp`）：需要 DSH 0.3.0-alpha.1 到 0.3.1 之前；旧的 1.0.0 插件在 0.3.0 上已损坏。
- Cursor 专用通道（`cursor_code`）：需要 DSH 0.2.0-rc.1 以上，Node 22.19 以上或 24 以上。
- 权限预设与 profile 配置：按 DSH 0.3.0-rc.4 的格式核对；其他版本请先查实际配置格式。
- 桥接服务（`dsh-bridge-mcp`）：没有 DSH 版本硬限制，但需要可用的 `dsh --profile acp`；本仓库只在 0.3.0-rc.4 上测试。

升级 DSH 后，先确认 `dsh --version`，再跑一次最小验证。完整版本范围见 [兼容矩阵](docs/compatibility.md)。

## 配置

配置因 Agent 而异，全部使用占位符，复制后替换成你的路径：

- Cursor / DSH ACP：见 [`docs/agents/cursor.md`](docs/agents/cursor.md)、[`docs/agents/dsh.md`](docs/agents/dsh.md) 与 [`examples/configs/`](examples/configs/)。
- Qoder CN / OpenCode：见 [`docs/agents/qoder-cn.md`](docs/agents/qoder-cn.md)、[`docs/agents/opencode.md`](docs/agents/opencode.md) 与各自的 `examples/configs/`。
- 豆包 / Marvis / WorkBuddy：见各自 `bridges/<name>/README.md` 与 [`docs/agents/`](docs/agents/)。

## 边界

- **不是开箱即用的托管服务**：你需要自己安装 DSH、对应 Agent 和登录账号；本仓库不提供模型额度。
- **桌面桥主要依赖 UI 自动化**（WorkBuddy 另有 headless CLI）：CDP 端口开启时本机程序可控制对应应用；选择器随版本更新会变，升级后先跑冒烟测试。Marvis 桥是实验性的，未在本仓库复测。
- **`ask_acp` 子代理是一次性的**：成员在最终回复里用 `【向 leader 请示】` 提问；leader 用同一 profile 带上下文重新委派，不能假定同一子代理会持续在线。可续聊通道用 `session_id` / `continueSession`。
- **信箱没有推送**：Qoder CN / OpenCode 只在主动调用 `check_inbox` / `wait_for_messages` 时看到新消息；重要任务要在提示词里明确让对方查收件箱。
- **即梦网页 Agent 是实验脚本**：需要专用 Edge profile 并登录，真实发送会消耗积分；已支持 `--image` 多张参考图上传与 `--attach-only` 只附加不发送，实测过两张描述与三张附加/生成；JPG/WebP 未实测。见 [`docs/agents/jimeng.md`](docs/agents/jimeng.md)。
- **平台范围**：桌面插件是 Windows-first；`dsh-bridge-mcp` 已在 Windows 上用 Node 24 跑过集成测试，尚未在 Linux/macOS 上复测。GitHub Actions 已配置；首次 `validate` 运行通过（node + skill）。
- **权限默认保守**：公开模板使用 `permission: reject` / `sessionPermission: ask`。维护者本人曾在自己的 DSH Desktop profile 开启 `danger-full-access` + `approval: never`，并让 ACP 子代理使用 `allow`；这是个人设置，不是推荐默认，不要照抄到不可信环境。配置、代价、分层说明与回滚见 [`docs/permissions.md`](docs/permissions.md)。
- **发布状态**：已推送到 GitHub [LeXiang-Peng/leader-orchestration](https://github.com/LeXiang-Peng/leader-orchestration)；未发布 npm 包。后续更新按 [`docs/publishing.md`](docs/publishing.md) 的检查清单执行。

## 开发与验证

```powershell
node scripts/check-public-safe.mjs
node scripts/validate-repo.mjs

cd bridges/dsh-bridge-mcp
npm test

cd ..\..
powershell -NoProfile -ExecutionPolicy Bypass -File skills\leader-orchestration\scripts\validate-skill.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File skills\leader-orchestration\scripts\check-worklist.ps1 -Root examples
powershell -NoProfile -ExecutionPolicy Bypass -File skills\leader-orchestration\scripts\check-metrics.ps1 -Path examples\runs\metrics.jsonl
powershell -NoProfile -ExecutionPolicy Bypass -File skills\leader-orchestration\scripts\summarize-metrics.ps1 -Path examples\runs\metrics.jsonl
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\test-skill-tools.ps1
```

验证记录见各桥的 `VERIFICATION.md` 与 [`docs/compatibility.md`](docs/compatibility.md)。改文档或代码后，至少重跑隐私扫描、结构/链接校验与相关桥的测试。

准备发布到 GitHub 时，按 [`docs/publishing.md`](docs/publishing.md) 的检查清单执行；安全问题与威胁边界见 [`SECURITY.md`](SECURITY.md)。

## Contributing

欢迎提交 issue 或 pull request。新增 Agent 适配前先读 [`docs/bridge-authoring.md`](docs/bridge-authoring.md)。

## License

[MIT](LICENSE)。第三方组件的版权与许可见 [`NOTICE.md`](NOTICE.md)。
