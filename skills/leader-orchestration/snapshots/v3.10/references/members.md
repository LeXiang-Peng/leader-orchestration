# 成员、运行时与接入

> 本文件按需读取，不常驻主文件。环境、端口和登录态会变：每次派前现场探测，不沿用旧状态。

**目录：** 1. 选择顺序 · 2. 成员表（含即梦参考图门禁） · 3. Marvis 控制 · 4. Windows 负载检查 · 5. DSH worker 卡片流程 · 6. 新增成员 Agent 与接入

## 1. 选择顺序

有额度且空闲时：

1. 跨文件编码、重构、调试、测试：Cursor（主力）；备选 Qoder CN（桌面 IDE）→ OpenCode（轻量/无头）→ DSH worker。
2. 项目内实现、审查、调研，挂卡续跑：DSH worker。
3. 本机文件整理、文档成稿、界面任务：WorkBuddy；启停进程/跑命令由 DSH 宿主 shell 做。
4. 网络检索、通用问答、文案：豆包。
5. 跨应用操作、本机文件任务：Marvis（实验性）。
6. 画布、节点、短剧、图像视频：Toonflow；内置 Agent 用 `providerId:"deepseek"`、`modelId:"deepseek-flash"`。
7. 图片/视频生成、创意策划：即梦 Agent（网页模式，专用 Edge CDP 9225）；使用前先过下方「即梦参考图门禁」。
8. 一次性委派：`ask_acp`（`cursor-agent` / `deepseek-harness`）。

豆包另承担两个固定辅助职责：**每次 leader 命令的摘要**、**不能自维护成员所属职能任务页的代拟**。它是辅助角色，不因此成为任务 owner。

## 2. 成员表

