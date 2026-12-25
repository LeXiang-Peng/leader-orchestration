# 成员、运行时与接入（示例适配）

> 本文件按需读取，不常驻主文件。**环境、端口、登录态、可用性会变**：每次派前现场探测，不沿用旧状态；**成本属性不靠探测，读 [cost-policy.json](cost-policy.json)**。下表是常见通道的示例，不是硬性清单；没有的成员可以按第 6 节接入，或在单 Agent 模式下直接用通用通道。

**目录：** 1. 选择顺序 · 2. 成员表 · 3. 状态与启动 · 4. 负载检查 · 5. DSH worker 卡片流程 · 6. 新增成员与接入

## 1. 选择顺序

有额度且空闲时，按“任务匹配 + 成本 + 可验证”选人：

1. 跨文件编码、重构、调试、测试：编码型 Agent（如 Cursor、Qoder CN、OpenCode、DSH worker）。
2. 项目内实现、审查、调研，挂卡续跑：DSH worker（需已注册项目的 leader 会话）。
3. 本机文件整理、文档成稿、界面任务：本机型 Agent（如 WorkBuddy、Marvis）。
4. 网络检索、通用问答、文案初稿：轻量/低额度通道（现场探测，如豆包仅作示例）。
5. 画布、节点、短剧、图像视频生成：领域工具（如 Toonflow）；付费生成工具按 [economy.md](economy.md) 第 6.2 节门禁。
6. 一次性委派：`ask_acp` 或通用子代理通道；可续聊的用对应会话句柄。
7. 单 Agent 能完成的：不必派；直接用本会话工具做（见主文件 §1）。

## 2. 成员表（示例）

| 成员/通道 | 适合 / 不接 | 调用方式 | 启动 / 状态 | 限制 |
|---|---|---|---|---|
| DSH worker | 项目内实现、审查、调研、挂卡常驻可续跑；不接未注册项目 | `create_card` / `spawn_worker` / `message_worker` / `read_worker_session` / `list_workers` | 仅已注册项目的 leader 会话；完成自动唤醒 | DSH 模型额度；挂着 active 卡时不能接别的活 |
| 通用子代理 | 一次性并行、隔离上下文、只读调研 | `subagent` / `cursor_subagent` / `workflow` | 由当前会话启动 | 是否可续聊/可用工具以本会话实际为准 |
| ACP（`ask_acp`） | 一次性委派已配置的 ACP Agent | `ask_acp`（profile 名按现场配置） | 拉起子进程 | 不能 follow-up；追问用同 profile 带上下文重派 |
| WorkBuddy | 本机文件整理、文档成稿、界面任务；不接启停进程、跑命令/测试 | GUI：`wb_gui_status` → `wb_gui_send` → `wb_gui_read`；无界面：`wb_run_agent` / `wb_job_*` | `wb_gui_status`；缺端口用 `wb_gui_relaunch` | 账号/登录现场确认；界面可能卡在待响应请求 |
| 豆包 | 检索、问答、文案初稿；可选做命令压缩或任务页代拟；不接本机文件/命令 | `doubao_status` → `doubao_new_chat` → `doubao_send` → `doubao_read` | `doubao_status`；缺端口用 `doubao_relaunch` | 不能直接读写本机文件；选择器随版本变；**不是强制摘要关** |
| Marvis | 跨应用操作、本机文件任务（实验性）；不接稳定工程长链路 | `marvis_status` → `marvis_send` → `marvis_read`；`marvis_new_chat` | `marvis_launch` | 客户端账号；占位回复以 `marvis_read` 为准 |
| Cursor | 编码：跨文件实现、重构、调试、测试 | `cursor_code`；一次性 `ask_acp` / `cursor_subagent` | CLI/ACP；登录现场探测 | 账号额度；档位见 [economy.md](economy.md) 第 6.1 节 |
| OpenCode | 单文件改动、脚本、快速验证（可无头 CLI） | 信箱 `mcp__dshbridge__send_message(to:"opencode")`（提醒 `mcp__dshbridge__check_inbox`）或 CLI | `scripts/start-member.ps1 -Member opencode`；`mcp__dshbridge__list_agents` 看在线 | 信箱拉取式；认证/模型现场探测 |
| Qoder CN | 桌面 IDE 编码、多文件实现、跑测试、需 GUI 交互；不接无人值守 | 信箱 `mcp__dshbridge__send_message(to:"qoder")`（提醒 `mcp__dshbridge__check_inbox`） | `scripts/start-member.ps1 -Member qoder`；`mcp__dshbridge__list_agents` 看在线 | 无 CLI，需 GUI 会话；工具调用在界面弹确认 |
| Toonflow | 画布/节点编排、短剧、图像视频生成；不接通用编码/文件整理 | `mcp__toonflow__*`（先 `getAppState`） | 保持运行；关闭后从 `<TOONFLOW_HOME>\startupLauncher.exe` 启动 | 默认 provider 无额度时可切其他供应商；切换供应商若改变计费方式，先在 `cost-policy.json` 登记成本属性，未登记按默认免费，不凭供应商名推断；工具缺失时重载对应 MCP |
| 即梦 Agent | 图片/视频生成、创意策划（网页 Agent，按页面实际扣费/扣积分）；不接编码/本机文件 | 专用 Edge CDP + `bridges/jimeng-web` 脚本（`--attach-only` 只验证附加） | 专用 Edge：`--remote-debugging-port=9225 --user-data-dir=<EDGE_PROFILE_DIR>`；登录由用户在页面完成 | 使用前按 [economy.md](economy.md) 第 6.2 节门禁；不能维护任务页，由 leader/助手代拟所属职能任务页 |
| DSH ACP（`mcp__dshbridge__ask_dsh`） | 经桥驱动独立 ACP worker 做编码、调研、审查；可同任务续聊 | `mcp__dshbridge__ask_dsh` → `mcp__dshbridge__dsh_result` / `mcp__dshbridge__dsh_cancel` / `mcp__dshbridge__list_dsh_sessions` | 桥自动起 worker；`mcp__dshbridge__bridge_status` 看状态 | 默认新会话；带 `session_id` 续聊；同一会话串行；与桌面分开计会话、共用账号额度 |

