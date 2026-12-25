# DSH 自举配置示例

这些片段只演示字段，不是完整 profile；`<...>` 都是占位符。完整说明见 [docs/agents/dsh.md](../../../docs/agents/dsh.md)。

| 文件 | 用途 |
|---|---|
| [ask-acp-profile.yml](ask-acp-profile.yml) | `@miorin/dsh-acp-agents` 0.2.1 的 `deepseek-harness` profile：经 `cmd.exe` 启动 `dsh --profile acp`。 |
| [desktop-mcp-client.yml](desktop-mcp-client.yml) | DSH Desktop 的 MCP client：信箱身份 `dsh`。 |
| [acp-worker-mcp-client.yml](acp-worker-mcp-client.yml) | DSH `acp` profile 的 MCP client：worker 信箱身份 `dsh-worker`。 |
| [ask-dsh-examples.json](ask-dsh-examples.json) | `mcp__dshbridge__ask_dsh` / `mcp__dshbridge__dsh_result` / `mcp__dshbridge__dsh_cancel` 的参数示例（同步、异步、轮询、取消、按 `session_id` 续聊）。 |

环境变量（桥进程读取，不是 DSH 配置）：`DSH_BRIDGE_DSH_BIN` 指向 `@deepseek-ai/dsh/lib/bin.js`，`DSH_BRIDGE_DSH_PROFILE` 默认 `acp`，`DSH_BRIDGE_NODE` 指定启动 dsh 的 node，`DSH_BRIDGE_HOME` 指定共享信箱目录。
