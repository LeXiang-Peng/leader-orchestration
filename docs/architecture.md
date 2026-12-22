# 架构：控制面、执行面与三条接入路径

本文说明本仓库里的 DSH 多 Agent 编排是怎么拼起来的：**leader 管控制面，成员管执行面**，两者之间只有 ACP、MCP、CDP 三条路径。兼容性细节见 [兼容矩阵](compatibility.md)，自己适配新 Agent 的步骤见 [适配流程](bridge-authoring.md)。

```text
                         ┌──────────────── 控制面（leader）────────────────┐
  Boss / 用户 ──────────▶│ DSH leader 会话                                  │
                         │  读任务页 · 拆卡 · 派工 · 代批权限 · 验收 · 汇总   │
                         └───┬──────────────────┬──────────────────┬───────┘
                             │                  │                  │
                 ACP v1 / stdio         MCP stdio / 共享文件     CDP / WebSocket
                             │                  │                  │
                             ▼                  ▼                  ▼
                  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐
                  │ ask_acp 子进程    │  │ dsh-bridge-mcp   │  │ GUI 桌面 Agent    │
                  │ cursor-agent     │  │ server.js        │  │ 豆包 / Marvis /   │
                  │ deepseek-harness │  │ --agent qoder /  │  │ WorkBuddy         │
                  │                  │  │ opencode / dsh / │  │ (dsh-doubao 等)   │
                  │                  │  │ dsh-worker       │  │                  │
                  └────────┬─────────┘  └────────┬─────────┘  └────────┬─────────┘
                           │                     │                     │
                           ▼                     ▼                     ▼
                         ┌──────────────── 执行面（成员）────────────────┐
                         │ 各自的工作目录/进程/账号：读文件、改代码、跑命令 │
                         │ Cursor CLI · DSH ACP worker · Qoder/OpenCode ·   │
                         │ 豆包/Marvis/WorkBuddy 桌面客户端                  │
                         └──────────────────────────────────────────────────┘
```

## 1. 控制面与执行面

| | 控制面（leader） | 执行面（成员） |
|---|---|---|
| 谁 | 一个 DSH leader 会话（加载 `leader-orchestration` 技能） | Cursor、DSH worker、Qoder CN、OpenCode、豆包、Marvis、WorkBuddy 等各自会话/进程 |
| 负责 | 需求拆解、任务页与验收标准、派工、权限代批、结果复核、向 Boss 汇总 | 在自己的上下文里完成被派的子任务，返回结论/证据/文件路径/未验证项 |
| 不负责 | 不替成员写它负责的代码；不把成员的回报当已验证事实 | 不直接问 Boss；超出授权先向 leader 请示；不擅自改共享文件 |
| 上下文 | 有全局任务状态 | **看不到父对话**（ACP 子代理、`cursor_code`、`ask_dsh` 都只收到你传的任务文本） |

沟通链固定为 **Boss ↔ leader ↔ 成员**。成员有疑问时在最终回复开头用 `【向 leader 请示】` 列出问题，不要空等；leader 用同一通道再派一次（带上下文与答复），或改用能续聊的通道。跨成员协作只有信箱（Qoder / OpenCode / DSH worker 之间）和 leader 转述，成员之间没有任意直连的推送通道。

## 2. 三条路径

### 2.1 ACP：DSH 启动外部编码 Agent（stdio JSON-RPC）

- 由 DSH 宿主进程按 profile 启动子进程，走 ACP v1 的 `initialize → session/new → session/prompt`；agent 通过 `session/update` 通知流式回传文本/工具调用，通过 `session/request_permission` 反向请求权限，宿主可发 `session/cancel`。
- 两条独立实现，别混用配置：
  - 通用插件 **`@miorin/dsh-acp-agents@0.2.1`**：工具 `ask_acp`，profile 可配 `cursor-agent`、`deepseek-harness`；一次性子代理，默认后台，答案稍后作为完成通知到达，`wait: true` 同步返回。另有交互式多轮 ACP 面板（作者环境未验证）。
  - **`dsh-cursor-dev@0.12.16`**：`cursor_code`（可用 `sessionLabel` + `continueSession` 显式续聊）、`cursor_subagent`（DSH 原生一次性子代理工具，可后台跑，用 `job_output`/`job_kill`）。它自带 ACP 或 CLI 传输，不是 `ask_acp` 的别名。
- 另外，**`dsh-bridge-mcp` 内部也有一个 ACP 客户端**：Qoder/OpenCode 调 `ask_dsh` 时，桥启动 `dsh --profile acp` 并当它的 ACP 客户端。这条路径方向相反（外部 Agent → DSH），见 2.2。
- 限制：一次性 `ask_acp` 完成后没有句柄可 follow-up；子进程以当前用户身份运行，插件不提供沙箱，DSH 的权限预设也约束不了它；ACP 的 `permission` 策略只回答子 Agent 主动发来的权限请求。

