# 兼容矩阵

> 证据截止：2026-12-22。**本轮唯一真实外部 Agent 收发是 leader 的摘要关：用 `doubao_new_chat` + `doubao_send` 向豆包发送摘要请求，收到 4 张派工摘要卡（另有纠偏、验证派工与追加复核摘要）；其余“作者环境历史验证”指 2026-12-19 在作者机器上实测、并在来源记录中留痕的结果，不等于本仓库的复测结论。** 派工前请按 [适配流程](bridge-authoring.md) 现场探测。

## 读表约定

- **方向**：`DSH→Agent` = DSH 侧工具主动派任务；`Agent→DSH` = 外部 Agent 在自己的会话里调用工具驱动 DSH；`双向信箱` = 任一方可留言，但只有对方主动拉取时才会读到。
- **验证状态**：
  - **作者环境历史验证**：有真实收发或返回值记录，**未在本仓库复测**。
  - **上游记录**：插件上游 README / VERIFICATION 的记录，本仓库未复测。
  - **未验证**：只有配置方式或推断，没有可引用的成功记录，不能当成可用。
- 表中的 `<...>` 都是占位符，替换成你自己的值；不要把本机私有路径、账号、令牌写进公开文件。

## DSH 版本约束

**版本重要。** 技能正文相对独立，但桥与配置直接依赖 DSH 的 ACP 入口、profile 格式和权限预设 schema。本仓库的验证基线是 **DSH `0.3.0-rc.4`、Node `24.22.3`、Windows**；不要把这个基线外推到未测试的 DSH 小版本。

| 项目 | 声明 / 核对结果 | 说明 |
|---|---|---|
| 本仓库基线 | DSH `0.3.0-rc.4`（`dsh --version`）；Node `24.22.3` | `dsh-bridge-mcp` 9/9（假 ACP）、权限预设 schema、profile 配置按此版本核对；豆包摘要关实收 |
| `@miorin/dsh-acp-agents@0.2.1`（`ask_acp`） | `engines.dsh: >=0.3.0-alpha.1 <0.3.1-0` | 来自已安装包 `package.json`；不满足时不要安装；旧 `dsh-acp-agents@1.0.0` 在 0.3.0 上 `acp_delegate` 已损坏 |
| `dsh-cursor-dev@0.12.16`（`cursor_code`） | `engines.dsh: >=0.2.0-rc.1`；`engines.node: ^22.19.0 \|\| >=24.0.0` | 来自已安装包 `package.json`；插件版本变化时重新核对 |
| `@deepseek-ai/dsh-permission-presets` | 按 `0.3.0-rc.4` 的 `presets` / `defaultPreset` schema 核对 | 其他版本先看实际 schema；配置说明见 [权限与确认](permissions.md) |
| `dsh-bridge-mcp` | 无 `engines.dsh` 硬门禁；验证基线 `0.3.0-rc.4` | 需要可用的 `dsh --profile acp`；其他 DSH 版本未复测 |
| 可选 `dsh-leader-agent@0.12.0` | `engines.dsh: >=0.2.1-rc.2 <0.3.0-0 \|\| >=0.3.0-rc.2 <0.4.0`；Node `>=24.9.0` | 不在本仓库内；若使用，以它的 `package.json` 与上游说明为准 |

升级 DSH 后：先跑 `dsh --version`，再核对每个已装插件的 `engines.dsh`，然后重跑 `dsh-bridge-mcp` 的 `npm test` 与一次最小 ACP/桥冒烟；权限预设字段有变化时先查 schema 再改 profile。范围声明来自插件 `package.json`，不等于每个版本组合都验证过。

## 总表

