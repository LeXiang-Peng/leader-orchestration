# WorkBuddy 接入 dsh-wb

把 DeepSeek Harness（dsh）和本机 WorkBuddy 桌面端连起来：读/写 WorkBuddy 的记忆与技能资产、把任务交给本机 `codebuddy` 无界面引擎、在 dsh 里打开「WB 对话」面板，或通过 CDP 直接操作 WorkBuddy 界面。插件说明见 [bridges/dsh-wb/README.md](../../bridges/dsh-wb/README.md)，架构与配置见 [docs/architecture.md](../../bridges/dsh-wb/docs/architecture.md)，验证记录见 [VERIFICATION.md](../../bridges/dsh-wb/VERIFICATION.md)。

## 前提

- Windows；已安装 dsh 桌面版与 WorkBuddy 桌面版。
- GUI（CDP）域：知道 `WorkBuddy.exe` 的绝对路径（下称 `<WORKBUDDY_EXE>`），并让 WorkBuddy 带调试端口启动（默认 `9223`）。
- 无界面（`bridge` 域与 `chat` 无界面传输）：本机有 `codebuddy` CLI，默认从 PATH 查找；可用 `codebuddyPath` 指向其绝对路径（下称 `<CODEBUDDY_EXE>`）。
- Node.js：`package.json` 要求 `>=20`；CDP 需要全局 `WebSocket`（Node >= 22.4）或可导入的 `ws`。
- 本插件已作为 DSH 本地插件/bundle 安装，且 `client.js`、`domains/`、`locale/` 随包存在（见 [README](../../bridges/dsh-wb/README.md)）。

## 配置（按域分区）

插件条目 `id: dsh-wb`，`config` 省略任一域即用默认值。最小示例：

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

- `gui.workbuddyExe` 默认是占位符 `<WORKBUDDY_EXE>`，也可用环境变量 `DSH_WORKBUDDY_EXE`；WorkBuddy 已在运行时优先取运行中进程路径。`gui.cdpPort` 默认 `9223`。
- `bridge.codebuddyPath` / `chat.codebuddyPath` 默认 `codebuddy`（PATH），可填 `<CODEBUDDY_EXE>`。
- 权限：`bridge.defaultProfile` 默认 `readonly`，`chat.defaultProfile` 默认 `edits`；`allowSkipPermissions` 默认 `false`，`full` 档默认不可用。其余键见插件文档与各域 `DEFAULTS`。

## 启动方式

### GUI 模式（CDP 端口）

先完全退出 WorkBuddy（托盘也退），再启动：

```powershell
Start-Process "<WORKBUDDY_EXE>" -ArgumentList "--remote-debugging-port=9223 --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --disable-features=CalculateNativeWinOcclusion"
```

- 直接双击桌面图标不带这些参数；带参数启动前需先退干净，避免单实例锁让参数不生效。
- 若从 dsh 的 `pwsh` 里启动会被进程树回收，可用计划任务或调用 `wb_gui_relaunch({ confirm: true })`；面板在「CDP 未连」时也会提供「启动/重连 WB」按钮。`wb_gui_relaunch` 会结束现有 WorkBuddy、用计划任务带参数重启并等待端口就绪。
- 调试端口只绑 `127.0.0.1`，但本机任何进程都能借它完全控制 WorkBuddy；不用时关闭 WorkBuddy 或下次不带调试参数启动。

### 无界面模式（codebuddy CLI）

- **作者环境历史状态（2026-12-19）**：`wb_run_agent` 因未登录返回 `Authentication required. Please use /login command`（exitCode 0 但 result 为 null），当时不可用；本仓库未复测。请先完成 `codebuddy` 登录再验证该通道。
- `bridge` 域通过本机 `codebuddy -p` 执行任务（`wb_run_agent` 等），任务不在 WorkBuddy 界面里显示。
- 对话面板的「传输方式」可切到「无界面」，走 `chat` 域的 `/dsh-wb-chat/*` 流式路由。
- 确认 `codebuddy --version` 可用；若 dsh 进程 PATH 未刷新，在配置里把 `bridge.codebuddyPath` / `chat.codebuddyPath` 设为 `<CODEBUDDY_EXE>`。
- 该通道消耗 `codebuddy` CLI 所配置账号的额度；本插件不读取、不转发你的 API key。

## DSH 工具名（25 个）

- **sync（10）**：`wb_list_assets`、`wb_read_asset`、`wb_search`、`wb_build_index`、`wb_append_memory`、`wb_write_log`、`wb_sync_status`、`wb_sync_plan`、`wb_sync_apply`、`wb_mirror_skills`
- **bridge（6）**：`wb_run_agent`、`wb_job_output`、`wb_job_list`、`wb_job_kill`、`wb_bridge_status`、`wb_skill_context`
- **gui（9）**：`wb_gui_status`、`wb_gui_sessions`、`wb_gui_open`、`wb_gui_read`、`wb_gui_send`、`wb_gui_new_task`、`wb_gui_models`、`wb_gui_set_model`、`wb_gui_relaunch`

HTTP 路由前缀：`/dsh-wb-gui/*`（11 条）与 `/dsh-wb-chat/*`（4 条），供面板浏览器半区调用。

## 最短验证

```powershell
node --check bridges/dsh-wb/index.js
node --check bridges/dsh-wb/client.js
node --check bridges/dsh-wb/domains/sync/index.js
node --check bridges/dsh-wb/domains/bridge/index.js
node --check bridges/dsh-wb/domains/gui/index.js
node --check bridges/dsh-wb/domains/chat/index.js
```

在 dsh 加载插件后先调只读工具：

1. `wb_bridge_status({})` → 查看引擎路径、版本、默认 cwd、权限策略与台账路径。
2. `wb_gui_status({})` → 检查 CDP 是否可达（WorkBuddy 需已带端口启动）。
3. `wb_list_assets({})` → 列出 WorkBuddy 记忆/技能/计划等资产（只读，不调模型）。
4. 发送/写入类工具请在测试账号、测试会话或副本数据上自行验证；本仓库未执行真实发送、写入或 Electron 启动。

## 已知限制

- GUI 域依赖 WorkBuddy 当前 DOM 结构、类名与内部页面，版本升级后选择器可能失效。
- `wb_gui_read` 只返回当前界面已渲染的消息，长会话较早内容可能因虚拟滚动未渲染；流式是轮询界面增量，不是 token 级事件。
- 无界面域依赖 `codebuddy` CLI 的存在、参数与输出格式；`full` 权限档默认禁用且未在公开版复测。
- 没有 `cwd` 的 WorkBuddy 历史会话无法在 CLI 侧接续，会被剔除并计数。
- 客户端半区改动后可能需要完全重启 dsh 桌面端，仅刷新页面不一定生效。
- 作者环境曾验证过 GUI 域等能力，但无界面域 2026-12-19 因未登录未通过；版本敏感，本仓库只做了语法检查、ESM 导入与隐私扫描，未在真实 WorkBuddy 上复测。
