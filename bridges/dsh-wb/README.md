# dsh-wb

让 DeepSeek Harness（dsh）和 WorkBuddy 互相认识：读它的记忆与技能、把任务交给本机引擎、在 dsh 里和它对话、或通过 CDP 直接操作 WorkBuddy 界面。

> 面向 Windows。作者环境曾验证过 GUI 等能力；无界面 `wb_run_agent` 在 2026-12-19 因未登录返回 `Authentication required`、当时未通过。WorkBuddy / codebuddy / dsh 更新很快，选择器与 CLI 参数都版本敏感，**请按你的版本复测**。本仓库只做了语法检查，没有在真实 WorkBuddy 安装上重新做端到端验证。

## 能做什么

| 能力 | 模块 | 说明 |
|---|---|---|
| 看它记住了什么 | `sync` | 列出、搜索、读取 WorkBuddy 的记忆 / 身份 / 技能 / 计划 / 日志；生成索引；向每日日志追加；同步计划与技能清单镜像 |
| 让它干活 | `bridge` | 无界面：调用本机 `codebuddy -p` 跑任务，拿回结果、用量与 `sessionId`；作业列表 / 轮询 / 终止 |
| 在 dsh 里跟它聊 | `chat` | 侧栏「WB 对话」面板，可走 WB 界面或无界面传输 |
| 直接操作它的界面 | `gui` | 通过 CDP 读/打开 WorkBuddy 会话、发消息、切换模型、调出窗口、带调试端口重启 |

共 25 个工具、15 条 HTTP 路由、1 个 Web 对话面板。模块与配置细节见 [docs/architecture.md](docs/architecture.md)。

## 你需要什么

- Windows（当前实现依赖 `schtasks` / PowerShell / Win32 窗口调用）
- 已安装 dsh 桌面版
- 已安装 WorkBuddy 桌面版（GUI 域）
- 若使用无界面 `bridge` / `chat` 传输：本机有 `codebuddy` CLI（`codebuddyPath` 可指向其可执行文件，默认走 PATH）
- Node.js >= 20（`package.json` 的 engines）；GUI 的 CDP 需要全局 `WebSocket`（Node >= 22.4）或可被导入的 `ws` 包

## 安装

把 `bridges/dsh-wb/` 目录（或打包后的 tgz）作为本地插件/bundle 交给 DSH 插件管理安装；安装后刷新 dsh 页面，左栏会出现 WB 图标。具体安装命令因 DSH 版本而异，以你的 DSH 文档与实际界面为准。

必需文件：`index.js`、`client.js`、`domains/`、`locale/`、`cordis.patch.yml`、`package.json`、`docs/`、`LICENSE`。`package.json` 已声明 `dsh.bundle.patch` 与 web 客户端入口。

## 配置

插件条目 `id: dsh-wb`，`config` 按域分区，省略即用默认值。最小示例：

```yaml
- insert:
    - id: dsh-wb
      name: dsh-wb
      config:
        gui:
          cdpPort: 9223
          workbuddyExe: "<WORKBUDDY_EXE>"
        bridge:
          codebuddyPath: codebuddy
          defaultProfile: readonly
        chat:
          defaultProfile: edits
```

- **`gui.workbuddyExe`**：默认是占位符 `<WORKBUDDY_EXE>`，请改成你机器上 `WorkBuddy.exe` 的绝对路径；也可用环境变量 `DSH_WORKBUDDY_EXE`。若 WorkBuddy 已在运行，重启逻辑会优先使用运行中进程的路径。`gui.workbuddyFlags` 留空时使用默认的调试端口 + 防窗口节流参数。
- **`gui.cdpPort`**：默认 `9223`，需与启动 WorkBuddy 时的 `--remote-debugging-port` 一致。
- **`bridge.codebuddyPath` / `chat.codebuddyPath`**：默认 `codebuddy`（PATH 查找），可填 `codebuddy.exe` 的绝对路径。
- **权限**：`bridge.defaultProfile` 默认 `readonly`（只读），`chat.defaultProfile` 默认 `edits`（可写文件、不能执行命令）。`allowSkipPermissions` 默认 `false`；`full` 档默认不可用。
- 其余键（`allowedCwds`、`defaultCwd`、`defaultModel`、`permissionProfiles`、`skillContext`、`wbHome`、`mnemonHome`、`autoTrigger` 等）见 [docs/architecture.md](docs/architecture.md) 与各域 `domains/*/index.js` 的 `DEFAULTS`。

## 启动 WorkBuddy（GUI 域）

