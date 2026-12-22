# dsh-wb 架构与配置

`dsh-wb` 把四个域合并成一个 DSH 插件 bundle：25 个工具、15 条 HTTP 路由、1 个 Web 对话面板。各域的配置写在插件条目的 `config` 下，省略任一域即使用该域默认值。

| 域 | 目录 | 工具 | 路由 | 作用 |
|---|---|---:|---:|---|
| `sync` | `domains/sync/` | 10 | 0 | 读取 WorkBuddy 记忆/技能/计划/日志资产，生成索引，向 WB 日志追加，双向同步计划与技能清单镜像 |
| `bridge` | `domains/bridge/` | 6 | 0 | 无界面：调用本机 `codebuddy -p` 执行任务并回收结果、作业管理、四档权限 |
| `gui` | `domains/gui/` | 9 | 11 | 通过 CDP 驱动 WorkBuddy 应用本体：读/开会话、发消息、切模型、恢复窗口、带端口重启 |
| `chat` | `domains/chat/` | 0 | 4 | 对话面板的宿主半区（SSE 流式），配套 `client.js` 浏览器面板 |

工具清单：

- sync：`wb_list_assets`、`wb_read_asset`、`wb_search`、`wb_build_index`、`wb_append_memory`、`wb_write_log`、`wb_sync_status`、`wb_sync_plan`、`wb_sync_apply`、`wb_mirror_skills`
- bridge：`wb_run_agent`、`wb_job_output`、`wb_job_list`、`wb_job_kill`、`wb_bridge_status`、`wb_skill_context`
- gui：`wb_gui_status`、`wb_gui_sessions`、`wb_gui_open`、`wb_gui_read`、`wb_gui_send`、`wb_gui_new_task`、`wb_gui_models`、`wb_gui_set_model`、`wb_gui_relaunch`

路由前缀：`/dsh-wb-gui/*`（state、relaunch、focus、sessions、read、rich、models、model、new-task、open、send）与 `/dsh-wb-chat/*`（info、wb-sessions、wb-transcript、send）。

## 加载与故障域

`index.js` 依次调用四个域的 `apply`，每个域包在 `try/catch` 中并记录失败。四域同属一个插件，一个域在加载期出错仍可能影响整体注册。域内相对 import 保持原样，迁移后各域文件名与导出不变。

## 配置示例

```yaml
- insert:
    - id: dsh-wb
      name: dsh-wb
      config:
        sync:
          writeEnabled: true
          maxPushPerRun: 5
          similarityThreshold: 0.62
          autoTrigger: { enabled: true, minIntervalMs: 300000, refreshSkillsMirror: true }
        bridge:
          codebuddyPath: codebuddy
          defaultProfile: readonly
          defaultModel: deepseek-v4.1-flash
          allowSkipPermissions: false
        gui:
          cdpPort: 9223
          workbuddyExe: "<WORKBUDDY_EXE>"
          restoreWindowOnSend: true
          relaunchWaitMs: 40000
        chat:
          defaultProfile: edits
          defaultModel: deepseek-v4.1-flash
          historyLimit: 20
```

完整默认值见各域 `domains/*/index.js` 顶部的 `DEFAULTS`。常用项：

- **gui**：`cdpPort`（默认 9223）、`workbuddyExe`（默认占位符 `<WORKBUDDY_EXE>`；也可用环境变量 `DSH_WORKBUDDY_EXE`）、`workbuddyFlags`、`restoreWindowOnSend`、`relaunchWaitMs`。若 WorkBuddy 正在运行，重启逻辑优先使用运行中进程的可执行文件路径，否则才用 `workbuddyExe`。
- **bridge**：`codebuddyPath`（默认 `codebuddy`，走 PATH；可填绝对路径）、`defaultCwd`、`allowedCwds`、`defaultProfile`（默认 `readonly`）、`defaultModel`、`allowSkipPermissions`（默认 `false`）、`permissionProfiles`（整对象覆盖，改动请写全）、`skillContext`（整对象覆盖）。
- **chat**：`codebuddyPath`、`defaultCwd`、`defaultProfile`（默认 `edits`）、`defaultModel`、`historyLimit`、`wbProjectsDir`、`cliProjectsDir`、`skillContext`。
- **sync**：`wbHome`（默认 `~/.workbuddy`）、`projectMemoryDirs`、`mnemonHome`（默认 `~/.mnemon`）、`writeEnabled`、`maxPushPerRun`、`similarityThreshold`、`autoTrigger`、各输出路径（默认写到插件目录 `out/`，运行时生成）。

## 安全边界

- 打开 CDP 调试端口时，本机任何进程都能完全控制 WorkBuddy，包括读会话和代发消息。端口只绑定 `127.0.0.1`，局域网不可达；不用时关闭 WorkBuddy 或下次不带调试参数启动。
- `gui` 域不会主动删除或改名 WorkBuddy 数据；`wb_gui_send` 等发送工具会把内容真正发进 WorkBuddy 当前登录账号，按 WorkBuddy 自己的额度计费。
- `bridge`/`chat` 使用本机 `codebuddy` CLI，可能消耗该 CLI 配置的账号额度；本插件不读取、不转发你的 API key。`full` 权限档默认被 `allowSkipPermissions` 闸门禁用。
- `sync` 写回默认只追加到 WorkBuddy 每日日志并先备份（`.bak-dshsync`）；身份类信息不自动写入；命中疑似密钥的内容会拒绝写入。

## 已知限制

- GUI 域依赖 WorkBuddy 的 DOM 结构、类名和内部页面，版本升级后可能失效；选择器需按你的 WorkBuddy 版本复测。
- 无界面域依赖 `codebuddy` CLI 的存在、登录与参数兼容性；未安装时相关工具会返回引擎未找到。作者环境 2026-12-19 的 `wb_run_agent` 因未登录返回 `Authentication required. Please use /login command`（exitCode 0 但 result 为 null），当时未通过；本仓库未复测。
- 对话面板和客户端半区在更新后可能需要完全重启 DSH 桌面端并刷新页面才能加载新代码。
- 本仓库只对源码做了语法检查与脱敏，未对真实 WorkBuddy 安装做端到端复测。
