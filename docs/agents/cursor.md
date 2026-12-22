# Cursor：ACP `ask_acp` 与 `dsh-cursor-dev`

Cursor 有**两条互相独立的通道**，不要混用配置，也不要假设一条能替代另一条：

| 通道 | 插件 | DSH 工具 | 续聊 | 适合 |
|---|---|---|---|---|
| A：通用 ACP | `@miorin/dsh-acp-agents@0.2.1` | `ask_acp(profile:"cursor-agent")`（另有交互式 ACP 面板、`/acp-cursor-agent`） | **不能**（一次性子代理；完成后用同 profile 的新调用带上下文再派） | 统一的一次性委派、跨厂商 ACP |
| B：Cursor 专用 | `dsh-cursor-dev@0.12.16` | `cursor_code`、`cursor_subagent`、`/cursor-subagent` | `cursor_code` 可用同一 `sessionLabel` + `continueSession: true` 显式续聊 | 编码任务、需要步骤/diff 报告与后续修正 |

两条通道都调用本机 Cursor CLI（用 Cursor 自己的登录账号与模型），不是 MCP，也不是通用信箱。旧本地 link 版 `dsh-acp-agents@1.0.0` 的 `acp_delegate` 在 DSH 0.3.0 下已损坏并被移除，**不要再用**；`acp_delegate` / `acp_agents` 已不存在。

## 前提

- 已安装 Cursor CLI 并登录：`agent login`，`agent status --format json` 应包含 `"isAuthenticated": true`。官方安装后的命令通常是 `agent`；作者环境安装的是 `.cmd` 垫片（如 `cursor-agent.cmd`）。以 `Get-Command agent,cursor-agent` 的结果为准。
- 已安装 DSH 并启用对应插件。`dsh-cursor-dev` 要求 DSH `>=0.2.0-rc.1`、Node `^22.19.0 || >=24.0.0`；`@miorin/dsh-acp-agents@0.2.1` 声明 `engines.dsh: >=0.3.0-alpha.1 <0.3.1-0`。
- 所有 `<...>` 都是占位符，换成自己的绝对路径/值；不要把本机路径、账号、令牌写进公开文件。

---

## 通道 A：ACP `ask_acp`（`@miorin/dsh-acp-agents@0.2.1`）

### 安装与 profile 配置

在 DSH 插件管理中添加 `@miorin/dsh-acp-agents@0.2.1`（或通过 `plugin_manager` 的 `install_bundle` 安装），然后在所用 profile 的 `cordis.patch.yml` 中配置 `dsh-acp-agents` 的 `profiles`。完整示例见 [examples/configs/cursor/acp-profile.yml](../../examples/configs/cursor/acp-profile.yml)：

```yaml
# <DSH_HOME>/profiles/<PROFILE>/cordis.patch.yml
- id: dsh-acp-agents
  name: "@miorin/dsh-acp-agents"
  config:
    toolName: ask_acp
    profiles:
      - id: cursor-agent
        label: Cursor Agent
        command: '<CMD_EXE>'   # 例如 <SystemRoot>\System32\cmd.exe
        args: ['/d', '/c', '<CURSOR_AGENT_CMD>', '--trust', 'acp']
        permission: reject          # 模板保守默认；可信环境才显式改 allow
        sessionPermission: ask      # 交互式面板的权限策略：ask / allow / reject
```

**Windows 要点**（作者环境实测踩过的坑）：

- DSH 宿主的 `spawn` 不解析裸命令名 `cursor-agent` / `dsh`，直接写会 `ENOENT`。必须 `command` 用 `cmd.exe` 的绝对路径，`args` 里放 `.cmd` 的绝对路径，例如 `['/d', '/c', '<CURSOR_AGENT_CMD>', '--trust', 'acp']`。
- `--trust acp` 不能省：Cursor 首次 `session/new` 不带它返回 `-32600 Workspace Trust Required: <cwd> is not trusted`。这是作者环境解决 workspace trust 报错的必需参数；它放宽了信任检查，请只在专用/可信工作区使用。
- 改完配置后 DSH HMR 会短暂卸载/重装插件；工具暂时不可见时等待刷新，不要重复派单。

### 调用

```text
ask_acp({ profile: "cursor-agent", title: "修复登录表单校验", prompt: "<完整自包含任务>", cwd: "<REPO_ROOT>", wait: true })
```

参数（`@miorin/dsh-acp-agents@0.2.1` 的 `ask_acp` 工具）：