| Agent | 传输 | DSH 入口或工具 | 方向 | 前提 | 当前验证状态与限制 |
|---|---|---|---|---|---|
| **Cursor**（ACP 通道） | ACP v1 over stdio；Windows 用 `cmd.exe /d /c <CURSOR_AGENT_CMD> --trust acp` | `ask_acp(profile:"cursor-agent")`；另有交互式 ACP 面板与 `/acp-cursor-agent` 斜杠命令（宿主提供 commands 服务时） | DSH→Cursor；最终文本回传（`wait:true` 同步，或稍后的完成通知） | Cursor Agent CLI 已安装并登录；`@miorin/dsh-acp-agents@0.2.1` 已启用；profile 配好；workspace 已 trust | **作者环境历史验证（未在本仓库复测）**：同步、异步、请示往返通过。一次性子代理，完成后不能 follow-up；`permission: allow` 会放行全部收到的权限请求且不是沙箱；作者环境未验证交互式 ACP 面板。详见 [Cursor](agents/cursor.md)。 |
| **Cursor**（`dsh-cursor-dev` 通道） | 插件自带传输：ACP（默认，全局串行）或 CLI `agent -p`；不是 `ask_acp` | `cursor_code`；`cursor_subagent`；`/cursor-subagent`（人工斜杠命令） | DSH→Cursor；`cursor_code` 结果回到父模型；`cursor_subagent` 支持前台/后台任务（`job_output`/`job_kill`） | `dsh-cursor-dev@0.12.16`；DSH `>=0.2.0-rc.1`；Node `^22.19.0 || >=24.0.0`；Cursor CLI 已登录 | **作者环境历史验证 `cursor_code`（未在本仓库复测）**；上游 README 记录 Windows 离线回归 341 项（331 通过 / 10 跳过 / 0 失败）。`cursor_code` 可用同一 `sessionLabel` + `continueSession:true` 显式续聊；不支持 `send_message` 常驻队友或信箱。详见 [Cursor](agents/cursor.md)。 |
| **OpenCode**（MCP 桥） | MCP stdio（`dsh-bridge-mcp`，`--agent opencode`） | OpenCode 内 `tools["dshbridge"].*`；DSH 内 `mcp__dshbridge__*` | OpenCode→DSH：`ask_dsh` / `dsh_result` / `dsh_cancel` / `list_dsh_sessions`；双向信箱：`send_message` / `check_inbox` / `wait_for_messages` / `list_agents` / `bridge_status` | Node ≥18；OpenCode 已安装；在 `opencode.json` 的 `mcp.servers` 配好桥；用 `ask_dsh` 时本机 DSH 已登录且 `acp` profile 可用 | **作者环境历史已配置；本仓库未对真实 OpenCode 端到端验证**（桥的 9 组集成测试用假 ACP，见 [VERIFICATION](../bridges/dsh-bridge-mcp/VERIFICATION.md)）。信箱是拉取模型，不能即时唤醒；每个项目的 MCP 实例都注册为 `opencode`；同一 dsh 会话一次只跑一个提示；`ask_dsh` worker 的信箱身份是 `dsh-worker`。详见 [OpenCode](agents/opencode.md)。 |
| **OpenCode**（ACP 通道，可选） | ACP v1 over stdio（`opencode acp`） | 自行添加 profile 后：`ask_acp(profile:"opencode")`、`/acp-opencode`、ACP 面板 | DSH→OpenCode；最终文本回传 | 自己把 `opencode` profile 加进 `@miorin/dsh-acp-agents@0.2.1`；**0.2.1 默认 profile 只有 codex / claude / antigravity，不含 opencode** | **上游历史记录（未在本仓库复测）**：上游 `docs/VERIFICATION.md` 记录 2026-11-28 用 OpenCode 2.3.2 跑通 `opencode acp`（`initialize`→`session/new`→`set_config_option`→`session/prompt`，回复 `OK`）；该记录基于当时的构建，不是本仓库 0.2.1 安装的实测。没配 profile 前不可用。 |
| **Qoder CN** | MCP stdio（`dsh-bridge-mcp`，`--agent qoder`） | Qoder CN 内 `mcp__dshbridge__*`；DSH 内 `mcp__dshbridge__*` | Qoder→DSH：`ask_dsh` 等 9 个工具；双向信箱（`qoder` ↔ `opencode` / `dsh` / `dsh-worker`） | Qoder CN 已安装；在 `~/.qoder-cn/settings.json` 顶层 `mcpServers` 配 `dshbridge`；不要设 `trust`；用 `ask_dsh` 时本机 DSH 已登录且 `acp` profile 可用 | **作者环境历史已配置；本仓库未对真实 Qoder CN 端到端验证**。每次工具调用在 Qoder CN 界面弹确认；无 CLI，需要 GUI 会话；**Qoder CN 的 ACP 能力未验证**（没有证据，不要配 Qoder ACP profile 并宣称可用）。详见 [Qoder CN](agents/qoder-cn.md)。 |
| **豆包** | CDP（HTTP `/json/*` + WebSocket），作者环境端口 9222 | `doubao_*`：`doubao_status`、`doubao_new_chat`、`doubao_send`、`doubao_read`、`doubao_sessions`、`doubao_open`、`doubao_relaunch`（`dsh-doubao` 插件） | DSH→豆包：`doubao_send` 发消息，`doubao_read` 读回复 | 豆包桌面端已安装并登录；插件已启用；必须以 `--remote-debugging-port=9222` 启动（`doubao_relaunch(confirm:true)` 可代劳，需配置 exe） | **作者环境历史验证 + 本仓库 2026-12-22 摘要关实测**：`doubao_new_chat` + `doubao_send` 发送摘要请求并实收 4 张派工摘要卡（另有纠偏、验证派工与追加复核摘要）；未复测 `doubao_relaunch` / `doubao_open` / `doubao_sessions` 等完整工具面。豆包不能读写本机文件、不能跑本机命令；选择器随版本变；`doubao_send` 是轮询回复稳定，不是 token 流；重启后先等 UI 加载再新建会话。详见 [豆包](agents/doubao.md)。 |
| **Marvis** | CDP，作者环境端口 9333 | `marvis_*`：`marvis_status`、`marvis_new_chat`、`marvis_send`、`marvis_read`、`marvis_launch`（`dsh-marvis` 插件） | DSH→Marvis：`marvis_send` 发消息，`marvis_read` 读回复 | Marvis 已安装并登录；插件已启用；带 `--remote-debugging-port=9333` 且工作目录必须是它自己的安装目录（`marvis_launch` 处理）；先手动关闭未带端口的实例 | **作者环境历史验证（未在本仓库复测），实验性**：2026-12-19 实收回复；2026-12-22 台账记录 CDP 不在线、未重测。`marvis_send` 可能先返回“等待模型响应”占位，以 `marvis_read` 为准；选择器随版本变；进程受保护；不适合稳定工程长链路。详见 [Marvis](agents/marvis.md)。 |
| **即梦 Agent**（网页端，实验性） | 专用 Edge + CDP（默认 9225） | 独立 Node 脚本：[bridges/jimeng-web](../bridges/jimeng-web/README.md)（非 DSH 插件） | DSH leader 用脚本发送提示并轮询页面文本；不是常驻成员 | Windows Edge 已登录即梦；专用 `--user-data-dir=<EDGE_PROFILE_DIR>` 与 `--remote-debugging-port=9225`；Node >= 22.4 | **本仓库 2026-12-22 实测（单图 2 次 + 多图 2 次真实发送）**：`--image` 可重复上传多张参考图；两张参考图实测正确描述；三张参考图附加并生成完成（结果为图片）。`--attach-only` 可只附加不发送。历史记录显示 Agent 模式可返回探针回复；首页会跳转，需快速点击「Agent 模式」；Tiptap 输入框用 `Input.insertText`；选择器随版本变；JPG/WebP 未实测。详见 [即梦](agents/jimeng.md)。 |
| **WorkBuddy**（GUI） | CDP，作者环境端口 9223 | `wb_gui_*`：`wb_gui_status`、`wb_gui_sessions`、`wb_gui_open`、`wb_gui_send`、`wb_gui_read`、`wb_gui_relaunch(confirm:true)` 等（`dsh-wb` 插件） | DSH→WorkBuddy GUI；`wb_gui_send` 发任务，`wb_gui_read` 读回复 | WorkBuddy 已安装并登录；插件已启用；带调试端口启动（`wb_gui_relaunch(confirm:true)` 可代劳） | **作者环境历史验证 GUI（未在本仓库复测）**：2026-12-19 实收回复。沙箱禁止创建/结束进程（启停外部进程交给 DSH 宿主 shell）；可能卡在“待响应请求”；重启后先 `wb_gui_sessions` → `wb_gui_open` → `wb_gui_send`；英文界面 `wb_gui_new_task` 可能找不到按钮。详见 [WorkBuddy](agents/workbuddy.md)。 |
| **WorkBuddy**（无界面） | `codebuddy -p`，经 `wb_run_agent` 起的 headless job | `wb_run_agent`、`wb_job_output`、`wb_job_kill`、`wb_job_list` | DSH→WorkBuddy（后台 job，结果轮询） | `codebuddy` 已安装且**已登录**（终端跑 `/login`）；插件 `bridge` 域配置允许的权限档 | **作者环境 2026-12-19 未通过**：`wb_run_agent` 返回 `Authentication required. Please use /login command`（exitCode 0 但 result 为 null）→ 当时不可用；本仓库未复测。不要因 `wb_bridge_status` 显示桥接可用就认为已登录。 |
| **DSH 自身** | ACP v1 over stdio：`dsh --profile acp`（`@deepseek-ai/dsh-base` + `@deepseek-ai/dsh-acp-app`）；以及 MCP stdio 信箱 | ① `ask_acp(profile:"deepseek-harness")`（@miorin/dsh-acp-agents 0.2.1）；② `ask_dsh` / `dsh_result` / `dsh_cancel` / `list_dsh_sessions`（dsh-bridge-mcp）；③ 信箱 `send_message` / `check_inbox` / `wait_for_messages`；Desktop 身份 `dsh`，ACP worker 身份 `dsh-worker` | ① DSH→DSH worker，一次性文本回传；② Qoder/OpenCode→DSH worker，可带 `session_id` 续聊；③ 双向信箱 | DSH 已安装并登录；有可用的 `acp` profile；`ask_dsh`/信箱需要 `dsh-bridge-mcp` 与对应 profile 的 MCP client 配置；Windows 用 `cmd.exe /d /c <DSH_CMD> --profile acp`，或让桥用 `<NODE_EXE> <DSH_BIN> --profile acp` | **作者环境历史验证**：`ask_acp(profile:"deepseek-harness")` 同步自举通过（未在本仓库复测）。`ask_dsh` 的真实 ACP 端到端测试需要真实凭据与配额，本仓库未运行；桥的 9 组集成测试用假 ACP，见 [VERIFICATION](../bridges/dsh-bridge-mcp/VERIFICATION.md)。独立 ACP 进程与 Desktop 分开计会话、共用同一账号额度；同一会话一次只跑一个提示；信箱为拉取模型。详见 [DSH 自身](agents/dsh.md)。 |

