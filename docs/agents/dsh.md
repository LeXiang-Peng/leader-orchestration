# DSH 自身作为成员：`dsh --profile acp`、`ask_dsh` 与信箱

DSH 自己也可以被委派：用 ACP 标准入口 `dsh --profile acp` 起一个独立 worker，或者通过 `dsh-bridge-mcp` 的 `ask_dsh` 与共享信箱互通。本文覆盖三个有证据的入口，不把未验证的 profile 或旧插件写成可用。配置示例见 [`examples/configs/dsh/`](../../examples/configs/dsh/README.md)，兼容性总览见 [兼容矩阵](../compatibility.md)。

| 入口 | 谁发起 | 驱动方式 | 能否续聊 |
|---|---|---|---|
| `ask_acp(profile:"deepseek-harness")` | DSH 父会话 | `@miorin/dsh-acp-agents@0.2.1` 启动 `dsh --profile acp` 子进程 | **不能**（一次性；用同 profile 的新调用带上下文） |
| `ask_dsh` / `dsh_result` / `dsh_cancel` / `list_dsh_sessions` | Qoder CN / OpenCode / DSH 的 MCP client | `dsh-bridge-mcp` 内置 ACP 客户端启动 `dsh --profile acp` | 能：带 `session_id` 继续 |
| 信箱 `send_message` / `check_inbox` / `wait_for_messages` | 任意已注册身份 | `dsh-bridge-mcp` 的共享文件信箱 | 不适用；**拉取式，不能唤醒** |

## 1. 前提：`acp` profile

- 本机已安装并登录 DSH（`dsh` 命令或桌面安装的 CLI）。
- `<DSH_HOME>/profiles/acp` 存在且可用。作者环境的 `acp` profile 由两个 bundle 组成：`@deepseek-ai/dsh-base` + `@deepseek-ai/dsh-acp-app`；`dsh --profile acp` 是 ACP stdio 端点，不是桌面会话。
- 注意不要用 `headless` profile 代替：按桥 README，`headless` 默认禁用 `credentials` 与 `deepseek-account` 插件，直接运行会报 `MISSING_CREDENTIAL`；测试 overlay 里才把它们恢复。
- Windows 上 `dsh` 通常是 `.cmd` 垫片：给 `@miorin/dsh-acp-agents` 配置时用 `cmd.exe /d /c` 包装；`dsh-bridge-mcp` 则自己用 `<NODE_EXE> <DSH_BIN> --profile acp` 启动。

## 2. 入口 A：`ask_acp(profile:"deepseek-harness")`

在 DSH 所用 profile 的 `cordis.patch.yml` 中加 `deepseek-harness` profile（完整示例：[ask-acp-profile.yml](../../examples/configs/dsh/ask-acp-profile.yml)）：

```yaml
- id: dsh-acp-agents
  name: "@miorin/dsh-acp-agents"
  config:
    toolName: ask_acp
    profiles:
      - id: deepseek-harness
        label: DeepSeek Harness
        command: '<CMD_EXE>'   # 例如 <SystemRoot>\System32\cmd.exe
        args: ['/d', '/c', '<DSH_CMD>', '--profile', 'acp']
        permission: reject          # 模板保守默认；作者环境验证时为 allow
        sessionPermission: ask
```

调用：`ask_acp({ profile: "deepseek-harness", title: "<短标题>", prompt: "<完整任务>", cwd: "<REPO_ROOT>", wait: true })`。

- `wait:true` 同步返回最终文本；省略 `wait` 则先返回 `started`，最终文本稍后作为完成通知到达。
- **一次性**：完成后不能 follow-up；追问用同一 profile 的新 `ask_acp`，带上上下文。子代理看不到父对话。
- 权限：`permission` / `sessionPermission` 语义见 [Cursor 的通道 A](cursor.md)；`allow` 只适用于可信 Agent，不是沙箱。
- 作者环境历史验证：2026-12-19 同步返回「DeepSeek Harness 已收到 leader 指令」；未在本仓库复测。

## 3. 入口 B：`ask_dsh`（dsh-bridge-mcp 的 ACP 客户端）

`dsh-bridge-mcp` 定位并启动 `<NODE_EXE> <DSH_BIN> --profile acp`，自己做 ACP 客户端：`initialize` → `session/new`（或带 `session_id` 时 `session/resume`）→ 需要时 `session/set_config_option` → `session/prompt`，并从 `session/update` 收集答案、工具调用、计划、用量。它面向 Qoder CN / OpenCode / DSH 的 MCP client。