GUI 域要求 WorkBuddy 带调试端口启动。先完全退出 WorkBuddy（托盘也要退），再执行：

```powershell
Start-Process "<WORKBUDDY_EXE>" -ArgumentList "--remote-debugging-port=9223 --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --disable-features=CalculateNativeWinOcclusion"
```

- 直接双击桌面图标不会带这些参数；带参数启动前要先退干净，否则单实例锁可能让参数不生效。
- 如果从 dsh 的 `pwsh` 工具里启动会被进程树回收，可用计划任务拉起（`wb_gui_relaunch` 就是这样做的）：

```powershell
schtasks /create /tn "dsh-wb-debug" /tr "\"<WORKBUDDY_EXE>\" --remote-debugging-port=9223" /sc once /st 23:59 /f
schtasks /run /tn "dsh-wb-debug"
```

- 也可以在 dsh 里调用 `wb_gui_relaunch({ confirm: true })`，或在面板点「启动/重连 WB」：它会结束现有 WorkBuddy，用计划任务带参数重启并等待端口就绪。
- 调试端口只绑定 `127.0.0.1`，但**本机任何进程都能完全控制 WorkBuddy**。不用时关闭 WorkBuddy，或下次不带调试参数启动。

## 无界面模式

> 作者环境 2026-12-19 实测 `wb_run_agent` 返回 `Authentication required. Please use /login command`（exitCode 0 但 result 为 null），当时不可用；本仓库未复测。先完成 `codebuddy` 登录再验证。

`bridge` 域和 `chat` 的「无界面」传输调用 `codebuddy -p`。确认 `codebuddy --version` 可用；找不到时设置 `bridge.codebuddyPath` / `chat.codebuddyPath` 为绝对路径。该通道消耗 `codebuddy` CLI 所配置账号的额度，本插件不读取、不转发你的 API key。

## 工具一览

- **sync（10）**：`wb_list_assets`、`wb_read_asset`、`wb_search`、`wb_build_index`、`wb_append_memory`、`wb_write_log`、`wb_sync_status`、`wb_sync_plan`、`wb_sync_apply`、`wb_mirror_skills`
- **bridge（6）**：`wb_run_agent`、`wb_job_output`、`wb_job_list`、`wb_job_kill`、`wb_bridge_status`、`wb_skill_context`
- **gui（9）**：`wb_gui_status`、`wb_gui_sessions`、`wb_gui_open`、`wb_gui_read`、`wb_gui_send`、`wb_gui_new_task`、`wb_gui_models`、`wb_gui_set_model`、`wb_gui_relaunch`

## 最短验证

1. 语法检查（不需要 WorkBuddy 在运行）：

```powershell
node --check index.js
node --check client.js
node --check domains/bridge/index.js
node --check domains/bridge/wb-runner.js
node --check domains/chat/index.js
node --check domains/chat/wb-lite.js
node --check domains/gui/index.js
node --check domains/gui/wb-gui.js
node --check domains/sync/index.js
node --check domains/sync/sync-core.js
node --check domains/sync/wb-assets.js
```

2. 在 DSH 中加载插件后，先调只读工具：`wb_bridge_status({})` 查看引擎路径与策略；`wb_gui_status({})` 检查 CDP 是否可达（WorkBuddy 需已带端口启动）；`wb_list_assets({})` 列资产（不调用模型）。
3. 需要真发消息的验证由你在测试账号/测试会话里自行完成；本仓库未执行真实消息发送，也没有启动 Electron。逐项记录见 [VERIFICATION.md](VERIFICATION.md)。

## 已知限制

- GUI 域依赖 WorkBuddy 的 DOM 结构、类名与内部页面；升级后选择器可能失效，需要重新核对。
- `wb_gui_read` 只返回当前界面已渲染的消息；长会话的较早消息可能未渲染（虚拟滚动），尚未实现分段滚动收集。
- `wb_gui_send` 是异步的：发送后需用 `wb_gui_read` 轮询回复；流式只是按轮询把文本增量推给面板，不是 token 级事件。
- `bridge` / `chat` 依赖本机 `codebuddy` CLI 的参数与输出格式；版本变化可能不兼容。`full` 权限档（`-y`）默认禁用且未在公开版复测。
- 没有 `cwd` 的 WorkBuddy 历史会话无法在 CLI 侧接续，会自动剔除并计数。
- 客户端半区改动后可能需要完全重启 dsh 桌面端，仅刷新页面不一定生效。

## 许可

MIT，原版权与许可全文见 [LICENSE](LICENSE)。本目录在原作者 MIT 版本基础上做了脱敏与整理。
