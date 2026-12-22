# dsh-bridge-mcp

一个零依赖的 MCP（stdio）服务器，在 **Qoder CN**、**OpenCode** 与 **DeepSeek Harness（dsh）** 之间提供双向通信，供三者同时使用：

- **Qoder / OpenCode → dsh**：通过 ACP 协议（`dsh --profile acp`）真正驱动 dsh 代理：同步提问、异步任务、续聊会话、列会话、取消任务、模型/推理强度切换。
- **dsh ↔ Qoder / OpenCode 代理间信箱**：基于共享文件系统（`~/.dsh-bridge`）的持久化收件箱，各方各自启动一个本 MCP 实例（`--agent qoder` / `--agent opencode` / `--agent dsh`；ACP worker 为 `--agent dsh-worker`）即可互相收发消息。

最短上手：Qoder CN 见 [docs/agents/qoder-cn.md](../../docs/agents/qoder-cn.md)，OpenCode 见 [docs/agents/opencode.md](../../docs/agents/opencode.md)；可直接复制的配置在 [examples/configs/](../../examples/configs/)。

## 架构

```
┌──────────┐  stdio MCP   ┌──────────────────┐  ACP/stdio   ┌──────────────────┐
│  Qoder   │ ───────────▶ │ server.js        │ ───────────▶ │ dsh --profile acp│
│ (qoder)  │ ◀─────────── │ --agent qoder    │ ◀─────────── │  (ACP worker)    │
└──────────┘              └────────┬─────────┘              └──────────────────┘
┌──────────┐  stdio MCP   ┌────────┴─────────┐
│ OpenCode │ ───────────▶ │ server.js        │
│(opencode)│ ◀─────────── │ --agent opencode │
└──────────┘              └────────┬─────────┘
┌──────────┐  stdio MCP   ┌────────┴─────────┐  （由 @deepseek-ai/dsh-mcp-client 启动）
│   dsh    │ ───────────▶ │ server.js        │
│  (dsh)   │ ◀─────────── │ --agent dsh      │
└──────────┘              └──────────────────┘
                                   │  ~/.dsh-bridge/mailbox.json（加锁读写）
```

- 每个 MCP 进程只负责自己的客户端；跨进程状态只有共享目录 `~/.dsh-bridge`（可用 `DSH_BRIDGE_HOME` 覆盖）。
- ACP worker 按需启动，`session/close` 后空闲 10 分钟自动关闭（`DSH_BRIDGE_IDLE_MS` 可调）。
- 各客户端（Qoder、OpenCode、dsh）都没有可被外部调用的推送端点，因此 **信箱消息是拉取模型**：消息进入对方收件箱，对方在下次调用 `check_inbox` / `wait_for_messages`（由提示词触发）时读到。发送侧可用 `send_message` 的 `wait_for_reply_seconds` 或在后续回合用 `wait_for_messages` 等待回复。
- OpenCode（v2.4.3）在后台服务里按项目各起一个 MCP 实例，都以 `opencode` 身份注册（以最后活跃的实例为准）。

## 文件

```
bridges/dsh-bridge-mcp/
├── server.js            # MCP 服务器入口（stdio, JSON-RPC 2.0 按行分隔）
├── lib/
│   ├── config.js        # 配置、dsh 定位、原子写文件
│   ├── log.js           # 日志（~/.dsh-bridge/logs/bridge.log，2MB 轮转）
│   ├── acp.js           # ACP 客户端 + 会话/任务管理（DshService）
│   └── mailbox.js       # 共享信箱（目录锁、原子写、在线状态）
├── test/
│   ├── run-tests.js     # 集成测试（9 组，使用 test/fake-acp.js）
│   ├── fake-acp.js      # 假 ACP 服务器
│   ├── mcp-client.js    # 测试用 MCP 客户端
│   ├── mailbox-hammer.js
│   ├── sdk-compat.js    # 官方 MCP SDK v2 兼容测试（--sdk）
│   ├── real-acp.js      # 真实 dsh ACP 端到端测试（需真实 dsh 与凭据）
│   ├── dsh-overlay.yml          # 给 dsh 配置 MCP client 的 overlay 模板
│   └── dsh-overlay-headless.yml # 含独立 DSH_BRIDGE_HOME 的 headless 测试 overlay
├── README.md
├── LICENSE              # MIT
└── VERIFICATION.md      # 副本上的实际测试记录
```

