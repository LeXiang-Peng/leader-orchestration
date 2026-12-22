# 权限与确认：少点按钮的代价

> **维护者本人已开启。** 本仓库维护者在自己机器的 DSH Desktop profile 中，把默认权限预设设为 `danger-full-access`，并让该预设使用 `approval: never`；ACP 成员配置也设为 `permission: allow` / `sessionPermission: allow`。这样跑多 Agent 编排时不会反复弹确认。**这不是本仓库的推荐默认，也不替任何使用者开启。其他人请自行评估风险后决定。**

## 为什么要开

leader 的工作是拆任务、派工、看证据、验收；如果每次读写文件、执行命令、调用 ACP 子代理都要停下手点确认，多轮编排会被切碎，成员也会卡在权限请求上。把这些确认策略提前写成 profile 配置，比每轮手动点击更可控：你知道哪些层放开了，也能一次收紧。

本仓库的公开模板仍保留保守默认（例如 ACP 示例 `permission: reject`、`sessionPermission: ask`）。**开启与否由你决定，不是上手前提。**

## DSH 主会话：最高权限预设

在 `<DSH_HOME>/profiles/<PROFILE>/cordis.patch.yml` 中配置权限预设。下面是维护者桌面 profile 使用的结构（DSH `0.3.0-rc.4`，以你的版本实际 schema 为准）：

```yaml
- id: permission
  name: "@deepseek-ai/dsh-permission-presets"
  config:
    presets:
      read-only:
        sandbox: read-only
        approval: ask
      workspace-write:
        sandbox: workspace-write
        approval: ask
      danger-full-access:
        sandbox: danger-full-access
        approval: never
    defaultPreset: danger-full-access
```

- `sandbox: danger-full-access`：文件与命令访问不再限制在工作区/临时目录。
- `approval: never`：不再为每次工具调用弹出确认；这正是“少点按钮”的来源。
- `defaultPreset`：新会话使用的默认预设；改完配置后重启/重载 DSH，并**新开一个会话**确认生效。已有会话可能仍保留原来的权限选择。
- 若 profile 里已经有 `- id: permission` 条目，请合并，不要重复添加同一个 id。

## 其他层的确认开关

DSH 主会话只是第一层；子 Agent 和桥各自还有确认策略。不要把它们混在一起判断“为什么还在弹窗”。

| 层 | 配置 | 维护者环境 | 注意 |
|---|---|---|---|
| DSH 主会话工具 | `permission` 预设的 `sandbox` / `approval` | `danger-full-access` + `never` | 影响整个 profile 的新会话，不是单个任务 |
| ACP 子代理（`ask_acp`） | `@miorin/dsh-acp-agents` 的 `permission` / `sessionPermission` | `allow` / `allow` | 保守模板为 `reject` / `ask`；见 [Cursor](agents/cursor.md) 与 [DSH 自身](agents/dsh.md) |
| 桥的 `ask_dsh` | `approve_permissions` | 默认 `true`（自动选 `allow_once`） | 传 `false` 则拒绝 ACP 权限请求并记录；见 [桥 README](../bridges/dsh-bridge-mcp/README.md) |
| Qoder CN 的 MCP 工具调用 | Qoder 自己的确认设置 | 未设置 `trust`，保留确认 | 不要为了省事直接关闭，除非你信任该会话与工作区 |
| WorkBuddy 无界面/桥 | `allowSkipPermissions`、权限档 | 维护者环境曾开启跳过确认 | 默认 `readonly` / `edits` 更保守；见 [WorkBuddy](agents/workbuddy.md) |

**这些都不是沙箱。** `permission: reject` 也只回答子 Agent 主动发来的权限请求，不能阻止子 Agent 在自身策略内直接执行的操作。

## 代价与适用边界

- 只在你信任的工作区、成员和 Agent 上使用最高权限；不要在日常浏览不可信仓库的 profile 里长期保持。
- `approval: never` 意味着 DSH 不会在命令/写入前停下来问你；一次错误命令可以直接落盘。保留版本控制、备份和可回滚的写域。
- 子 Agent 以当前用户身份运行；放开 DSH 预设不等于限制住它。对不可信 Agent 应改用 `read-only` / `workspace-write`，或单独的隔离 profile。
- 公开仓库里不要提交真实的 `cordis.patch.yml`；这里只给配置结构，不含任何个人路径或凭据。

## 回滚

把 `defaultPreset` 改回 `workspace-write`（或 `read-only`），并把 ACP 的 `permission` / `sessionPermission` 改回 `reject` / `ask`，重启/重载 DSH 后新开会话。若只想临时收回，直接在 DSH 的权限预设里切回保守档。

## 怎么确认生效

1. 新开一个 DSH 会话，查看当前权限预设是否为 `danger-full-access`。
2. 运行一条无害命令，确认不再出现 DSH 工具确认。
3. 如果仍然弹窗，按上表逐层查：ACP profile 的 `permission`、`ask_dsh` 的 `approve_permissions`、Qoder CN 的 MCP 工具确认、WorkBuddy 的权限档，或你当前会话还保留着旧预设。

再次说明：**维护者本人已开启这套最高权限设置；其他人请自行考虑是否开启，以及开到哪一层。**