| 成员 | 能力边界（适合 / 不接） | 调用方式 | 启动 / 在线 | 限制与额度 |
|---|---|---|---|---|
| WorkBuddy | 本机文件整理、文档成稿、界面任务；不接启停进程、跑命令/测试 | GUI：`wb_gui_status` → `wb_gui_send` → `wb_gui_read`；无界面：`wb_run_agent` / `wb_job_*` | `wb_gui_status`；缺端口用 `wb_gui_relaunch`（9223） | WorkBuddy 账号；沙箱内不能启进程；界面可能卡「待响应请求」；无界面需 `codebuddy` 登录；重启后先 `wb_gui_sessions` → `wb_gui_open` |
| 豆包 | 网络检索、通用问答、文案初稿；**命令摘要、不能自维护成员所属职能任务页的代拟**；不接本机文件、仓库、命令 | `doubao_status` → `doubao_new_chat` → `doubao_send` → `doubao_read` | `doubao_status`；缺端口用 `doubao_relaunch`（9222） | 豆包客户端账号；不能直接读写本机文件，代拟任务页时由 leader 传原文并核验落盘；选择器随版本变 |
| Marvis | 跨应用操作、本机文件任务、日常助理（实验性）；不接稳定编码/工程长链路 | `marvis_status` → `marvis_send` → `marvis_read`；`marvis_new_chat` | `marvis_launch`（CDP 9333）；进程与服务控制见本文「Marvis 控制」 | Marvis 客户端账号；`marvis_send` 可能先返回「等待模型响应」占位，以 `marvis_read` 为准 |
| Cursor | 主力编码：跨文件实现、重构、调试、测试；不接纯检索/文案 | `cursor_code`；一次性 `cursor_subagent` | Cursor Agent CLI；登录失效用 `agent login` | Cursor 账号；父模型与 Cursor 模型分开；推理等级与上下文见 [context-and-budget.md](context-and-budget.md) |
| OpenCode | 备选编码：单文件改动、脚本、快速验证（可无头 CLI）；不接大型重构 | `mcp__dshbridge__send_message(to:"opencode")`（提醒 `check_inbox`）；或 `opencode-cli run` | 本技能 `scripts/start-member.ps1 -Member opencode`；`mcp__dshbridge__list_agents` 看 online | OpenCode 账号；信箱拉取式；每个项目的 MCP 实例都注册为 `opencode`；认证与模型用 `opencode-cli auth list` / `models` 现场探测 |
| Qoder CN | 桌面 IDE 编码：多文件实现、跑测试、需 GUI 交互的任务；不接无人值守/纯 CLI | `mcp__dshbridge__send_message(to:"qoder")`（提醒 `check_inbox`） | 本技能 `scripts/start-member.ps1 -Member qoder`；`mcp__dshbridge__list_agents` 看 online | Qoder CN 账号；无 CLI，需 GUI 会话；工具调用在界面弹确认 |
| Toonflow | 画布/节点编排、短剧、图像视频生成；不接通用编码/文件整理 | `mcp__toonflow__*`（先 `getAppState`） | 保持 Toonflow 运行（MCP 10588）；关闭后从 Toonflow 安装目录的 `startupLauncher.exe` 启动 | 默认 provider 无额度时用 DeepSeek 自定义供应商 `deepseek`（`deepseek-flash` / `deepseek-v4-pro`）；工具缺失时重载 `dsh-toonflow-mcp`；`openProject` 的 target 只传 `connectionId` |
| 即梦 Agent | 图片/视频生成、创意策划（网页 Agent，按页面实际扣费/消耗积分）；不接编码/本机文件 | 专用 Edge CDP 9225 + `jimeng-enter-agent.mjs` / `jimeng-send-test.mjs`（`--image` 可重复；`--attach-only` 只验证附加） / `cdp-eval.mjs` | 专用 Edge：`--remote-debugging-port=9225 --user-data-dir=<EDGE_PROFILE_DIR>`（独立配置目录，不写死本机路径）；登录由用户在页面完成 | **使用前必过下方「即梦参考图门禁」**；官方 CLI 受会员限制；首页数秒后跳转，需立即点「Agent 模式」；输入框 `[contenteditable="true"][aria-label="提示词"]`，提交 `button[aria-label="生成"]`；**不能维护任务页，走豆包代拟其所属职能任务页（如美术）** |
| DSH worker | 项目内实现、审查、调研（挂卡常驻可续跑）；不接跨项目/未注册项目 | `create_card` / `spawn_worker` / `message_worker` / `read_worker_session` / `list_workers` / `list_worker_models` | 仅已注册项目的 leader 会话（主文件「开工快照与派前检查」） | DSH 模型额度；完成自动唤醒，不空等 `wait_agent` |
| ACP（`ask_acp`） | 一次性委派已装 ACP Agent（cursor-agent / deepseek-harness）做编码、调研、审查；不接多轮追问（同 profile 重派） | `ask_acp`（profile `cursor-agent` / `deepseek-harness`）；UI ACP 面板多轮 | `ask_acp` 拉起子进程 | 只接入已配置且信任的 profile；一次问答不能 follow-up，追问用同 profile 重新委派；permission/sessionPermission `allow` |
| DSH ACP（`ask_dsh`） | 经 dsh-bridge-mcp 驱动独立 `dsh --profile acp` worker 做编码、调研、审查；可同任务续聊 | `mcp__dshbridge__ask_dsh` → `dsh_result` / `dsh_cancel` / `list_dsh_sessions` | 桥自动起 worker；`mcp__dshbridge__bridge_status` 看状态 | 默认新会话；带 `session_id` 续聊（任务内）；同一会话串行，忙时等 `dsh_result` 或 `dsh_cancel`；空闲 10 分钟关 worker，可 resume；`approve_permissions` 默认 true；与 Desktop 分开计会话、共用账号额度 |

### 即梦参考图门禁（先问 Boss；先保准确，再选最经济模式）

使用即梦网页 Agent 前，leader 必须先完成本门禁；未完成不发送、不预生成参考图。**先保证准确：**先确认目标、验收、参考图/提示词足以准确满足要求；在此前提下再选更经济的模式，不能为省钱牺牲准确性。

1. **先问 Boss（`ask_user_question`）**：给两个选项 `1. 有参考图` / `2. 无参考图`。Boss 已在本轮明确回答时，可复述确认而不重复问；不得替 Boss 选。
2. **有参考图**：请 Boss 提供图片/路径；收到后复述文件清单、用途与张数，等 Boss 明确「确认无误」后才开工；确认前不发送。之后先确认提示词/参考图足以准确满足验收，再在可行方案中选更经济的方式，不额外加图。
3. **无参考图**：
   - 先判断纯文字能否准确满足验收：能 → 只用纯文字，不生成、不附加参考图。
   - 不能或确需参考图（如角色一致性、构图/风格约束）→ 可让豆包生成参考图用于参考；leader 先核对内容、尺寸与文件可读性，并记录来源为「豆包生成」，不得写成 Boss 提供。
