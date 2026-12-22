# Qoder CN 接入 dsh-bridge-mcp

把 Qoder CN 作为 `qoder` 身份接入 dsh-bridge：既可以通过 `ask_dsh` 经 ACP 驱动 DeepSeek Harness（dsh），也可以与 `opencode`、`dsh`、`dsh-worker` 通过共享信箱互发消息。

## 前提

- Node.js >= 18，且知道其可执行文件绝对路径（下称 `<NODE_EXE>`）。
- 本仓库已克隆到本地（下称 `<REPO_ROOT>`），桥接源码位于 `<REPO_ROOT>\bridges\dsh-bridge-mcp\`；本包零第三方依赖，无需 `npm install`。
- 已安装 Qoder CN。
- 仅当要用 `ask_dsh` 驱动 dsh 时：本机已安装并登录 dsh，ACP worker 使用的 profile（默认 `acp`）可用。只使用信箱时不需要 dsh 凭据。

## 配置

编辑 `~/.qoder-cn/settings.json`（Windows：`%USERPROFILE%\.qoder-cn\settings.json`），在顶层 `mcpServers` 下增加 `dshbridge`。完整可替换示例见 [examples/configs/qoder-cn/mcp.json](../../examples/configs/qoder-cn/mcp.json)：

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

- 把 `<NODE_EXE>` 换成 Node.js 可执行文件绝对路径，把 `<REPO_ROOT>` 换成本仓库根目录；Windows 路径在 JSON 中用 `\\`，也可改用 `/`。
- 不要设置 `trust`（或任何跳过确认的字段）：保留 Qoder CN 对每次工具调用的确认。
- 若已有其他 MCP 服务器，只把 `dshbridge` 合并进现有 `mcpServers`，不要整段覆盖。
- `--agent qoder` 是信箱身份，需与对方 `send_message(to="qoder", ...)` 一致；`timeout` 调大是为了给 `ask_dsh` 的长任务留时间。

## 验证

1. 保存配置后重启 Qoder CN（或执行重新加载 MCP 的入口）。
2. 新建会话，确认工具列表出现 `dshbridge` 的 9 个工具（以 `mcp__dshbridge__` 为前缀）：`ask_dsh`、`dsh_result`、`dsh_cancel`、`list_dsh_sessions`、`send_message`、`check_inbox`、`wait_for_messages`、`list_agents`、`bridge_status`。
3. 调用 `mcp__dshbridge__bridge_status` 或 `list_agents` 确认桥接已启动且身份为 `qoder`。
4. 可选：在副本目录运行 `npm test`，应看到 9 组集成测试通过（只用假 ACP，不消耗配额）。实际记录见 [bridges/dsh-bridge-mcp/VERIFICATION.md](../../bridges/dsh-bridge-mcp/VERIFICATION.md)。

## 使用要点

- 同步提问：`mcp__dshbridge__ask_dsh(prompt="...", cwd="<REPO_ROOT>")`，结果里的 `session_id` 可用于续聊。
- 长任务：`ask_dsh(prompt="...", wait=false)` 拿 `job_id`，再用 `dsh_result(job_id=..., wait_seconds=60)` 轮询，`dsh_cancel` 取消。
- 信箱：`send_message(to="dsh", message="...")`、`check_inbox()`、`wait_for_messages(timeout_seconds=30)`、`list_agents()`。

## 权限确认边界

- Qoder CN 对 MCP 工具调用的确认由 Qoder CN 自己控制；本示例不配置 `trust`，因此每次调用仍需你在 Qoder CN 中确认。桥接不修改 Qoder 的权限设置。
- `ask_dsh` 的 `approve_permissions` 默认为 `true`：调用后，dsh ACP worker 在其内部发出的权限请求会被自动选择 `allow_once`。如果你希望由自己逐项决定，请显式传 `approve_permissions: false`（此时 worker 的权限请求全部被拒绝，并记录在结果的 `permissions` 字段）。
- 该桥接会以当前用户身份启动本地进程（dsh ACP worker）并读写共享目录，请只给可信的 Qoder 会话启用。

## 已知限制

- **拉取模型，没有推送唤醒**：Qoder CN、OpenCode、dsh 都没有可被外部调用的推送端点。消息只进入对方收件箱，对方在下次主动调用 `check_inbox` / `wait_for_messages` 时才能读到。要对方及时处理，需要在提示词里让对方查收件箱，或在对方每轮开始时先 `check_inbox`；不要在发送侧无限等待回复。
- 同一 dsh 会话同时只允许一个运行中的提示；重复提交会提示改用 `dsh_result` / `dsh_cancel`。
- `ask_dsh` 驱动的是独立的 `dsh --profile acp` 进程，与 DSH Desktop 的会话分开计数，但使用同一 DeepSeek 账号的额度。ACP worker 的信箱身份是 `dsh-worker`，不是 `dsh`。
- 本仓库文档与测试没有对真实 Qoder CN 安装做端到端验证；以上接入步骤基于插件协议与 Qoder CN 的 MCP 配置格式。若版本不同，以 Qoder CN 实际工具命名和配置界面为准。
- 修改配置后必须重启 Qoder CN（或重新加载 MCP），运行中的会话不一定立即出现新工具。