**信箱（OpenCode / Qoder CN 等）**：`mcp__dshbridge__list_agents` 看在线，`mcp__dshbridge__send_message` 投递，`mcp__dshbridge__wait_for_messages` / `mcp__dshbridge__check_inbox` 收回复。以上桥工具实际暴露名以现场工具目录为准（本机为 `mcp__dshbridge__*` 前缀）；裸 `send_message` / `list_agents` 是子代理树工具，不是信箱工具。信箱是拉取模型：消息只入收件箱，不推送唤醒，需对方在会话里查收件箱。

**成本口径（Boss 已指定，结构化于 [cost-policy.json](cost-policy.json)，无需每次重复）：** 派工前按 `members` → `resources` → `defaults.unlistedMembers` 顺序查表；成本属性不靠现场探测。付费工具调用门禁见 [economy.md](economy.md) 第 6.2 节。

**工作清单能力**：L2 任务按 [worklist.md](worklist.md) 第 12 节现场判定成员能否维护所属职能任务页；有文件工具且能回读的通常自维护，网页 Agent 回报事实由 leader 代拟落盘。索引、归档、边界卡由 leader 维护。

## 3. 状态与启动

- 成员不在线时由 leader 自己启动，不让 Boss 去启动。
- 示例启动脚本：`scripts/start-member.ps1 -Member qoder` / `-Member opencode`。脚本会清除继承的 `ELECTRON_RUN_AS_NODE=1`（否则 Electron 成员会按 Node 跑并立即退出），并等待信箱出现存活 pid；已在线直接返回。可执行文件路径不写死：用 `-QoderExe` / `-OpenCodeExe` / `-OpenCodeCliDir` 或环境变量 `LEADER_QODER_EXE` / `LEADER_OPENCODE_EXE` / `LEADER_OPENCODE_CLI_DIR` 指定。
- 其他成员按“启动 / 状态”列操作；端口、进程、登录态每次现场探测。