## 方向与“能不能唤醒”

| 场景 | 谁发起 | 结果怎么回来 | 能不能主动唤醒空闲的对方 |
|---|---|---|---|
| `ask_acp` | DSH 父会话 | `wait:true` 同步返回最终文本；否则稍后以完成通知到达 | 能唤醒父会话的是 DSH 自己的完成通知；子代理完成后不能 follow-up |
| `cursor_code` / `cursor_subagent` | DSH 父会话 | `cursor_code` 工具结果回到父模型；`cursor_subagent` 后台任务用 `job_output` / `job_kill` | 仅 DSH 内部任务机制 |
| `ask_dsh` | Qoder / OpenCode / DSH 的 MCP client | `wait:true` 同步；否则 `dsh_result` 轮询，`dsh_cancel` 取消 | 否；DSH worker 不会主动打开对方的会话 |
| `send_message` + 信箱 | 任意已注册身份 | 对方下次 `check_inbox` / `wait_for_messages` 才读到；`wait_for_reply_seconds` 只在发送方这次调用里等 | **否**。`wait_for_messages` 是在一次进行中的工具调用里阻塞轮询（≤600 秒），不能唤醒空闲 Agent |
| `doubao_send` / `marvis_send` / `wb_gui_send` | DSH | 自己用 `*_read` 取回复；`wb_run_agent` 用 `wb_job_output` | 否；对方是 GUI 会话，不主动回调 DSH |