## 工具列表（9 个）

| 工具 | 用途 | 关键参数 |
| --- | --- | --- |
| `ask_dsh` | 向 dsh 的 ACP worker 提问/派活 | `prompt`（必填）, `cwd`, `session_id`, `model`, `reasoning_effort`（off/low/high/max）, `wait`（默认 true）, `timeout_seconds`（默认 600）, `approve_permissions`（默认 true） |
| `dsh_result` | 查询/等待异步任务结果 | `job_id`, `wait_seconds`（0-300）, `include_thoughts` |
| `dsh_cancel` | 取消运行中的任务 | `job_id` 或 `session_id` |
| `list_dsh_sessions` | 列出活跃与历史会话 | `cwd`, `limit` |
| `send_message` | 给另一个 agent 发信箱消息 | `to`, `message`, `reply_to`, `wait_for_reply_seconds`（0-600） |
| `check_inbox` | 读取自己的收件箱 | `agent`（默认自己）, `unread_only`, `mark_read`, `limit`, `from` |
| `wait_for_messages` | 阻塞等待新消息（最长 600 秒） | `agent`, `timeout_seconds`, `mark_read`, `limit` |
| `list_agents` | 查看已注册 agent 及在线状态 | — |
| `bridge_status` | 桥接自身状态（MCP 客户端、agent、dsh ACP worker、信箱统计） | — |

### 典型用法

Qoder 侧：
1. `ask_dsh(prompt="...", cwd="C:\\path\\to\\repo")` → 返回 dsh 的回答、工具调用摘要、会话 id；下次带 `session_id` 即可续聊。
2. 长任务：`ask_dsh(prompt="...", wait=false)` → 拿 `job_id`，再用 `dsh_result(job_id=..., wait_seconds=60)` 轮询；`dsh_cancel(job_id=...)` 取消。
3. 查看 dsh 是否留了消息：`check_inbox()` 或 `wait_for_messages(timeout_seconds=30)`。
4. 给 dsh 留言：`send_message(to="dsh", message="...", wait_for_reply_seconds=60)`。

OpenCode 侧（工具以 `dshbridge` 命名空间暴露，模型通过 `tools["dshbridge"].<tool>()` 调用）：
1. 同步问 dsh：`dshbridge.ask_dsh({ prompt: "...", timeout_seconds: 90 })`。
2. 收发消息：`dshbridge.send_message({ to: "dsh", message: "..." })`、`dshbridge.check_inbox({})`、`dshbridge.wait_for_messages({ timeout_seconds: 30 })`、`dshbridge.list_agents({})`。
3. 也可与 `qoder`、`dsh-worker` 互发消息。

dsh 侧（通过 `@deepseek-ai/dsh-mcp-client`，工具名带前缀 `mcp__dshbridge__`）：
1. `mcp__dshbridge__send_message(to="qoder" | "opencode" | "dsh-worker", message="...")` → 消息进入对方收件箱。
2. `mcp__dshbridge__check_inbox()` / `mcp__dshbridge__wait_for_messages(timeout_seconds=30)` 读取其他 agent 的消息。
3. 也可调用 `mcp__dshbridge__ask_dsh` 驱动独立的 ACP worker。

## 环境变量

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `DSH_BRIDGE_HOME` | 共享状态目录 | `~/.dsh-bridge` |
| `DSH_BRIDGE_AGENT` | 默认 agent 名（`--agent` 优先） | `agent` |
| `DSH_BRIDGE_IDLE_MS` | ACP worker 空闲关闭时间（毫秒） | `600000` |
| `DSH_BRIDGE_MAX_CONCURRENCY` | 同时运行的 ACP 提示上限 | `4` |
| `DSH_BRIDGE_DSH_BIN` | 指定 dsh `lib/bin.js` 路径 | 自动探测 |
| `DSH_BRIDGE_NODE` | 指定启动 dsh 的 node 可执行文件 | 当前 `process.execPath` |
| `DSH_BRIDGE_DSH_PROFILE` | ACP worker 使用的 dsh profile | `acp` |
| `DSH_BRIDGE_DEBUG` | `1` 时日志同时输出到 stderr | 关闭 |

