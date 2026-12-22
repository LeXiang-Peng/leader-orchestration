# OpenCode 接入 dsh-bridge-mcp

把 OpenCode 作为 `opencode` 身份接入 dsh-bridge：通过 `dshbridge` 命名空间调用 dsh-bridge 的 MCP 工具，经 ACP 驱动 DeepSeek Harness（dsh），并与 `qoder`、`dsh`、`dsh-worker` 共享信箱。

## 前提

- Node.js >= 18，且知道其可执行文件绝对路径（下称 `<NODE_EXE>`）。
- 本仓库已克隆到本地（下称 `<REPO_ROOT>`），桥接源码位于 `<REPO_ROOT>\bridges\dsh-bridge-mcp\`；本包零第三方依赖，无需 `npm install`。
- 已安装 OpenCode 桌面版/CLI。
- 仅当要用 `ask_dsh` 驱动 dsh 时：本机已安装并登录 dsh，ACP worker 使用的 profile（默认 `acp`）可用。只使用信箱时不需要 dsh 凭据。

## 配置

编辑 `~/.config/opencode/opencode.json`（Windows：`%USERPROFILE%\.config\opencode\opencode.json`），在 `mcp.servers` 下增加 `dshbridge`。完整可替换示例见 [examples/configs/opencode/opencode.json](../../examples/configs/opencode/opencode.json)：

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

- 把 `<NODE_EXE>` 换成 Node.js 可执行文件绝对路径，把 `<REPO_ROOT>` 换成本仓库根目录；Windows 路径在 JSON 中用 `\\`，也可改用 `/`。
- 若已有其他 MCP 服务器，只把 `dshbridge` 合并进现有 `mcp.servers`，不要整段覆盖。
- `--agent opencode` 是信箱身份，需与对方 `send_message(to="opencode", ...)` 一致。同一台机器上多个 OpenCode 项目实例都会以 `opencode` 注册（见已知限制）。
- 也可用 OpenCode CLI 添加：`opencode mcp add --global dshbridge -- <NODE_EXE> <REPO_ROOT>\bridges\dsh-bridge-mcp\server.js --agent opencode`，然后检查生成的 JSON。

## 验证

1. 确认 `opencode-cli.exe` 可用。桌面版后台服务的 CLI 通常在 `%APPDATA%\ai.opencode.desktop\cli\<version>-x64\opencode-cli.exe`（`<version>` 以本机为准）；若已加入 PATH，可直接用 `opencode-cli.exe`。
2. 执行 `opencode-cli.exe reload`，再执行 `opencode-cli.exe mcp list`，输出中 `dshbridge` 应为已连接状态（不同版本可能显示 `✓ dshbridge  connected`）。
3. 在 OpenCode 会话中确认模型可调用 `dshbridge` 命名空间的工具，例如 `bridge_status`、`list_agents`；身份应为 `opencode`。
4. 可选：在副本目录运行 `npm test`，应看到 9 组集成测试通过（只用假 ACP，不消耗配额）。实际记录见 [bridges/dsh-bridge-mcp/VERIFICATION.md](../../bridges/dsh-bridge-mcp/VERIFICATION.md)。

## 工具调用方式

OpenCode 把 MCP 工具放在 `dshbridge` 命名空间下，模型通过 `tools["dshbridge"].<tool>(...)` 调用，共 9 个：`ask_dsh`、`dsh_result`、`dsh_cancel`、`list_dsh_sessions`、`send_message`、`check_inbox`、`wait_for_messages`、`list_agents`、`bridge_status`。

- 同步问 dsh：`dshbridge.ask_dsh({ prompt: "...", timeout_seconds: 90 })`（可带 `cwd`、`session_id`、`model`、`reasoning_effort`）。
- 异步任务：`dshbridge.ask_dsh({ prompt: "...", wait: false })` → `dshbridge.dsh_result({ job_id, wait_seconds: 60 })` → 必要时 `dshbridge.dsh_cancel({ job_id })`。
- 信箱：`dshbridge.send_message({ to: "dsh", message: "..." })`、`dshbridge.check_inbox({})`、`dshbridge.wait_for_messages({ timeout_seconds: 30 })`、`dshbridge.list_agents({})`。

## 权限确认边界

- OpenCode 对 MCP 工具调用的确认由 OpenCode 自己的权限设置控制；桥接不修改 OpenCode 的配置或权限策略。请在 OpenCode 中保留工具调用确认，不要为 `dshbridge` 放开自动批准。
- `ask_dsh` 的 `approve_permissions` 默认为 `true`：调用后，dsh ACP worker 在其内部发出的权限请求会被自动选择 `allow_once`。如果你希望由自己逐项决定，请显式传 `approve_permissions: false`（此时 worker 的权限请求全部被拒绝，并记录在结果的 `permissions` 字段）。
- 该桥接会以当前用户身份启动本地进程（dsh ACP worker）并读写共享目录，请只给可信的 OpenCode 会话启用。

## 已知限制

- **拉取模型，没有推送唤醒**：OpenCode、Qoder CN、dsh 都没有可被外部调用的推送端点。消息只进入对方收件箱，对方在下次主动调用 `check_inbox` / `wait_for_messages` 时才能读到。要对方及时处理，需要在提示词里让对方查收件箱，或在对方每轮开始时先 `check_inbox`；不要在发送侧无限等待回复。
- OpenCode 的后台服务会按项目各起一个 MCP 实例，都注册为 `opencode`，在线状态以最后活跃的实例为准；收件箱按名字共享，消息不会丢。
- 同一 dsh 会话同时只允许一个运行中的提示；重复提交会提示改用 `dsh_result` / `dsh_cancel`。
- `ask_dsh` 驱动的是独立的 `dsh --profile acp` 进程，与 DSH Desktop 的会话分开计数，但使用同一 DeepSeek 账号的额度。ACP worker 的信箱身份是 `dsh-worker`，不是 `dsh`。
- 本仓库文档与测试没有对真实 OpenCode 安装做端到端验证；不同版本的配置字段、CLI 输出和工具命名空间可能有差异，以实际为准。
- 修改配置后需执行 `opencode-cli.exe reload`（或重启 OpenCode）才会加载新的 MCP 服务器。