4. **准确性确认后再控成本**：确认提示词/参考图足以准确满足验收后，真实发送按页面实际扣费（可能消耗积分）；先用 `jimeng-send-test.mjs --attach-only --image <path>` 只验证参考图附加，不提交提示词；再设发送次数/预算上限。同一失败不反复重试，到限即停并回报 Boss。
5. **任务页记录**：Boss 选择（有/无参考图）、参考图来源与张数、确认状态、模式（纯文字/文字+参考图）、发送次数/预算、未验证项。缺 Boss 选择或 Boss 提供图未确认 → 不启动即梦。

**信箱（OpenCode / Qoder CN）**：`mcp__dshbridge__list_agents` 看在线，`send_message` 投递，`wait_for_messages` / `check_inbox` 收回复。信箱是拉取模型：消息只入收件箱，不推送唤醒，必须让对方在会话里 `check_inbox`。

**工作清单能力**：工作清单按职能划分、按任务分页（`worklists/<function>.md` 索引 + `worklists/<function>/<T-id>.md` 任务页）；派前按 [worklist.md](worklist.md) 的四个条件现场判定该成员能否维护**所属职能的任务页**。有文件工具且能回读核验的成员通常自维护；豆包、即梦等不能直接读写任务页的成员走豆包代拟 + leader 落盘。索引、归档、边界卡由 leader 维护。豆包自己的任务页也在其所属职能中照此办理。不能因为成员是网页 Agent 就省略任务页义务；它必须回报有证据的改动事实。

**启动**：成员不在线时由 leader 自己启动，不要让 Boss 去启动。`scripts/start-member.ps1 -Member qoder` / `-Member opencode` 会清除继承的 `ELECTRON_RUN_AS_NODE=1`（否则 Electron 成员会按 Node 跑并立即退出），等 `~/.dsh-bridge/mailbox.json` 出现存活 pid；已在线直接返回。可执行文件路径不写死：用 `-QoderExe` / `-OpenCodeExe` / `-OpenCodeCliDir` 或环境变量 `LEADER_QODER_EXE` / `LEADER_OPENCODE_EXE` / `LEADER_OPENCODE_CLI_DIR` 指定，脚本帮助里有占位示例。其他成员按「启动 / 在线」列操作。

## 3. Marvis 控制

Marvis 可完全控制：启动、派任务、读回复、新对话、结束进程、重启、停启服务。

- **启动 / 状态**：`marvis_launch` → CDP 9333；`marvis_status` 看 composer，`marvis_read` 读对话。
- **派任务**：`marvis_send`；reply 若停在「等待模型响应」，继续用 `marvis_read` 取最终回复。`marvis_new_chat` 开新对话。
- **结束进程**：默认权限 `Stop-Process` 被拒；用 `Start-Process powershell -Verb RunAs` 提权后结束 `Marvis.exe` / `MarvisHost.exe` / `MarvisAgent.exe` / `MarvisMCP.exe`（`MarvisSvr` 服务仍在）。
- **重启**：结束后 `marvis_launch` 重新拉起，`marvis_status` 确认 CDP 恢复。
- **服务**：提权后 `Stop-Service MarvisSvr -Force` / `Start-Service MarvisSvr`；停服务期间 Marvis 页面仍可操作。

## 4. Windows 负载检查

派重任务或启动 Electron 前先查：

```powershell
Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory,TotalVisibleMemorySize
Get-CimInstance Win32_Processor | Select-Object LoadPercentage
Get-Process | Where-Object { $_.ProcessName -match 'WorkBuddy|Doubao|Marvis|Cursor|Toonflow|DeepSeek|DSH' } | Select-Object Name,Id,WorkingSet64
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 9222,9223,9333,10588 }
```

阈值与动作：

| 条件 | 动作 |
|---|---|
| 可用内存 < 1.5GB 或 CPU > 75% | 不启动新的重 Electron；优先已在运行的 Agent / CLI |
| 需要重应用 | 一次只启一个；先查已有端口/进程/内存。豆包、WorkBuddy、Marvis、Toonflow 都算重应用 |
| 负载已高 | 关掉空闲重应用（Marvis 进程需管理员提权才能结束） |

`FreePhysicalMemory` 单位是 KB（1.5GB ≈ 1572864）。CPU 采样是否即时需现场探测。轻重排序：CLI / 已运行 GUI 对话 < Cursor CLI 编码 < 新开 Electron < 同时开多个 Electron。

## 5. DSH worker 卡片流程