## 4. 负载检查（Windows 示例）

派重任务或启动重应用前先查：

```powershell
Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory,TotalVisibleMemorySize
Get-CimInstance Win32_Processor | Select-Object LoadPercentage
Get-Process | Where-Object { $_.ProcessName -match 'WorkBuddy|Doubao|Marvis|Cursor|Toonflow|DeepSeek|DSH' } | Select-Object Name,Id,WorkingSet64
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 9222,9223,9333,10588 }
```

可用内存 < 1.5GB 或 CPU > 75% 时不启动新的重 Electron，优先已在运行的轻通道；需要重应用时一次只启一个；负载高时关掉空闲重应用。`FreePhysicalMemory` 单位是 KB（1.5GB ≈ 1572864）。

## 5. DSH worker 卡片流程

仅当已注册项目的 leader 会话成立：

1. `list_worker_models`：不确定 route 时先查，不猜模型 id。
2. `create_card`：记下目标、验收、输出指针。
3. `spawn_worker`：给短 `name`；挂卡则同时给 `cardId` + `slot`（卡须 `active`）。这一步只建会话，不产生模型调用。
4. `message_worker`：投递第一条任务。挂着未完成卡时 `cardId` 必填且一致。
5. 完成靠机制唤醒，不轮询空等；盘点用 `list_workers`；排错用 `read_worker_session`（只读、不唤醒）。
6. 验收通过后把卡片标 `done`（或归档）：槽位自动释放；重开卡片不恢复绑定，需重新指派。

同一轮可连派多个无共享写入的 worker；挂着 `active` 卡的 worker 不能接别的活。

## 6. 新增成员与接入

先做能力探测，再选最薄的接入层；优先复用现成协议与插件，不要每来一个成员就写一套专用插件。

| 成员形态 | 首选接入 | 注意 |
|---|---|---|
| DSH 原生 worker | 项目 `SLOTS.md` 增加角色节；由 leader 工具派工 | 只改 `SLOTS.md`；项目需已注册、当前为 leader 会话 |
| 支持 MCP 的外部 Agent/工具 | 配置型 MCP client bundle（`serverName` + `transport` + 启动参数或 URL） | 凭证放运行时文件/credential，不写进聊天或明文配置 |
| 支持 ACP 的编码 Agent | 通用 ACP 插件（`ask_acp` + 面板） | 在 profile 配置 profiles（含 permission）；不要每 Agent 写专用插件 |
| 只有官方 headless CLI | 复用现有 CLI 桥，只加 command/args | 一条 backend 配置；复用官方登录态，不复制 cookie/token |
| 只有 GUI | CDP 适配（独立小包） | 端口、状态、读、发、启动/恢复、健康检查；选择器版本化，客户端更新后回归 |
| 把 DSH 自身当成员 | DSH 自带 ACP 服务或 MCP | 只暴露标准入口 |

第三方插件是社区工具：安装前核对 DSH 版本与 profile 兼容性，先备份 profile；能用 MCP/ACP 就不自制 CDP 桥。

**新成员入职：** 记录能力档案（接口、启动、登录/额度、能否读写文件/执行命令/启停进程、限制、适合与不适合）→ 最小连接测试 → 最小任务试跑 → 写入项目 `LEADER.md` / `SLOTS.md` → **登记成本属性**：在 `cost-policy.json` 的 `members`/`resources` 中写入 `id`/`name`/`aliases`/`tier`/`billing`/`requiresBudgetConfirmationEachCall`，需要预算确认时同时写入 `budgetGateRef`（或照抄 `defaults.paidMemberWithoutUsage` 的 `billing`/`requiresBudgetConfirmationEachCall`/`budgetGateRef` 三个字段，不是自动继承；未登记按默认免费；Boss 仅指定为付费但未说明使用方式时，按该默认记为按次付费且每次确认预算）→ 登记状态检查与失败转移路径 → 用一轮真实派单验收后固化。