### 工具与参数

| 工具 | 关键参数 | 说明 |
|---|---|---|
| `ask_dsh` | `prompt`（必填）、`cwd`、`session_id`、`model`、`reasoning_effort`（off/low/high/max）、`wait`（默认 `true`）、`timeout_seconds`（默认 600）、`approve_permissions`（默认 `true`） | 返回 job 对象；`wait:false` 时拿 `job_id` |
| `dsh_result` | `job_id`、`wait_seconds`（0–300）、`include_thoughts` | 查询/等待异步任务；运行中会带 `partial_answer` |
| `dsh_cancel` | `job_id` 或 `session_id` | 发 `session/cancel`，最多等 5 秒，返回 `cancelled`、`status`、`still_running` |
| `list_dsh_sessions` | `cwd`、`limit` | 列活跃与历史会话 |
| `send_message` / `check_inbox` / `wait_for_messages` / `list_agents` / `bridge_status` | 见桥 README | 信箱与状态（下一节） |

- `timeout_seconds` 被限制在 1–3600 秒；`dsh_result` 的 `wait_seconds` 上限 300 秒。超时返回的是 job 仍在运行的结果，之后用 `dsh_result` 取最终状态。
- `approve_permissions: true` 自动选 `allow_once`；传 `false` 则全部拒绝并记录在结果的 `permissions` 字段。它不是沙箱。
- 同一会话同时只允许一个运行中的提示；重复提交会报 busy 并提示用 `dsh_result` / `dsh_cancel` 或另开 session。全局并发默认最多 4（`DSH_BRIDGE_MAX_CONCURRENCY`）。
- ACP worker 空闲 10 分钟自动关闭（`DSH_BRIDGE_IDLE_MS` 可调），关闭前对活跃会话发 `session/close`；之后带 `session_id` 可 `session/resume`。
- 会话记录存在 `<DSH_BRIDGE_HOME>/sessions.json`；`session_id` 可续聊。`ask_dsh` 启动的是独立 `dsh --profile acp` 进程，与 DSH Desktop 分开计会话，但用同一 DeepSeek 账号额度。

调用示例（参数对象见 [ask-dsh-examples.json](../../examples/configs/dsh/ask-dsh-examples.json)）：

```json
{
  "sync":   { "prompt": "只回复：DSH worker 已收到任务。", "cwd": "<REPO_ROOT>", "wait": true, "timeout_seconds": 120 },
  "async":  { "prompt": "阅读 <REPO_ROOT>/README.md，返回三条要点。", "cwd": "<REPO_ROOT>", "wait": false, "timeout_seconds": 600 },
  "poll":   { "job_id": "<JOB_ID>", "wait_seconds": 60 },
  "cancel": { "job_id": "<JOB_ID>" },
  "continue": { "prompt": "继续上一轮的结论，补充验证步骤。", "session_id": "<SESSION_ID>", "wait": true, "timeout_seconds": 300 }
}
```

### 定位 DSH 与环境变量

`dsh-bridge-mcp` 默认按常见安装位置寻找 `@deepseek-ai/dsh/lib/bin.js`；找不到时设 `DSH_BRIDGE_DSH_BIN` 指向该文件。其他变量：

| 变量 | 默认 | 用途 |
|---|---|---|
| `DSH_BRIDGE_DSH_BIN` | 自动探测 | dsh 的 `lib/bin.js` 绝对路径 |
| `DSH_BRIDGE_DSH_PROFILE` | `acp` | ACP worker 使用的 profile |
| `DSH_BRIDGE_NODE` | 当前 `process.execPath` | 启动 dsh 的 node |
| `DSH_BRIDGE_HOME` | `~/.dsh-bridge` | 共享信箱/会话/日志目录 |
| `DSH_BRIDGE_IDLE_MS` | `600000` | ACP worker 空闲关闭时间 |
| `DSH_BRIDGE_MAX_CONCURRENCY` | `4` | 同时运行的 ACP 提示上限 |

## 4. 信箱身份：`dsh` 与 `dsh-worker`