| 参数 | 必填 | 说明 |
|---|---|---|
| `profile` | 是 | 配置好的 profile id，例如 `cursor-agent` |
| `prompt` | 是 | 完整自包含任务；**子代理看不到父对话** |
| `title` | 否 | 子代理列表里的短标题（1–80 字符） |
| `cwd` | 否 | 子代理工作目录；省略继承当前会话目录 |
| `wait` | 否 | `true` 时同步等最终文本；**省略或 `false` 时立即返回 `started`**，答案稍后作为完成通知到达 |
| `model` / `effort` | 否 | 仅当 Cursor 通过 ACP 暴露对应配置项时生效；否则按 profile 默认/失败 |
| `timeoutMs` | 否 | 本次调用的取消预算（毫秒）。省略时沿用 profile 的 `timeoutMs`、再沿用插件默认（默认不限时）；传 `0` 关闭继承的时限；正整数生效 |

结果：`state` 为 `started`（异步，带子代理名如 `agent-1`）或 `completed`（带 `text` 与 `stopReason`）。默认异步时，回执类似 `Started ACP cursor-agent as agent-1. Its answer arrives as a completion notice.`

**一次性，不能 follow-up**：完成后没有可继续的会话句柄。需要追问时，leader 用**同一 profile 再发一次 `ask_acp`**，在 prompt 里带上上一轮结论、你的答复和完整任务上下文。子代理运行中也不能主动向父会话自由发问；问题只能放在最终回复里。

派单尾注（建议每次带上）：

> 如有不确定或需要授权，请在最终回复开头用「【向 leader 请示】」向 leader 提问，不要询问 Boss，不要空等。完成后只回结论、证据、文件路径和未验证项。

**权限与超时**：

- `permission` 只处理单次委派收到的 `session/request_permission`：`reject`（默认）优先选拒绝项，`allow` 自动放行全部收到的请求。`sessionPermission` 控制交互式 ACP 面板（默认 `ask`）。两者都**不是沙箱**，也不约束子 Agent 在自身策略内直接执行的操作；子进程以当前用户身份运行。作者环境把两者都设为 `allow`（信任的 Agent），模板保留保守默认。
- 默认不设执行时限；配置或传入正整数 `timeoutMs` 后，预算包含启动与 prompt 执行（`wait:true` 还包含等待子进程退出）。超时/取消会附已收到的文本与清理诊断。
- 交互式多轮 ACP 面板是 0.2.1 的功能，但作者环境**未验证**该面板，只用过 `ask_acp`。斜杠命令 `/acp-cursor-agent` 需要宿主提供 commands 服务，同样未验证。

---

## 通道 B：`dsh-cursor-dev@0.12.16`

### 安装与配置

在 DSH 插件管理中安装 `dsh-cursor-dev`，或执行 `dsh plugin add dsh-cursor-dev`。安装后在当前 DSH 地址下的 `/plugins/dsh-cursor-dev/` 打开面板，确认 CLI 安装与登录状态，可选模型并保存。可选配置覆盖见 [examples/configs/cursor/dsh-cursor-dev.yml](../../examples/configs/cursor/dsh-cursor-dev.yml)：

```yaml
- id: dsh-cursor-dev
  name: dsh-cursor-dev
  config:
    command: '<CURSOR_AGENT_CMD>'   # 留空 = 自动探测；可填二进制、安装根目录、agent.cmd 垫片或 node 启动串
    maxConcurrentRuns: 3            # 仅 CLI 传输：不同会话可并行，同一会话串行；ACP 全局串行
    maxChildDepth: 2                # 0 禁止子会话；1 仅顶层；2 允许子代理再调一层
```

- 默认传输是 **ACP**（会话常驻，模型选择是进程全局状态，因此 ACP 回合全局串行）；面板可切到 **CLI**（`agent -p`，按会话串行，`maxConcurrentRuns` 默认 3，可改档位）。传输切换对后续运行生效。
- 父模型与 Cursor 的模型分开：调用参数 `model` → 面板保存的模型（锁定则优先）→ 插件 `model` → CLI 默认。可用模型由 Cursor 账号实时列表决定。
- 文件扫描/报告有范围与数量上限，**报告不代替父代理对工作区的最终检查**。

### `cursor_code`

参数（README 与当前源码）：

| 参数 | 说明 |
|---|---|
| `task` | 必填；完整任务目标 |
| `contextFiles` / `acceptance` | 参考文件列表；约束与验收标准 |
| `workspaceRoot` | 可选绝对路径；默认当前 DSH 会话工作区 |
| `model` | 可选 Cursor 模型；面板锁定可覆盖 |
| `mode` | `agent` 执行修改、`plan` 只读规划、`ask` 只读问答 |
| `sessionLabel` | 同一父会话中的任务标签，默认 `default`；不同任务建议分开 |
| `continueSession` | 复用当前会话执行后续任务；进程退出时尝试从 Cursor 存储恢复 |
| `resetSession` | 清除该标签的插件映射并重新开始（不删 Cursor 自己的历史） |
| `report` | `summary`（默认）或 `detailed` |
| `timeoutSeconds` | 默认 1800，最大 7200 |