结论：**外部 Agent 没有可被 DSH 调用的推送端点；所有“外部→DSH”的到达都要靠 DSH 侧下一次工具调用或用户下一轮消息。** 需要及时处理时，把“先查收件箱”写进对方提示词，或在发送后由发送方有限等待并轮询，不要无限等待。

## 本仓库的复测边界

- 文档任务本身只写文档与示例，**没有**启动任何桌面 Agent、没有调用 `ask_acp` / `cursor_code` / `ask_dsh`、没有联网。
- 本轮 leader 的摘要关实际调用豆包桥：`doubao_new_chat` → `doubao_send` 收到 4 张派工摘要卡，另有纠偏、验证派工与追加复核摘要收发。这是真实收发证据，但不是 Qoder CN / OpenCode / Cursor / Marvis / WorkBuddy 的端到端验证。
- 本仓库实际跑过的确定性验证：`dsh-bridge-mcp` 的 `npm test` 9/9 PASS（全部用 `test/fake-acp.js`，见 [VERIFICATION](../bridges/dsh-bridge-mcp/VERIFICATION.md)）；`check-public-safe.mjs` PASS；`validate-repo.mjs` PASS；`validate-skill.ps1` PASS；`check-worklist.ps1 -Root examples` PASS；JS `node --check` 与插件 ESM 导入检查通过。它们不等于真实 Agent 的端到端测试。
- 上游插件的 `docs/VERIFICATION.md`、README 里的测试记录属于上游，不是本仓库复测。
- 未纳入本矩阵：Toonflow（MCP 桥）、`dsh-leader-agent` 的常驻 worker（`spawn_worker` / `message_worker`）。它们有各自通道，但不在本文范围，本文不作可用性承诺。

## 来源

- 作者环境记录（未随仓库发布）：`ORCHESTRATION.md`、`ACP-MEMBERS.md`、`MEMBERS.md`、`dsh-bridge-mcp/README.md`。公开仓库不复刻这些文件里的本机路径、账号或会话 ID。
- 已安装插件 README：`@miorin/dsh-acp-agents@0.2.1`、`dsh-cursor-dev@0.12.16`。
- 仓库内证据：[bridge README](../bridges/dsh-bridge-mcp/README.md)、[bridge VERIFICATION](../bridges/dsh-bridge-mcp/VERIFICATION.md)、[Qoder CN](agents/qoder-cn.md)、[OpenCode](agents/opencode.md)、[豆包](agents/doubao.md)、[Marvis](agents/marvis.md)、[WorkBuddy](agents/workbuddy.md)、[Cursor](agents/cursor.md)、[DSH 自身](agents/dsh.md)。