## 安装配置

本包未发布到 npm，`package.json` 保留 `private: true`，请从本仓库直接运行。前提是已安装 Node.js >= 18 与本仓库源码；本包无第三方依赖，不需要 `npm install`。下面示例中的 `<NODE_EXE>` 替换为 Node.js 可执行文件绝对路径，`<REPO_ROOT>` 替换为本仓库根目录（Windows 反斜杠在 JSON 中写作 `\\`）。

### Qoder CN

编辑 `~/.qoder-cn/settings.json`，在顶层 `mcpServers` 下增加 `dshbridge`（不要设置 `trust`，保留工具调用确认）：

```json
{
  "mcpServers": {
    "dshbridge": {
      "command": "<NODE_EXE>",
      "args": ["<REPO_ROOT>\\bridges\\dsh-bridge-mcp\\server.js", "--agent", "qoder"],
      "timeout": 900000
    }
  }
}
```

修改后需重启 Qoder CN（或重新加载 MCP）才能在新会话中看到 `mcp__dshbridge__*` 工具。Qoder CN 中每次工具调用仍会弹出确认（未配置 `trust`）。完整说明见 [docs/agents/qoder-cn.md](../../docs/agents/qoder-cn.md)。

### OpenCode

编辑全局配置 `~/.config/opencode/opencode.json`（Windows 为 `%USERPROFILE%\.config\opencode\opencode.json`；也可用 `opencode mcp add --global dshbridge -- <NODE_EXE> <REPO_ROOT>\bridges\dsh-bridge-mcp\server.js --agent opencode` 生成）：

```json
{
  "mcp": {
    "servers": {
      "dshbridge": {
        "type": "local",
        "command": [
          "<NODE_EXE>",
          "<REPO_ROOT>\\bridges\\dsh-bridge-mcp\\server.js",
          "--agent",
          "opencode"
        ]
      }
    }
  }
}
```

- 生效/检查：`opencode-cli.exe reload` 后执行 `opencode-cli.exe mcp list`，应显示 `dshbridge` 已连接（不同版本输出可能是 `✓ dshbridge  connected`）。
- OpenCode 桌面版通常安装在 `%LOCALAPPDATA%\Programs\ai.opencode.desktop`，其后台服务 CLI 位于 `%APPDATA%\ai.opencode.desktop\cli\<version>-x64\opencode-cli.exe`；路径随安装方式变化，以本机实际为准。
- 工具在 OpenCode 中通过命名空间暴露：模型调用 `tools["dshbridge"].send_message(...)` 等。
- 完整说明见 [docs/agents/opencode.md](../../docs/agents/opencode.md)。

### DSH Desktop

可选：如需在 DSH Desktop 中使用 `mcp__dshbridge__*` 工具，在 `~/.dsh/profiles/desktop/cordis.patch.yml` 追加：

```yaml
- insert:
    - id: mcp-dshbridge
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: dshbridge
        transport: stdio
        command: '<NODE_EXE>'
        args: ['<REPO_ROOT>\bridges\dsh-bridge-mcp\server.js', '--agent', 'dsh']
        toolCallTimeoutMs: 900000
        startupTimeoutMs: 30000
        toolLoading: eager
```

Desktop 的 `dsh-mcp-client` 启动子进程前会剥离凭据类变量与 `DSH_*` 环境变量，所以身份通过 `--agent dsh` 参数传入，不依赖环境变量。

### dsh ACP / headless / 其他 profile

可选：如需让每次 `ask_dsh` 启动的 ACP worker 也带有 `mcp__dshbridge__*` 工具（可直接给 `opencode` / `qoder` 等留消息或读收件箱），把同样的 `- insert:` 块追加到 `~/.dsh/profiles/acp/cordis.patch.yml`，身份用 `--agent dsh-worker`（避免与 Desktop 的 `dsh` 重名）。其他 profile 同理，注意为每个部署选不冲突的 `--agent` 名。