仅当已注册项目的 leader 会话成立：

1. `list_worker_models`：不确定 route 时先查，不猜模型 id。
2. `create_card`：记下目标、验收、输出指针。
3. `spawn_worker`：给短 `name`；挂卡则同时给 `cardId` + `slot`（卡须 `active`）。这一步只建会话，不产生模型调用。
4. `message_worker`：投递第一条任务。挂着未完成卡时 `cardId` 必填且一致。
5. 完成靠机制唤醒，不轮询空等。盘点用 `list_workers`；排错用 `read_worker_session`（只读、不唤醒）。
6. 验收通过后把卡片标 `done`（或归档）：槽位自动释放，worker 可接新活。重开卡片不恢复绑定，需重新指派。

同一轮可连派多个无共享写入的 worker。挂着 `active` 卡的 worker 不能接别的活。

## 6. 新增成员 Agent 与接入

先做能力探测，再选最薄的接入层；优先复用现成协议与插件，不要每来一个成员就写一套专用插件。

### 6.1 接入路径（由薄到厚）

| 成员形态 | 首选接入 | 需要改什么 / 注意 |
|---|---|---|
| DSH 原生 worker（用 DSH 模型与内建工具） | 在项目 `SLOTS.md` 增加 `## <槽位名>` 角色节；可按角色设置默认 `model` / `effort`；由 `leader-mode` 的 `spawn_worker` 派工 | 只改 `SLOTS.md`（项目需已注册、当前会话为 leader）；不必写插件 |
| 支持 MCP 的外部 Agent / 工具 | `@deepseek-ai/dsh-mcp-client` 的 config-only bundle（参考本机 `dsh-toonflow-mcp`）：`serverName` + `transport: stdio \| streamable-http` + 启动参数或 URL | 一个配置 bundle；凭证放运行时文件 / credential，不写进聊天或 DSH 配置明文；`failOnStartupError` 按需设置 |
| 支持 ACP 的编码 Agent | 用本机已装的 `@miorin/dsh-acp-agents`（`ask_acp` + 交互式多轮 ACP 面板）；Cursor 专用 `dsh-cursor-dev` 为备选 | 在 profile 的 `cordis.patch.yml` 中配 `dsh-acp-agents.profiles`（含 `permission`、`sessionPermission`），profile 可配 `cursor-agent`、`deepseek-harness`；不要写每 Agent 专用插件 |
| 只有官方 headless CLI | 复用现有 CLI 桥，只加 command/args | 一条 backend 配置；复用官方登录态，不复制 cookie / token |
| 只有 GUI | 用 CDP 适配（本机 `dsh-wb` / `dsh-doubao` / `dsh-marvis` 为模板）：端口、状态、读、发、启动/恢复、健康检查 | GUI 适配是最后手段；选择器版本化，客户端更新后要回归；独立小包，不污染核心 |
| 把 DSH 自身当成员 | DSH 自带 ACP 服务（`dsh --profile acp`）；也可暴露 MCP 工具 | 只暴露标准入口，不绑定私有协议 |

第三方插件都是社区工具：安装前核对 DSH 版本与 profile 兼容性，先备份 profile；能用 MCP/ACP 就不要自制 CDP 桥。

### 6.2 新成员入职清单

1. **能力档案**：名称、接口类型、启动命令 / 端口、登录与额度归属、能否读文件 / 执行命令 / 启停进程、限制、典型内存/CPU、适合与不适合的任务。写进本技能成员表（本文件）和项目 `LEADER.md`（项目特有）。
2. **选接入路径**：先做最小连接测试（不消耗模型额度，如 ACP `initialize`、MCP `getAppState`、CLI `--version`），再做一次最小任务试跑。
3. **通信规则写入角色 / 派单**：成员有疑问先找直接上级（leader），不得直接问 Boss；外部 GUI 的待响应请求由 leader 代答或在超出授权时升级；DSH worker 的疑问由 leader 通过 `message_worker` 回答。
4. **状态 / 额度 / 超时 / 转移登记**：加入状态检查与失败切换路径，记录错误原文；额度不足立即标死并改派。
5. **负载登记**：查内存 / CPU / 已有进程 / 端口，先复用已在运行的实例；重应用一次一个，不要无谓重启。
6. **验收与固化**：用一轮真实派单验收；更新本文件与项目 `LEADER.md` / `SLOTS.md`；把稳定操作固化成 skill 或脚本。
