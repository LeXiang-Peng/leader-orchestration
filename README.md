<div align="center">

# leader-orchestration

**把多个 Agent 变成一支可验收的队伍。**

一份可执行的控制协议，加上一组可运行的通信桥：把 DeepSeek Harness 与豆包、Cursor、Marvis、WorkBuddy 接起来，并为 OpenCode、Qoder CN 提供 MCP 接入与双向信箱。

[![Platform: Windows](https://img.shields.io/badge/platform-Windows-0078D4)](#边界)
[![Node >= 20](https://img.shields.io/badge/node-%3E%3D20-339933)](#快速开始)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Skill v3.0](https://img.shields.io/badge/skill-v3.0-8b5cf6)](skills/leader-orchestration/SKILL.md)

</div>

多个 Agent 会写代码，但不会自动协作。多开几个窗口，最后还是要人来回搬上下文、催进度、核对谁真的改了文件。`leader-orchestration` 把协作规则和通信工具放在一起：**先对齐，再派工；用任务页和边界卡传递最小上下文；让成员各自执行，leader 只做控制、纠偏和验收。**

> [!IMPORTANT]
> **权限经验（维护者本人已开启）**：本仓库维护者在自己的 DSH Desktop profile 中开启了 `danger-full-access` + `approval: never`，并让 ACP 子代理使用 `allow`，以减少多 Agent 编排中的重复确认。这不是仓库的推荐默认，也不替使用者开启；其他人请自行评估是否开启。配置、代价、分层说明与回滚见 [`docs/permissions.md`](docs/permissions.md)。

## 核心特性

- **先对齐，再开工** — leader 复述目标、交付物、范围、验收、预算，拿到确认后才拆解和派工。
- **最小充分派工** — 一个结果、一个 owner、一个写域、一个停点；能一个 owner 做完的绝不拆成多 Agent。
- **边界卡 + 分页工作清单** — `BOUNDARIES.md` 放硬约束，职能索引只指路，任务页 ≤40 行；后来者只读相关页。
- **豆包摘要关** — 改变成员行动的命令先由豆包压缩、leader 对照原文核验；摘要失真可降级直发。
- **有证据的验收** — 打开实际产物，按风险做独立复核；未验证项单列，不用“预计可用”冒充通过。
- **多 Agent 通信桥** — ACP、MCP、CDP 三条主路径，另有 CLI headless 传输；覆盖 Cursor、OpenCode、Qoder CN、豆包、Marvis、WorkBuddy、DSH 自身，以及即梦网页 Agent 的实验脚本。
- **可自适配** — 不只给现成桥，还给一套从能力探测到测试发布的 [`bridge-authoring`](docs/bridge-authoring.md) 流程。
- **可公开** — 发布前做隐私/密钥扫描；本仓库不含真实账号、Cookie、token、本机路径、私聊或会话日志。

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
| [`examples/worklists/`](examples/README.md) | 可复制的最小边界卡、索引与任务页示例 |

## 快速开始

1. **加载技能**：把 [`skills/leader-orchestration/`](skills/leader-orchestration/SKILL.md) 复制到 DSH 的用户级 skills 目录（Windows 通常是 `%USERPROFILE%\.agents\skills\leader-orchestration`），然后新开一个会话或刷新页面。
2. **接通一个 Agent**：从 [`docs/compatibility.md`](docs/compatibility.md) 选一条最短通道。Qoder CN / OpenCode 走 [`dsh-bridge-mcp`](bridges/dsh-bridge-mcp/README.md)；Cursor 走 ACP 或 `cursor_code`；豆包 / Marvis / WorkBuddy 从 `bridges/` 安装对应本地插件。
3. **跑第一轮**：在 DSH 里说：

   ```text
   加载 leader-orchestration 技能，作为 leader 执行：
   目标：<可观察结果>
   验收：<可检查条件>
   预算：<时间与返工上限>
   先复述理解并让我确认，再拆解派工。
   ```

   第一次回复会先问你对齐；确认后，leader 会按技能建立 `worklists/BOUNDARIES.md`、职能索引和任务页。可以从 [`examples/worklists/`](examples/README.md) 复制一份最小示例。

> 桌面桥需要本机安装并登录对应 Agent；本仓库不提供账号、额度或绕过服务条款的能力。ACP 与 MCP 桥的配置都在各 Agent 文档里，先确认工具出现，再派第一张卡。

## DSH 版本要求

**重要。** `leader-orchestration` 的技能正文不绑定某个 DSH 小版本，但本仓库的桥和配置依赖 DSH 的 ACP 入口、profile 格式与权限预设 schema。**验证基线是 DSH `0.3.0-rc.4`（Windows，Node 24.22.3）；更低版本不要默认兼容。**

- `@miorin/dsh-acp-agents@0.2.1`（`ask_acp`）：要求 DSH `>=0.3.0-alpha.1 <0.3.1-0`；旧 `dsh-acp-agents@1.0.0` 在 0.3.0 上已损坏。
- `dsh-cursor-dev@0.12.16`（`cursor_code`）：要求 DSH `>=0.2.0-rc.1`，Node `^22.19.0 || >=24.0.0`。
- 权限预设与 profile 配置：按 DSH `0.3.0-rc.4` 的 schema 核对；其他版本先查 schema。
- `dsh-bridge-mcp`：没有 `engines.dsh` 硬门禁，但需要可用的 `dsh --profile acp`；本仓库只在 0.3.0-rc.4 上测试。

升级 DSH 后，先确认 `dsh --version`，复核插件的 `engines.dsh` 与 profile，再跑一次最小 ACP/桥冒烟。完整约束见 [兼容矩阵](docs/compatibility.md)。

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

本轮还通过豆包桥完成了摘要关的实际收发（`doubao_new_chat` → `doubao_send`，收到 4 张派工摘要卡，另有纠偏与验证派工摘要）；技能校验脚本与示例工作清单校验均通过。其余真实客户端未在本仓库复测，见“边界”。

leader 交付时的口吻不是“我派了”，而是（示意）：

```text
T-001 验收：通过
证据：<PROJECT_ROOT>/docs/install/README.md；validate-repo PASS；独立复核记录
未验证：目标系统上的干净机安装（需要在发布前补跑）
```

## Agent 最短通道

| Agent | 最短通道 | DSH 侧工具 | 关键前提 / 限制 |
|---|---|---|---|
| **Cursor** | ACP `ask_acp`，或 `cursor_code` | `ask_acp` / `cursor_code` | ACP 是一次性子代理，完成后不能 follow-up；Windows 需 `cmd.exe` 包装 `.cmd` 并加 `--trust acp` |
| **OpenCode** | MCP + 共享信箱（`dsh-bridge-mcp`） | `mcp__dshbridge__*` | 主要方向是 OpenCode → DSH；DSH → 它们是拉取式信箱，不能唤醒；需要提示词让对方查收件箱 |
| **Qoder CN** | MCP + 共享信箱（`dsh-bridge-mcp`） | `mcp__dshbridge__*` | 主要方向是 Qoder CN → DSH；DSH → 它们是拉取式信箱，不能唤醒；修改 `~/.qoder-cn/settings.json` 后重启 Qoder，默认保留工具确认 |
| **豆包** | 桌面 CDP | `doubao_status` / `doubao_send` / `doubao_read` | 需带 `--remote-debugging-port=9222` 启动；UI 选择器随版本变化 |
| **Marvis** | 桌面 CDP | `marvis_status` / `marvis_send` / `marvis_read` | 实验性；需 9333 端口且工作目录为安装目录；本轮未重测 |
| **即梦 Agent（网页）** | 专用 Edge + CDP 脚本 | `bridges/jimeng-web`（非 DSH 插件） | 实验性；需登录即梦并消耗积分；选择器随页面变；见 [即梦接入](docs/agents/jimeng.md) |
| **WorkBuddy** | 桌面 CDP 或 headless CLI | `wb_gui_*` / `wb_run_agent` 等 | GUI 作者环境已验证；headless 作者环境 2026-12-19 因未登录返回 `Authentication required`、当时未通过；本仓库未复测 |
| **DSH 自身** | ACP `dsh --profile acp` / MCP 信箱 | `ask_acp` / `ask_dsh` / `mcp__dshbridge__*` | `ask_dsh` 驱动独立 ACP worker，与桌面会话分开计会话 |

完整矩阵、配置与验证状态见 [`docs/compatibility.md`](docs/compatibility.md)。

## 一个任务包长这样

```markdown
## 契约
- 状态 / Owner / 维护：执行中｜docs-editor｜自维护
- 结果：新用户按安装文档可在干净环境跑通
- 验收：AC1 每条命令有预期输出（验证：实际运行）；AC2 相对链接有效
- 输入 / 指针：<PROJECT_ROOT>/docs/install/README.md；边界见 B-2/B-3/B-4
- 边界 / 写域：只写 docs/install/**；不改产品代码、不对外发布
- 预算 / 停点：≤45 分钟；返工 ≤2 轮；缺前置先回报 leader
```

任务页是成员开工所需的全部上下文：读边界卡 + 本页 + 依赖指针，不看聊天记录也能开始和交付。完整模板在 [`references/templates.md`](skills/leader-orchestration/references/templates.md)。

## 配置

配置因 Agent 而异，全部使用占位符，复制后替换成你的路径：

- Cursor / DSH ACP：见 [`docs/agents/cursor.md`](docs/agents/cursor.md)、[`docs/agents/dsh.md`](docs/agents/dsh.md) 与 [`examples/configs/`](examples/configs/)。
- Qoder CN / OpenCode：见 [`docs/agents/qoder-cn.md`](docs/agents/qoder-cn.md)、[`docs/agents/opencode.md`](docs/agents/opencode.md) 与各自的 `examples/configs/`。
- 豆包 / Marvis / WorkBuddy：见各自 `bridges/<name>/README.md` 与 [`docs/agents/`](docs/agents/)。

不要提交你的 `cordis.patch.yml`、MCP 配置或 `.env`；仓库的 `.gitignore` 与 [`scripts/check-public-safe.mjs`](scripts/check-public-safe.mjs) 会帮你挡掉常见的本机路径和密钥模式。

## 边界

- **不是开箱即用的托管服务**：你需要自己安装 DSH、对应 Agent 和登录账号；本仓库不提供模型额度。
- **桌面桥主要依赖 UI 自动化**（WorkBuddy 另有 headless CLI）：CDP 端口开启时本机程序可控制对应应用；选择器随版本更新会变，升级后先跑冒烟测试。Marvis 桥是实验性的，本轮未重测。
- **`ask_acp` 子代理是一次性的**：成员在最终回复里用 `【向 leader 请示】` 提问；leader 用同一 profile 带上下文重新委派，不能假定同一子代理会持续在线。
- **信箱没有推送**：Qoder CN / OpenCode 只在主动调用 `check_inbox` / `wait_for_messages` 时看到新消息；重要任务要在提示词里明确让对方查收件箱。
- **即梦网页 Agent 是实验脚本**：需要专用 Edge profile 并登录，真实发送会消耗积分；已支持 `--image` 参考图上传与 `--attach-only` 只附加不发送，本仓库做过 2 次真实发送测试；多图/JPG/WebP 未实测。见 [`docs/agents/jimeng.md`](docs/agents/jimeng.md)。
- **平台范围**：桌面插件是 Windows-first；`dsh-bridge-mcp` 已在 Windows 上用 Node 24 跑过集成测试，尚未在 Linux/macOS 上复测。GitHub Actions 已配置；首次 `validate` 运行通过（node + skill）。
- **权限示例默认保守**：公开模板使用 `permission: reject` / `sessionPermission: ask`；[`docs/permissions.md`](docs/permissions.md) 里的 `allow` / `danger-full-access` 是维护者个人设置，不要照抄到不可信环境。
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
```

验证记录见各桥的 `VERIFICATION.md` 与 [`docs/compatibility.md`](docs/compatibility.md)。改文档或代码后，至少重跑隐私扫描、结构/链接校验与相关桥的测试。

准备发布到 GitHub 时，按 [`docs/publishing.md`](docs/publishing.md) 的检查清单执行；安全问题与威胁边界见 [`SECURITY.md`](SECURITY.md)。

## Contributing

欢迎提交 issue 或 pull request。新增 Agent 适配前先读 [`docs/bridge-authoring.md`](docs/bridge-authoring.md)；提交前请确保没有真实账号、Cookie、token、本机路径、私聊或会话日志。README 与文档保持“结论先行、最短上手、边界清楚”，不要写成操作流水账。

## License

[MIT](LICENSE)。第三方组件的版权与许可见 [`NOTICE.md`](NOTICE.md)。

README 的结构参考了 [lintGuard](https://github.com/LeXiang-Peng/lintGuard/blob/main/README.md)：先讲价值，再给最短路径、真实输出和边界。