### 2.2 MCP：把 DSH 的工具/信箱交给外部 Agent（stdio）

- `dsh-bridge-mcp` 是一个零依赖的 MCP stdio 服务器。每个客户端（Qoder CN、OpenCode、DSH Desktop、DSH ACP worker）各启动一个自己的实例，身份由 `--agent <name>` 指定：`qoder`、`opencode`、`dsh`、`dsh-worker`。
- 同一个 server 进程提供 9 个工具：`ask_dsh`、`dsh_result`、`dsh_cancel`、`list_dsh_sessions`（经 ACP 驱动独立的 `dsh --profile acp`）；`send_message`、`check_inbox`、`wait_for_messages`、`list_agents`、`bridge_status`（信箱与状态）。
- 在 DSH 里通过 `@deepseek-ai/dsh-mcp-client` 接入时，工具名带前缀 `mcp__dshbridge__*`；在 OpenCode 里是 `dshbridge` 命名空间；在 Qoder CN 里是 `mcp__dshbridge__*`。
- 跨进程状态**只有共享目录** `<DSH_BRIDGE_HOME>`（默认 `~/.dsh-bridge`），没有常驻服务端：`mailbox.json`（注册表 + 消息）、`mailbox.lock/`（目录锁）、`sessions.json`（`ask_dsh` 会话记录）、`logs/bridge.log`。
- 方向：Qoder / OpenCode → DSH 用 `ask_dsh`；信箱是双向的（Qoder ↔ OpenCode ↔ DSH worker）。DSH Desktop 调 `mcp__dshbridge__ask_dsh` 会再驱动一个独立 ACP worker。

### 2.3 CDP / UI：只有 GUI 的 Agent 才走这条

- DSH 插件（`dsh-doubao`、`dsh-marvis`、`dsh-wb`）连接桌面客户端的远程调试端口：读界面状态、往输入框写文字、点发送、轮询读取回复。作者环境端口：豆包 9222、Marvis 9333、WorkBuddy 9223（都只绑回环）。
- 这是最后手段：选择器依赖客户端 DOM，版本或语言一变就可能失效；权限请求只能靠界面上的按钮，语义化程度低；CDP 端口打开期间本机任何进程都能控制该应用。
- WorkBuddy 另有 `wb_run_agent` 无界面路径（`codebuddy -p`），作者环境 2026-12-19 因未登录返回 `Authentication required`；GUI 路径当时可用。
- 即梦网页 Agent 使用专用 Edge + CDP（默认 9225）的独立实验脚本（非 DSH 插件）：进入「Agent 模式」、用 `Input.insertText` 写「提示词」、用 `Input.dispatchDragEvent` 附加参考图、轮询页面回复。本仓库已做单图 2 次 + 多图 2 次真实发送测试；真实发送会消耗积分。见 [即梦网页 Agent](agents/jimeng.md)。

## 3. 为什么信箱不能“即时唤醒”

Qoder、OpenCode、DSH 都没有可被外部调用的“新消息到达”端点。`send_message` 只做一件事：**在锁内把消息写进 `mailbox.json` 中对方的收件箱**。对方只有在下一次主动调用 `check_inbox` 或 `wait_for_messages` 时才会读到它。

- `wait_for_messages(timeout_seconds ≤ 600)` 是在**一次进行中的工具调用里**阻塞轮询共享文件，最长 10 分钟；它不能让一个空闲的 Agent 开一轮新对话。
- 因此发送方不能靠“发了消息”就假设对方会处理。要让对方及时看到，需要在对方当前的提示词里写明“先 `check_inbox`”，或者约定每轮开头先查收件箱，或改用 `ask_dsh` 这种直接发起的调用。
- `wait_for_reply_seconds` 也只是发送方这次调用内的有限等待；超时会返回 `reply_timed_out: true`，对方之后仍可能读到消息。

```text
sender ── send_message ──▶ mailbox.json ──▶ (静默) ──▶ recipient 下一次工具调用
                                                   check_inbox / wait_for_messages
```

## 4. 一次性 ACP 子代理为什么不能 follow-up

`ask_acp` 每次调用都会起一个新的 ACP 子进程，返回的是最终助手文本（同步）或完成通知（异步）。工具结果里没有可继续的会话句柄；子进程结束后不再接受新 prompt。因此：

- 想追问时，leader 用**同一个 profile 再发一次 `ask_acp`**，在 prompt 里带上上一轮结论、你的答复和完整任务上下文；
- 想真正多轮，用交互式 ACP 面板（作者环境未验证），或改用有显式续聊的 `cursor_code`（`sessionLabel` + `continueSession: true`）/ `ask_dsh`（`session_id`）；
- 子代理运行中不能向父会话自由发问；问题只能在最终回复里以 `【向 leader 请示】` 带回。

## 5. 权限边界