返回：成功状态、答复、会话标识、实际模型、执行步骤、预览、检测到的文件变更（当前源码还带 `modelSource` / `requestedModel`）。首次调用与续聊示例：[cursor-code-example.json](../../examples/configs/cursor/cursor-code-example.json)、[cursor-code-followup.json](../../examples/configs/cursor/cursor-code-followup.json)。

**续聊规则**：

- 会话按 **父代理 ID + `sessionLabel`** 记录。同一任务用相同 `sessionLabel` + `continueSession: true`；换任务/项目用新标签或 `resetSession: true`。
- `continueSession: false` 不等于清空历史；需要全新上下文用新标签或 `resetSession: true`。
- 重启后的续聊依赖 Cursor 历史与插件映射仍在；加载失败会回退新会话（看报告里的 `reloaded`）。
- 同一 `workspaceRoot` 的并行 CLI 回合共用变更指纹，可能把对方的改动算进 `changes`；要严格归属就拆目录/拆文件范围。
- 权限：插件对 ACP 权限请求自动选择 `allow_always` / `allow_once`；只接可信任务。
- `maxChildDepth`（默认 2）限制谁能启动 Cursor 子会话；超限时 `cursor_code` 返回 `sessionKey: "depth-refused"`。

### `cursor_subagent` 与 `/cursor-subagent`

- `cursor_subagent` 是 DSH 原生**一次性**子智能体工具，可前台或后台运行；后台任务用 DSH 的 `job_output` / `job_kill` 查看或取消。它会创建 Cursor 子会话并镜像到面板。
- **不支持**通过 `send_message` 向 Cursor 投递持久消息，也没有把 Cursor 接成 Agent Teams 常驻队友；显式续聊只有 `cursor_code` 的 `continueSession`。
- `/cursor-subagent <任务>` 是给人用的斜杠命令（可选前缀 `-m <模型>`），不是模型工具。

---

## 怎么选

- 要统一的一次性 ACP 委派、或已经装了 `@miorin/dsh-acp-agents`：用 `ask_acp(profile:"cursor-agent")`。
- 要编码任务的多轮修正、步骤时间线、真实文件 diff 报告：用 `cursor_code`（同 `sessionLabel` + `continueSession`）。
- 需要后台跑的一次性子任务并纳入 DSH 任务系统：`cursor_subagent`。
- 两者都要求把完整任务写进 prompt/task；子代理不继承父对话。

## 验证状态与未验证项

- **作者环境历史验证（2026-12-19，未在本仓库复测）**：`ask_acp` 的同步、默认异步完成通知、`【向 leader 请示】` 往返；`cursor_code` 可用。
- **上游记录**：`dsh-cursor-dev` README 记录 Windows 离线回归 341 项（331 通过 / 10 跳过 / 0 失败，无真实 Cursor 进程）；`@miorin/dsh-acp-agents` 上游 `docs/VERIFICATION.md` 有夹具与真实适配器记录（非本仓库复测）。
- **未验证**：本仓库未调用真实 Cursor；交互式 ACP 面板、`/acp-cursor-agent` 未验证；`model`/`effort` 仅在 Cursor 暴露 ACP 配置项时可用（作者环境曾对 0.2.1 做本地补丁以显示档位，上游包未验证该补丁）。

## 排错

| 现象 | 处理 |
|---|---|
| `ENOENT` | Windows 未用 `cmd.exe /d /c` 包装 `.cmd`；检查 `command`/`args` 的绝对路径 |
| `-32600 Workspace Trust Required` | args 里加 `--trust acp`，并确认 `cwd` 是可信工作区 |
| 登录失败 / 额度不足 | `agent login`、`agent status --format json`；不要重试同一账号，换有额度的成员 |
| 找不到 Cursor CLI（`dsh-cursor-dev`） | 在插件配置 `command` 指向可启动二进制/安装根目录/`agent.cmd`，或检查 PATH 后重启 DSH |
| 模型列表不全 | 检查代理：Cursor CLI 只读 `HTTPS_PROXY` / `HTTP_PROXY`（含小写）；插件面板的代理设置决定子进程出口 |
| 面板里保存的模型不生效 | 可能锁定了面板模型，或保存的模型只对后续运行生效 |
