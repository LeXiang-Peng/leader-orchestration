# Cursor 配置示例

这些片段只演示字段，不是完整 profile；`<...>` 都是占位符，换成自己的绝对路径或值后再用。说明见 [docs/agents/cursor.md](../../../docs/agents/cursor.md)。

| 文件 | 用途 |
|---|---|
| [acp-profile.yml](acp-profile.yml) | `@miorin/dsh-acp-agents` 0.2.1 的 `cursor-agent` profile：Windows 用 `cmd.exe /d /c` 包装 `.cmd`，并带 `--trust acp`。 |
| [dsh-cursor-dev.yml](dsh-cursor-dev.yml) | `dsh-cursor-dev` 0.12.16 的可选配置覆盖（`command`、并发、子会话深度）。 |
| [ask-acp-example.json](ask-acp-example.json) | 一次 `ask_acp` 调用的参数（同步 `wait: true`；省略 `wait` 则异步）。 |
| [cursor-code-example.json](cursor-code-example.json) | 首次 `cursor_code` 调用参数。 |
| [cursor-code-followup.json](cursor-code-followup.json) | 同一 `sessionLabel` + `continueSession: true` 的显式续聊。 |

两条 Cursor 通道互不替代：`ask_acp` 是一次性 ACP 子代理（不能 follow-up），`cursor_code` 支持按 `sessionLabel` 显式续聊。别把两边的配置混用。