- 运行中的 ACP worker 只在启动时读取 profile，修改 `acp/cordis.patch.yml` 后需等空闲自动退出（默认 10 分钟）或重启 worker 才会生效。
- `headless` profile 默认禁用 `credentials` 与 `deepseek-account` 插件，直接运行会报 `MISSING_CREDENTIAL`；测试 overlay 中通过 `- id: credentials / disabled: false` 恢复（见 `test/dsh-overlay-headless.yml`）。

## 共享状态与日志

`~/.dsh-bridge/`：

- `mailbox.json`：agent 注册表（`name/instanceId/client/pid/first_seen_at/last_seen_at`）与消息（最多 400 条，正文上限 32768 字符，30 天前离线 agent 清理）。
- `mailbox.lock/`：目录锁（stale 15 秒自动回收），所有写入为临时文件 + 原子重命名。
- `sessions.json`：本机通过 `ask_dsh` 创建/使用的会话记录（`sessionId/cwd/title/createdAt/lastUsedAt`）。
- `logs/bridge.log`：运行日志（超过 2MB 轮转 `.old`）。

## 测试

```powershell
cd <REPO_ROOT>\bridges\dsh-bridge-mcp
npm test                          # 9 组集成测试（假 ACP）
node test/run-tests.js --sdk      # 追加官方 MCP SDK v2 客户端兼容测试
node test/real-acp.js             # 真实 dsh ACP 端到端（会消耗 DeepSeek 配额）
```

`npm test` 只使用 `test/fake-acp.js`，不需要 dsh 凭据、不联网、不消耗配额。`test/real-acp.js` 需要已登录的 dsh 并会消耗 DeepSeek 配额，默认不要运行。

`test/dsh-overlay*.yml` 是模板：普通 `npm test` 不读取它们；如需用 headless dsh 验证，先把其中的 `<NODE_EXE>`、`<REPO_ROOT>` 替换为本机路径，再运行（隔离 `DSH_BRIDGE_HOME` 到 `test\.test-home`，该目录不入库）：

```powershell
& "<NODE_EXE>" `
  "<DSH_BIN>" `
  --profile headless --patch "<REPO_ROOT>\bridges\dsh-bridge-mcp\test\dsh-overlay-headless.yml" --json `
  "Call mcp__dshbridge__list_agents then mcp__dshbridge__send_message to='qoder'."
```

`<DSH_BIN>` 为 `@deepseek-ai/dsh/lib/bin.js` 的绝对路径。本仓库内的实际测试记录见 [VERIFICATION.md](VERIFICATION.md)。

## 已知限制

- 没有推送唤醒：任何一方（qoder / opencode / dsh / dsh-worker）都只在主动调用 `check_inbox` / `wait_for_messages` 时才会看到新消息。要对方及时读取，需要在提示词里让对方查收件箱，或在对方下一次对话开始时先 `check_inbox`。
- OpenCode 的每个项目实例都注册为 `opencode`（后来者覆盖注册信息），多项目并行时在场信息以最后活跃的实例为准；收件箱按名字共享，消息不会丢。
- 通过 `ask_dsh` 驱动的是独立 `dsh --profile acp` 进程，与 Desktop 窗口里的 dsh 会话/登录配额属于同一 DeepSeek 账号（桌面与 ACP 各自计会话）。Desktop 的 `dsh` 与 ACP worker 的 `dsh-worker` 是两个独立进程、两个信箱身份。
- 同一会话同时只允许一个运行中的提示；重复提交会提示使用 `dsh_result` / `dsh_cancel`。
- 权限边界：`ask_dsh` 的 `approve_permissions` 默认为 `true`，会自动对 ACP worker 的权限请求选择 `allow_once`；传 `false` 则全部拒绝并记录在结果 `permissions` 字段。宿主（Qoder CN / OpenCode）对 MCP 工具调用本身的确认是另一层，本插件不修改它；Qoder 示例不设置 `trust`，保留逐次确认。需要严格逐项授权时请显式传 `approve_permissions: false`。
- 修改 Qoder CN 配置后需重启 Qoder CN（或重新加载 MCP）才能在新会话中使用新工具。

## 许可

MIT，见 [LICENSE](LICENSE)。