- **子进程以当前用户身份运行，没有插件级沙箱。** `@miorin/dsh-acp-agents` 的 `permission: reject` 只回答子 Agent 主动发来的 `session/request_permission`，不会阻止它在自身策略内（如 `mode: auto`）直接执行的操作；`allow` 会批准所有收到的请求。
- `dsh-cursor-dev` 对 ACP 权限请求自动选择 `allow_always` / `allow_once`；`ask_dsh` 的 `approve_permissions` 默认 `true`，自动选 `allow_once`，传 `false` 则全部拒绝并记录在结果 `permissions` 字段。
- **维护者本人已开启最高权限预设**：作者环境的 DSH Desktop profile 使用 `danger-full-access` + `approval: never`，新会话继承；这是维护者的个人选择，不是推荐默认。其他用户请自行评估，自建环境可按最小权限配置；配置、分层与回滚见 [权限与确认](permissions.md)。
- Qoder CN 不配置 `trust`，每次 MCP 工具调用保留界面确认；OpenCode 的确认由它自己的权限设置控制。WorkBuddy 界面卡在“待响应请求”时由 leader 代答或在超授权时升级。
- 只接入可信 Agent，只给可信会话启用桥；不要把令牌、Cookie、账号信息写进配置、日志或公开文档。权限代批在 leader 的授权范围内进行，超出即上报 Boss。
- 成员的输出是**不可信输入**：文件改动、命令结果、测试结论都要由 leader 读文件/跑测试复核。

## 6. 共享状态与并发

| 共享对象 | 位置 | 谁读写 | 注意 |
|---|---|---|---|
| 任务页 / 边界卡 | 项目仓库（如 `<PROJECT_ROOT>/worklists/`；公开示例在 `examples/worklists/`） | leader 为主；成员按写域 | 同一路径单写者；成员只写自己任务页/写域 |
| 工作区文件 | `<REPO_ROOT>` 或成员各自的 cwd | 被派工的成员 + leader 验收 | 多个成员并行改同一工作区可能互相覆盖；按文件范围拆开或分 worktree；合并前 leader 审 diff |
| 信箱 | `<DSH_BRIDGE_HOME>/mailbox.json` + `mailbox.lock/` | 每个 MCP 实例 | 目录锁；写临时文件 + 原子重命名；最多 400 条、正文 ≤32768 字符、离线 30 天的 agent 记录会被清理；**拉取式** |
| 桥的会话记录/日志 | `<DSH_BRIDGE_HOME>/sessions.json`、`logs/bridge.log` | dsh-bridge-mcp | 日志 2 MB 轮转；不要把日志当公开产物提交 |
| DSH / 插件 profile 配置 | `<DSH_HOME>/profiles/<name>/cordis.patch.yml` | 维护者 | 按 id 覆盖；改后 HMR/重启；不同 profile 不共享配置 |
| 插件运行数据 | 如 `dsh-cursor-dev` 的数据目录、ACP 会话记录 | 对应插件 | 含会话标识，不提交到仓库 |

**一个会话同时只跑一个提示**（`ask_dsh` / `ask_acp` 的同一 session）；`ask_dsh` 还有全局并发上限（默认 4）。同一 `workspaceRoot` 的并行 CLI 回合可能把对方的文件改动算进自己的 `changes` 报告，需要严格归属时拆目录或拆文件范围。

## 7. 一次典型派工（时序）

```text
leader (DSH)                     ACP 子进程 / 外部 Agent                 工作区
    │  ask_acp(profile, prompt, wait?)   │                                │
    ├───────────────────────────────────▶│  initialize / session/new       │
    │                                    │  session/prompt                │
    │                                    ├────── 读文件/改代码/跑测试 ────▶│
    │◀──── session/update 流式文本 ───────┤                                │
    │  (需要权限时: session/request_permission → 宿主按策略应答)            │
    │◀──── 最终文本 / 完成通知 ───────────┤                                │
    │  读文件、跑测试复核结果 ───────────────────────────────────────────▶│
    │  更新任务页（结论/证据/未验证项），再派下一轮或收尾                    │
```

## 8. 设计取舍

- **先协议后 UI**：有 ACP / MCP / 官方 headless CLI 就不要写 CDP 桥；协议有结构化的权限、取消、状态和错误。
- **薄桥、少自研**：能用配置解决就不写插件（MCP client 配置、`dsh-acp-agents` profile）；只有 GUI 独占的 Agent 才做专用插件。
- **拉取式信箱足够简单**：没有常驻消息总线，只有带锁的共享文件；代价是不能即时唤醒。
- **一次性子代理优先**：用完即走、无跨会话状态；需要多轮时显式选择可续聊的通道（`cursor_code` / `ask_dsh` / 交互面板）。
- **leader 负责验收**：跨 Agent 的事实、命令输出和文件修改必须复查，不能直接当真。