| 身份 | 进程 | 配置位置 | 说明 |
|---|---|---|---|
| `dsh` | DSH Desktop 主会话的 MCP client | `<DSH_HOME>/profiles/desktop/cordis.patch.yml`（[desktop-mcp-client.yml](../../examples/configs/dsh/desktop-mcp-client.yml)） | DSH 里工具名 `mcp__dshbridge__*` |
| `dsh-worker` | 由 `ask_dsh` 启动的 ACP worker（以及使用 `acp` profile 的 `deepseek-harness` 子进程） | `<DSH_HOME>/profiles/acp/cordis.patch.yml`（[acp-worker-mcp-client.yml](../../examples/configs/dsh/acp-worker-mcp-client.yml)） | 与 Desktop 的 `dsh` 区分，避免重名 |
| `qoder` / `opencode` | Qoder CN / OpenCode 各自的 MCP 实例 | 各自配置（见 [Qoder CN](qoder-cn.md)、[OpenCode](opencode.md)） | 可与 `dsh`、`dsh-worker` 互发消息 |

DSH 侧通过 `@deepseek-ai/dsh-mcp-client` 接入（`serverName: dshbridge`、`transport: stdio`、`command: '<NODE_EXE>'`、`args: ['<REPO_ROOT>/bridges/dsh-bridge-mcp/server.js', '--agent', 'dsh']`、`toolCallTimeoutMs: 900000`、`startupTimeoutMs: 30000`、`toolLoading: eager`）。要点：

- DSH Desktop 的 MCP client 启动子进程前会剥离凭据类变量与 `DSH_*` 环境变量，所以身份靠 `--agent` 参数传入，不靠环境变量。
- 在 `acp` profile 里加同样的 MCP client、`--agent dsh-worker` 后，用该 profile 启动的 worker 才带 `mcp__dshbridge__*` 工具；运行中的 worker 只在启动时读 profile，改完要等空闲退出或重启 worker 才生效。
- 多个同名实例（例如多个 OpenCode 项目都叫 `opencode`）的在线状态以最后活跃者为准；收件箱按名字共享。
- **拉取式**：`send_message` 只写入对方收件箱；`dsh-worker` 只有在其当前轮次调用 `check_inbox` / `wait_for_messages` 时才读到，Desktop 的 `dsh` 也要由会话里的工具调用去读。`wait_for_messages` 在一次工具调用里阻塞轮询（≤600 秒），不能唤醒空闲 Agent。要在 worker 里及时处理，把“先 `check_inbox`”写进 `ask_dsh` 的 prompt。
- 信箱正文 ≤32768 字符、最多保留 400 条、锁/原子写细节见 [适配流程](../bridge-authoring.md) 第 5 节。

## 5. Profile 与权限

- `acp` profile 决定 worker 的 bundle、权限预设、是否挂 MCP client；`desktop` profile 与它互不相通。装插件/改配置要落到实际使用的 profile。
- 作者环境 DSH Desktop 默认是 `danger-full-access` + `approval: never`；worker 使用自己 profile 的权限设置。**这是作者环境的选择，不要照抄为你的默认。**
- `ask_dsh` 的 `approve_permissions` 与 `ask_acp` 的 `permission` 都只回答 ACP 层 `session/request_permission`；不是沙箱，也不约束子 Agent 自身策略内直接执行的操作。子进程以当前用户身份运行。只接可信 Agent。
- `ask_acp` 的 `timeoutMs` 默认不限时（可在 profile/插件/单次调用设置）；`ask_dsh` 的 `timeout_seconds` 默认 600 秒。取消分别用 DSH 自己的取消机制或 `dsh_cancel`。
- 配置里不写任何令牌/账号：登录态由 DSH 自己管理，桥的共享目录与日志不要提交到仓库。

## 6. 验证状态

- **作者环境历史验证（2026-12-19，未在本仓库复测）**：`ask_acp(profile:"deepseek-harness")` 同步返回「DeepSeek Harness 已收到 leader 指令」；`ask_acp` 手工探针 `initialize`（protocolVersion 1）与 `session/new`（Cursor 侧）通过。
- **本仓库已跑**：`dsh-bridge-mcp` 的 `npm test` 9/9 PASS，覆盖 `ask_dsh` 的同步/异步/超时/取消/权限/续聊/worker 崩溃与信箱，但**只用假 ACP**（见 [VERIFICATION](../../bridges/dsh-bridge-mcp/VERIFICATION.md)）。
- **未验证**：`ask_dsh` 对真实 `dsh --profile acp` 的端到端（`node test/real-acp.js` 需要真实凭据与配额，本仓库未运行）；`ask_acp` 的交互式面板；在真实 DSH worker 里通过信箱互发消息。
