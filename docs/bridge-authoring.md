# 适配新 Agent：从探测到发布

这份手册给“要把一个新的外部 Agent 接到 DSH 编排里”的人。目标不是为每个 Agent 写一个专用插件，而是**先找它已有的标准协议，再用最薄的桥接进来**。仓库里的参考实现：

- 通用 ACP 委派：`@miorin/dsh-acp-agents@0.2.1` 的 `ask_acp`（[Cursor](agents/cursor.md)、[DSH 自身](agents/dsh.md)）
- 专用编码 Agent：`dsh-cursor-dev@0.12.16` 的 `cursor_code` / `cursor_subagent`（[Cursor](agents/cursor.md)）
- MCP 桥 + 信箱：[`bridges/dsh-bridge-mcp`](../bridges/dsh-bridge-mcp/README.md)（[Qoder CN](agents/qoder-cn.md)、[OpenCode](agents/opencode.md)）
- GUI CDP 桥：豆包 / Marvis / WorkBuddy（[豆包](agents/doubao.md)、[Marvis](agents/marvis.md)、[WorkBuddy](agents/workbuddy.md)）

固定顺序：**能力探测 → 选协议 → 统一契约 → 实现/握手 → 权限 → 超时与取消 → 信箱/异步 → 测试 → 发布维护**。每一步留下可复查的证据；没验证过的能力写“未验证”，不要写“应该可用”。文中的 `<...>` 都是占位符，不要提交本机真实路径、账号、令牌、会话 ID。

## 1. 能力探测

先做不花模型额度的探测：`--version`、`--help`、ACP 的 `initialize`、MCP 的 `initialize`/`tools/list`、CDP 的 `/json/version`。再决定要不要跑一次最小任务。

| 要确认什么 | 怎么查（示例） | 记进能力档案 |
|---|---|---|
| 可执行文件 / 版本 | `Get-Command <AGENT_CMD>`、`& <AGENT_CMD> --version`；Windows 注意 `.cmd` 垫片 | 绝对路径占位、版本、来源 |
| 登录 / 额度归属 | 官方状态命令（如 `agent status --format json`、`opencode-cli auth list`）或应用界面 | 已登录 / 未登录 / 过期；额度属于谁 |
| 是否支持 ACP | `--help` 里有没有 `acp` 子命令；是否有官方 ACP 适配器；看 `initialize` 是否回应 | 支持 / 不支持 / 未知（未知≠支持） |
| 是否支持 MCP | 自带 MCP server？stdio 还是 HTTP？文档里的 command/URL | stdio / HTTP / 无 |
| 是否有 CLI headless | `-p`、`run`、`--output-format` 等非交互模式是否官方、稳定 | 支持 / 不稳定 / 无 |
| 是否只能走 UI | 是否 Electron/Chromium；能否带 `--remote-debugging-port=<CDP_PORT>`；登录态在哪个 profile | 端口、启动参数、风险 |
| 运行环境 | OS、Node、DSH 版本与 profile、当前是否已在运行、端口占用 | 版本矩阵的输入 |

```powershell
# 示例：只读探测（把 <...> 换成自己的值）
Get-Command <AGENT_CMD> -ErrorAction SilentlyContinue | Select-Object Source
& <AGENT_CMD> --version
& <AGENT_CMD> --help | Select-String -Pattern 'acp|mcp|headless|serve'
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $_.LocalPort -in <CDP_PORT> } |
  Select-Object LocalAddress, LocalPort, OwningProcess
```

原则：

- **不花额度先握手**：ACP `initialize`、MCP `tools/list`、CDP `/json/version` 都不调用模型。
- **不凭“它是编码 IDE”推断支持 ACP**。例如 Qoder CN 在现有证据里只有 MCP 桥 + 信箱，ACP 未验证；不要配个 profile 就当它能用。
- **不沿用旧状态**：端口、登录、版本都会变；派工前重新探测（例如 2026-12-22 探测时 Marvis CDP 不在线、未重测）。
- 探测输出不要原样贴到公开文档：账号、邮箱、余额、会话 ID、Cookie、路径一律脱敏或只记结论。

## 2. 选协议

按“稳定、结构化、可取消、可审计”排序，**从薄到厚**选第一个可用的：

| 优先级 | 协议 | 什么时候选 | 优点 | 代价 / 风险 |
|---|---|---|---|---|
| 1 | **官方 ACP**（stdio JSON-RPC） | Agent 提供 ACP 入口（`cursor --trust acp`、`opencode acp`、`dsh --profile acp` 等） | 结构化握手、流式通知、权限请求、取消、会话；可直接复用 `ask_acp` 或 `dsh-bridge-mcp` 的 ACP 客户端 | 各厂商支持的配置项不统一；Windows `.cmd` 需 `cmd.exe` 包装；子进程以当前用户身份运行，无插件级沙箱 |
| 2 | **MCP**（stdio / HTTP） | Agent 自带 MCP server，或要把 DSH 的工具/信箱暴露给 MCP 客户端 | 配置即可接入（`@deepseek-ai/dsh-mcp-client`），工具有 schema | 只是工具面，不自动带来对话编排；stdio 生命周期跟着客户端进程；HTTP 要处理鉴权 |
| 3 | **官方 CLI headless** | 没有 ACP/MCP，但有官方非交互 CLI 与机器可读输出 | 实现简单，复用官方登录态 | 自己管进程/超时/取消/输出解析；权限事件通常拿不到；参数与输出格式会变 |
| 4 | **UI / CDP** | **只有 GUI**、没有任何官方接口 | 能覆盖任意桌面应用 | 选择器与版本/语言强耦合；没有结构化权限；调试端口打开时本机进程可完全控制该应用；只作最后手段 |

决策顺序：官方 ACP → 官方 MCP → 官方 headless CLI → GUI CDP。不要用 UI 自动化去替代已经存在的 ACP/MCP；不要靠屏幕坐标；不要为每个 Agent 写一个专用插件（优先配置与复用）。

## 3. 统一接口契约

不管底层走哪条路径，对 leader/父模型暴露的工具应尽量统一成下面这张表，让编排层不用关心厂商差异。现有工具字段略有不同（见各 Agent 页），新建桥时按这张表设计并在 README 里写清差异。

| 维度 | 最小要求 | 仓库里的例子 |
|---|---|---|
| 工具名 | 动词清晰、带命名空间避免冲突 | `ask_acp`、`cursor_code`、`ask_dsh`、`mcp__dshbridge__*` |
| 输入 | `prompt`/`task` 必填；`cwd` 绝对路径；`timeout`；`wait`/异步；会话续聊参数；模型/推理档位；权限策略 | `ask_acp({profile,title,prompt,cwd?,wait?,timeoutMs?,model?,effort?})` |
| 输出 | 状态 + 文本 + 会话/任务 id + 步骤/工具调用 + 用量 + 权限记录 + 错误 | `ask_acp` 返回 `{profile,state,name,text?,stopReason?}`；`ask_dsh` 返回 job 对象 |
| 状态 | 至少区分 `started/running → completed | error | cancelled | timed_out`；失败不能伪装成成功 | `ask_dsh` 的 `status`、`stop_reason`、`error` |
| 取消 | 显式取消入口，幂等；区分“已接受取消”和“已停止”；给 `still_running` | `dsh_cancel(job_id|session_id)` → `session/cancel`，等 ≤5 秒后回报 |
| 权限 | 默认拒绝或询问；`allow` 必须显式开启；只回答对方发来的权限请求；**不是沙箱** | `permission: reject|allow`、`sessionPermission: ask|allow|reject`、`approve_permissions` |
| 超时 | 明确的总额（含启动时间）；说明 `0`/缺省是否不限时；超时与取消区分；保留已收到的部分答案 | `ask_acp` 的 `timeoutMs`；`ask_dsh` 的 `timeout_seconds`（默认 600） |
| 会话 | 一次性还是可续聊；id 不透明；同一会话同时只跑一个提示；续聊规则写清楚 | `ask_acp` 一次性；`cursor_code` 的 `sessionLabel`；`ask_dsh` 的 `session_id` |
| 并发 | 每会话串行锁 + 全局上限；忙时返回可操作的错误 | `ask_dsh` 默认最多 4 个并发提示；同会话重复提交报 busy |

新建工具时建议的请求/结果形状（示意，不是现有工具的精确 schema）：

```json
{
  "task": "修复登录表单的空密码校验",
  "cwd": "<REPO_ROOT>",
  "wait": false,
  "timeoutMs": 600000,
  "session": { "id": null, "continue": false }
}
```

```json
{
  "status": "started",
  "jobId": "<JOB_ID>",
  "sessionId": "<SESSION_ID>",
  "text": "",
  "steps": [],
  "permissions": [],
  "error": null
}
```

## 4. ACP 握手：initialize → session/new → session/prompt

ACP v1 走 stdio 的 JSON-RPC 2.0，**每行一条 JSON**（stdout 只放协议帧，日志写 stderr）。最小流程：

| 步骤 | 方向 / 类型 | 关键字段 |
|---|---|---|
| 初始化 | 客户端 → agent `request` `initialize` | `protocolVersion: 1`、`clientCapabilities`、`clientInfo`；返回 `agentCapabilities`、`agentInfo`、`authMethods` |
| 新建会话 | `session/new` | `cwd`（绝对路径）、`mcpServers: []`；返回 `sessionId`、可选 `configOptions` |
| 可选配置 | `session/set_config_option` | `sessionId`、`configId`、`value`（只在 agent 广告了该配置项时） |
| 发提示 | `session/prompt` | `sessionId`、`prompt: [{type:"text", text}]`；结束时返回 `stopReason` |
| 流式更新 | agent → 客户端 `notification` `session/update` | `sessionId`、`update.sessionUpdate`（`agent_message_chunk`、`tool_call`、`tool_call_update`、`plan`、`usage_update` 等） |
| 权限 | agent → 客户端 `request` `session/request_permission` | `toolCall`、`options:[{optionId,name,kind}]`；回 `{outcome:{outcome:"selected",optionId}}` 或 `{outcome:{outcome:"cancelled"}}` |
| 取消 | 客户端 → agent `notification` `session/cancel` | `sessionId`；等待 prompt 以 `stopReason: "cancelled"` 结束，或按自己的截止时间清理 |
| 收尾/恢复 | `session/close`、`session/resume`、`session/list` | 取决于 `agentCapabilities`；`dsh-bridge-mcp` 用它们做空闲回收与续聊 |

可运行的最小探针（Node 18+，保存为 `acp-probe.mjs`）：

```js
// acp-probe.mjs — initialize → session/new → session/prompt
// Windows 示例：node acp-probe.mjs <CMD_EXE> /d /c <CURSOR_AGENT_CMD> --trust acp
import { spawn } from 'node:child_process';
import readline from 'node:readline';

const [cmd, ...args] = process.argv.slice(2);
const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
const rl = readline.createInterface({ input: child.stdout });
let seq = 0;
const pending = new Map();

const write = (msg) => child.stdin.write(`${JSON.stringify(msg)}\n`);
const request = (method, params) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  write({ jsonrpc: '2.0', id, method, params });
});
const reply = (id, result) => write({ jsonrpc: '2.0', id, result });

rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'session/request_permission') {
    // 演示：一律拒绝。真实桥按显式策略选 allow_once / reject_once 的 optionId。
    const opt = (msg.params.options ?? []).find((o) => o.kind === 'reject_once');
    reply(msg.id, { outcome: opt ? { outcome: 'selected', optionId: opt.optionId } : { outcome: 'cancelled' } });
    return;
  }
  if (msg.method === 'session/update') {
    const u = msg.params.update;
    if (u.sessionUpdate === 'agent_message_chunk') process.stdout.write(u.content?.text ?? '');
    return;
  }
  if (msg.method) return; // 其他服务端请求：探针忽略
  const p = pending.get(msg.id);
  if (!p) return;
  pending.delete(msg.id);
  if (msg.error) p.reject(new Error(`${msg.error.code}: ${msg.error.message}`));
  else p.resolve(msg.result);
});

const init = await request('initialize', {
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  clientInfo: { name: 'acp-probe', version: '0.0.0' },
});
console.error('\nagent:', init.agentInfo?.name, 'protocol:', init.protocolVersion);
const { sessionId } = await request('session/new', { cwd: process.cwd(), mcpServers: [] });
const timer = setTimeout(() => {
  write({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } });
}, 60_000);
const result = await request('session/prompt', {
  sessionId,
  prompt: [{ type: 'text', text: '只回复 OK，不要调用工具。' }],
});
clearTimeout(timer);
console.log('\nstopReason:', result.stopReason);
child.stdin.end();
```

坑与约定：

- **Windows 的 `.cmd` 垫片**：宿主 `spawn` 不解析裸命令名，也不直接执行 `.cmd`；用 `cmd.exe`（绝对路径）加参数 `/d /c <垫片绝对路径>`。`@miorin/dsh-acp-agents` 里就是这样配的。
- **workspace trust**：Cursor 的 `session/new` 需要 `--trust acp`，否则返回 `-32600 Workspace Trust Required`；换其他 Agent 也先看 `session/new` 的报错。
- **启动/握手超时**：参考 `dsh-bridge-mcp` 给 `initialize`/`session/new` 60 秒、`session/set_config_option` 30 秒；`session/prompt` 本身不设 RPC 超时，由 job 的等待/取消预算控制。
- **不要吞掉错误**：`msg.error` 的 code/message、子进程退出码与 stderr 尾部要能诊断（但输出到公开日志前要脱敏）。
- **模型/推理档位**：只有 agent 在 `configOptions` 里暴露了对应 id 才可用；没有就失败并列出可用项，不要猜。

## 5. MCP stdio 桥与信箱

### 5.1 MCP 侧最小握手

MCP 同样是 stdio 上按行分隔的 JSON-RPC 2.0。客户端发 `initialize`（带 `protocolVersion`、`capabilities`、`clientInfo`）→ `notifications/initialized` → `tools/list` → `tools/call`。工具结果用 `content: [{type:"text", text}]` 返回，可附带 `structuredContent` 与 `isError`。`dsh-bridge-mcp` 的 9 个工具见其 [README](../bridges/dsh-bridge-mcp/README.md)。

最小骨架（只演示 `initialize` / `tools/list` / `tools/call`）：

```js
// mini-mcp.mjs — 最小 stdio MCP 骨架（协议版本协商、鉴权、取消等按需补齐）
import readline from 'node:readline';

const tools = [{
  name: 'echo',
  description: 'Return the text',
  inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
}];
const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.id === undefined) return; // notifications/initialized 等通知
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: {
      protocolVersion: msg.params.protocolVersion,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'mini-mcp', version: '0.0.0' },
    } });
  } else if (msg.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { tools } });
  } else if (msg.method === 'tools/call') {
    const text = String(msg.params.arguments?.text ?? '');
    send({ jsonrpc: '2.0', id: msg.id, result: {
      content: [{ type: 'text', text }],
      structuredContent: { text },
    } });
  } else {
    send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
  }
});
```

接入 DSH 时用 `@deepseek-ai/dsh-mcp-client`：`serverName`、`transport: stdio`、`command`、`args`、`toolCallTimeoutMs`、`startupTimeoutMs`、`toolLoading: eager`；DSH 里工具名变成 `mcp__<serverName>__<tool>`。完整片段见 [desktop-mcp-client.yml](../examples/configs/dsh/desktop-mcp-client.yml)。

### 5.2 共享信箱：拉取模型、共享状态、锁、幂等

`dsh-bridge-mcp` 的信箱把“跨 Agent 通信”简化成一个带锁的共享文件，没有常驻消息总线：

| 关注点 | 参考实现的做法 |
|---|---|
| 拉取模型 | `send_message` 只把消息写进 `mailbox.json` 里对方的收件箱；对方下次调 `check_inbox` / `wait_for_messages` 才看到。`wait_for_messages` 在一次进行中的工具调用里阻塞轮询（≤600 秒），**不能唤醒空闲 Agent** |
| 共享状态 | `<DSH_BRIDGE_HOME>`（默认 `~/.dsh-bridge`）：`mailbox.json`（注册表 + 消息）、`mailbox.lock/`、`sessions.json`、`logs/bridge.log`；所有 MCP 实例只通过这个目录交换状态 |
| 锁 | `fs.mkdirSync(mailbox.lock)` 做排他目录锁；等待上限 8 秒；超过 15 秒的锁视为陈旧并回收；写 `owner.json`；临时文件 + `rename` 原子替换；读-改-写必须在锁内完成 |
| 容量 / 清理 | 正文 ≤32768 字符；最多保留 400 条消息（优先删已读）；30 天未在线的 agent 记录会被清理；agent 名匹配 `[A-Za-z0-9][A-Za-z0-9_-]{0,31}` |
| 幂等 | 消息有单调递增的整数 `id`，`reply_to` 用于串回复线程。**参考实现没有服务端发送去重**：重试可能产生重复消息，消费端要按 `id` 去重、`mark_read` 前确认处理完成；发送端用稳定的业务键或本地 outbox 记账 |

示意代码（不是 `dsh-bridge-mcp` 源码；真实实现见 [`lib/mailbox.js`](../bridges/dsh-bridge-mcp/lib/mailbox.js)）：

```js
// mailbox-lite.mjs — 目录锁 + 原子写 + 消费端按 message id 去重
import fs from 'node:fs';
import path from 'node:path';

const HOME = process.env.DSH_BRIDGE_HOME || path.join(process.env.USERPROFILE || process.env.HOME, '.dsh-bridge');
const FILE = path.join(HOME, 'mailbox.json');
const LOCK = path.join(HOME, 'mailbox.lock');
fs.mkdirSync(HOME, { recursive: true });

function locked(fn) {
  const deadline = Date.now() + 8000;
  for (;;) {
    try { fs.mkdirSync(LOCK); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const st = fs.statSync(LOCK, { throwIfNoEntry: false });
      if (st && Date.now() - st.mtimeMs > 15000) { fs.rmSync(LOCK, { recursive: true, force: true }); continue; }
      if (Date.now() > deadline) throw new Error('mailbox busy');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try { return fn(); } finally { fs.rmSync(LOCK, { recursive: true, force: true }); }
}

const read = () => fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { nextId: 1, messages: [] };

export function send(from, to, body) {
  return locked(() => {
    const state = read(); // 必须持锁重读，避免丢更新
    const msg = { id: state.nextId++, from, to, body, replyTo: null, createdAt: new Date().toISOString(), readAt: null };
    state.messages.push(msg);
    const tmp = `${FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, FILE);
    return msg;
  });
}

const seen = new Set(); // 消费端幂等：重复拉取/重试只处理一次
export function inbox(me) {
  return locked(() => {
    const state = read();
    return state.messages.filter((m) => m.to === me && !seen.has(m.id));
  }).filter((m) => { seen.add(m.id); return true; });
}
```

> `Atomics.wait` 会阻塞当前线程；上面的 mailbox-lite 只是同步示意。真实 MCP stdio 服务应使用异步等待/重试（参考 [`bridges/dsh-bridge-mcp/lib/mailbox.js`](../bridges/dsh-bridge-mcp/lib/mailbox.js)），否则会卡住事件循环最多 8 秒。

信箱使用规则：

- 发送后**不要无限等待**：`wait_for_reply_seconds` 上限 600 秒；超时返回 `reply_timed_out: true`，对方之后仍可读。
- 要对方及时处理，在给它的提示词里写明“先 `check_inbox`”，或约定每轮开头先查收件箱；或者改用 `ask_dsh` 这种直接发起的调用。
- 多实例同名：OpenCode 每个项目各起一个 MCP 实例、都注册为 `opencode`；在线状态以最后活跃的实例为准，收件箱按名字共享，消息不会丢。
- 身份用 `--agent` 参数显式传入；DSH Desktop 的 MCP client 启动子进程前会剥离凭据类变量和 `DSH_*` 环境变量，所以不要依赖环境变量传身份。
- 共享目录里可能有他人的消息与会话 ID：不要提交、不要贴到公开日志；测试时用独立的 `DSH_BRIDGE_HOME`。

## 6. CDP / UI 桥：只作最后手段

只有 GUI、没有任何官方 ACP/MCP/CLI 时才走这条。参考插件：`dsh-doubao`、`dsh-marvis`、`dsh-wb`。

1. **用专用 profile 启动，带调试端口**：`<APP_EXE> --remote-debugging-port=<CDP_PORT> --user-data-dir=<CDP_PROFILE_DIR>`。作者环境：豆包需 `--remote-debugging-port=9222`；Marvis 需 `9333` 且工作目录必须是它自己的安装目录；WorkBuddy 用 `9223` 与抗节流参数。优先调用插件的 `doubao_relaunch(confirm:true)` / `marvis_launch` / `wb_gui_relaunch(confirm:true)`，不要自己乱杀进程。
2. **探测**：`http://127.0.0.1:<CDP_PORT>/json/version`、`/json/list` 取 `webSocketDebuggerUrl`；只监听回环地址，不要暴露到外网。
3. **驱动**：`Runtime.evaluate` 读状态/回复；对 Tiptap/contenteditable 用 `Input.insertText`（`execCommand` 常不生效）；点击用 `Input.dispatchMouseEvent` 或 DOM click；等待用“状态轮询 + 上限”，不要固定 sleep。
4. **选择器策略**：
   - 优先 `aria-label`、`role` + 可访问名、`data-testid`、稳定的输入语义；避免 nth-child、绝对坐标、哈希类名、依赖语言的可见文本。
   - 把选择器集中成一张**按版本维护**的表，启动时先 `status()` 探测；找不到就明确报“选择器缺失/应用版本 X”，不要盲目重试。
   - 回复读取用轮询稳定（有超时并返回已读到的部分），不是 token 级流式。

```json
{
  "app": "example-gui-agent",
  "testedVersions": ["<APP_VERSION>"],
  "selectors": {
    "composer": "[contenteditable='true'][aria-label='<COMPOSER_LABEL>']",
    "send": "button[aria-label='<SEND_LABEL>']:not([disabled])",
    "busy": "[data-state='streaming']"
  }
}
```

版本适配：

- 应用升级后先跑只读 `*_status` 与最小读取，再跑发送冒烟；记录“在哪个版本上验证过”。
- 选择器变了只改插件顶部常量/选择器表，不在文档里承诺“跨版本稳定”。
- 用 CDP 控制应用 = 本机任何进程都能完全控制它：只在测试账号/测试会话里用，不用时关闭或下次不带调试参数启动。
- 不要让模型自由生成 `Runtime.evaluate` 表达式；不要读取/记录 Cookie、localStorage 里的令牌、账号信息、截图中的账号界面。

### 6.1 案例：即梦网页 Agent（可复用的方法）

即梦只有网页 Agent 可用（官方 CLI 受会员限制）；连接器是独立 Node/CDP 脚本，不是 DSH 插件。完整代码见 [`bridges/jimeng-web/`](../bridges/jimeng-web/README.md)，操作与限制见 [即梦接入说明](agents/jimeng.md)。可复用的是以下做法，不是它的 URL、端口或选择器。

- **入口是动态的**：单页应用的入口只短暂出现，用短间隔轮询**可见**元素，找到立即点击；不要只等固定 sleep。
- **输入用受信任事件**：Tiptap/ProseMirror 编辑区先聚焦、折叠光标，再用 CDP `Input.insertText`；不要写 `innerText` 或 `value`。
- **只点对的那个提交按钮**：页面可能有多个文本为「生成」的按钮/标签；按 `aria-label="生成"` + 可见 + 非 disabled 选中。找不到就报错，不猜。
- **回复匹配要有基线**：发送前先记录期望词在页面中出现的次数（prompt 自身可能包含它）；发送后只在次数增加时判成功，不要用 `text.includes(expected)` 直接判。超时返回“未确认完成”和最后一段页面文本。
- **附件上传不能只押一种方式**：文件选择器拿不到 `backendNodeId` 时，用 CDP `Input.dispatchDragEvent` 把文件拖入编辑框，并轮询参考图节点/缩略图数量增加；数量没变就不提交。
- **先 `--attach-only`，再发送**：只附加不提交，验证附件路径；费用敏感 Agent 另设发送次数上限，不把超时或关键词未命中当成成功。

验证边界也要写：本仓库实测过 2 次单图 + 2 次多图发送；单图与两张图返回正确描述，三张图生成完成但回复是图片，自动关键词断言超时。另一次预期词 `橙色` 没匹配回复里的「橙红色」，页面回复已出现但脚本超时——这是断言词问题，不是连接失败。

### 6.2 做成 DSH 插件（最小壳）

参考 [`bridges/dsh-doubao/`](../bridges/dsh-doubao/)（最小可用 CDP 插件）与 [`bridges/dsh-wb/`](../bridges/dsh-wb/)（带 client 面板）：

- `index.js` 导出 `name`、`inject = ['tools']` 和 `apply(ctx, config)`；每个工具用 `ctx.effect(() => ctx.tools.register({ name, description, parameters, output, execute }))` 注册，返回纯文本用 `output.render`。
- `package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`；`cordis.patch.yml` 的 `- insert:` 中给插件一个唯一 id/name，`config: {}` 由用户配置覆盖。
- 需要浏览器半区时，再按 DSH 的 client manifest 与 `webServer` 路由接入（见 `dsh-wb`）；纯工具桥不需要。

`package.json`（节选）：

```json
{
  "name": "dsh-mybridge",
  "type": "module",
  "exports": { ".": "./index.js", "./package.json": "./package.json" },
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } },
  "engines": { "node": ">=20" }
}
```

`cordis.patch.yml`：

```yaml
- insert:
    - id: dsh-mybridge
      name: dsh-mybridge
      config: {}
```

`index.js`（最小可加载壳）：

```js
export const name = 'dsh-mybridge';
export const inject = ['tools'];

export function apply(ctx, rawConfig = {}) {
  const config = { port: 9222, ...rawConfig };
  ctx.effect(() => ctx.tools.register({
    name: 'mybridge_status',
    description: 'Read-only status probe for the local bridge.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async () => ({ ok: true, port: config.port }),
  }));
}
```

把目录作为本地插件/bundle 安装后刷新 DSH，先确认工具出现并调用只读 `mybridge_status`。`config` 字段的取值与失败提示要写进 README；不要把真实路径或密钥写进默认值。

## 7. 权限与安全

- **只接可信 Agent**。ACP 子代理以当前用户身份运行；`@miorin/dsh-acp-agents` 不提供沙箱，DSH 的权限预设也约束不了它；`dsh-cursor-dev` 对 ACP 权限请求自动 `allow_always`/`allow_once`。
- **`allow` 必须显式**：`permission` 默认 `reject`（上游默认），`sessionPermission` 默认 `ask`。只有信任该 Agent 且明确接受后果时才改 `allow`，并在自己的配置里写清原因。作者环境验证时用 `allow`，那是作者环境的选择，不是模板默认；维护者已开启最高权限预设的完整说明、代价与回滚见 [权限与确认](permissions.md)。
- **权限策略不是沙箱**：`reject` 只回答子 Agent 主动发来的 `session/request_permission`；子 Agent 在自身策略内（如 `mode: auto`）直接执行的操作不会被拦住。
- **`ask_dsh`**：`approve_permissions` 默认 `true`（自动 `allow_once`）；要逐项拒绝就显式传 `false`，被拒记录在结果 `permissions` 字段。
- **外部确认**：Qoder CN 不设 `trust`，保留每次工具调用确认；OpenCode 保留自己的确认设置；WorkBuddy 的界面待响应请求由 leader 代答或升级。
- **不记录密钥**：令牌、Cookie、API key 走环境变量或系统凭据存储；不要写进 `cordis.patch.yml`、示例、日志、截图；日志输出前脱敏（路径、账号、会话 ID）。仓库里一律用占位符。
- **不泄露日志**：stdout 只走协议帧；stderr 尾部只保留诊断所需；日志有轮转与上限；公开前做隐私扫描（本仓库有 `scripts/check-public-safe.mjs`）。
- **输入校验**：`cwd` 必须是存在目录的绝对路径；限制 prompt 长度；只允许配置好的 profile；不把模型输出拼成 shell 命令。
- **输出不可信**：成员的回复、diff、测试结论都要由 leader 读文件/跑测试复核。
- **最小权限**：作者环境 DSH profile 是 `danger-full-access` + `approval: never`，这是作者环境现状，不要照抄为你的默认；给新 Agent 用独立 profile、独立工作目录。

## 8. 测试清单

| 层级 | 测什么 | 怎么做 | 是否花额度 |
|---|---|---|---|
| L1 mock 单测 | 协议状态机、权限选择、超时、取消、锁 | 假 ACP server（[`test/fake-acp.js`](../bridges/dsh-bridge-mcp/test/fake-acp.js)）、假 MCP client；`dsh-bridge-mcp` 的 `npm test` 是 9 组集成测试 | 否 |
| L2 协议测试 | `initialize`/`session/new`/`prompt`/`session/update`；畸形 JSON；未知方法；RPC 错误；协议版本不符；stdin EPIPE；子进程退出 | 对假 server 断言，不联网 | 否 |
| L3 真实冒烟 | 最小任务真的能返回；文件改动可见；清理干净 | 显式环境变量开关（如 `dsh-cursor-dev` 的 `DSH_CURSOR_LIVE_TESTS=1`、桥的 `node test/real-acp.js`）；只发一句短 prompt；记录日期/环境/版本 | **是**，默认不跑 |
| 失败矩阵 | 见下表 | 每格写期望行为并留输出 | 多为否 |

| 失败场景 | 期望行为 |
|---|---|
| 可执行文件不存在 / 不可执行 | 报 `ENOENT`/`EACCES` 并给出配置提示；不要静默重试 |
| 未登录 / 认证失败 | 报明确错误（如 `Authentication required`），不重试同一 Agent；记录后换有额度的成员 |
| Cursor 缺 `--trust acp` | `session/new` 返回 `-32600 Workspace Trust Required`；按文档补参数 |
| `initialize` 超时 / 不回应 | 在启动预算内取消并清理子进程；报握手失败 |
| prompt 超时（已有部分文本） | 报超时并附已收到的部分答案；清理诊断可见 |
| 取消 | 发 `session/cancel` 后等待结束；5 秒后 `still_running: true`；不谎报已停 |
| 权限被拒 | 继续能做的部分；结果/完成通知里记录被拒次数与剩余工作 |
| 子进程运行中崩溃 | 正在跑的任务标 `error` 并带 stderr 尾部；不悬挂 |
| 同一会话重复提交 | 返回 busy 错误，提示用 `dsh_result` / `dsh_cancel` 或另开 session |
| 并发上限 | 超过全局上限时返回可操作错误，不丢任务 |
| 信箱重复投递 / 过期锁 | 消费端按 id 去重；陈旧锁 15 秒后回收；锁等待超时报 busy |
| CDP 选择器缺失 / UI 改版 | 明确报错并附应用版本；不要盲目点击 |

发布前的硬规则：

- 测试输出写进 `VERIFICATION.md`：命令、日期、环境、实际输出、**未验证项**。跳过的测试不能写成通过。
- 默认测试不调用付费 Agent、不联网、不发真实消息；真实冒烟用显式开关隔离。
- 测试用隔离状态（如 `DSH_BRIDGE_HOME=<TEST_HOME>`）与临时工作区，结束后清理。
- 本仓库现状：`dsh-bridge-mcp` 的 `npm test` 9/9 PASS（假 ACP，见 [VERIFICATION](../bridges/dsh-bridge-mcp/VERIFICATION.md)）；本轮 leader 摘要关通过豆包桥完成真实收发（4 张派工摘要卡，另有纠偏、验证派工与追加复核摘要）。真实 Qoder CN / OpenCode / Marvis / WorkBuddy 未在本仓库复测，Cursor / DSH 自举为作者环境历史验证。

## 9. 发布与维护

- **版本矩阵**：在 README 写清 DSH 版本范围（`engines.dsh`）、Node 版本、Agent CLI 版本、操作系统与“在哪一版上验证过”。例如 `@miorin/dsh-acp-agents@0.2.1` 声明 `engines.dsh: >=0.3.0-alpha.1 <0.3.1-0`；`dsh-cursor-dev@0.12.16` 声明 DSH `>=0.2.0-rc.1`、Node `^22.19.0 || >=24.0.0`。范围是声明，不等于每个组合都验证过。
- **变更日志**：工具改名、配置键增删、默认权限变化、选择器更新都要写进 `CHANGELOG.md` 与对应 Agent 页。
- **弃用策略**：先公告再移除；能保留旧工具名一个 minor 版本就保留并标注 deprecated；移除时写迁移指引。已知教训：旧本地 link 版 `dsh-acp-agents@1.0.0` 在 DSH 0.3.0 下 `acp_delegate` 报 `Cannot read properties of undefined (reading 'id')`，已移除；新工具是 `ask_acp`，旧 `acp_delegate` / `acp_agents` 不再存在，**不要写进文档当可用**。
- **升级回归**：每次升级 DSH / 插件 / Agent CLI 后至少重跑 `initialize` + `session/new` + 一次小 `ask_acp`；升级前备份 profile；配置校验会拒绝未知字段，按 changelog 迁移。
- **文档与示例一起发布**：示例只用占位符；相对链接可解析；跑隐私扫描；示例 JSON 可解析；不把真实配置、日志、截图、会话记录、本机路径带进仓库。
- **隐私与安全**：漏洞走私下渠道报告；issue/日志里不贴令牌；公开仓库不含 `_control/` 与运行时产物。
- **边界**：不把“配置存在”写成“已验证”；不承诺未验证的 ACP/MCP 能力；不发布真实账号额度/流水。

## 10. 反模式清单

| 反模式 | 为什么错 | 正确做法 |
|---|---|---|
| 把旧 `dsh-acp-agents@1.0.0` 的 `acp_delegate` / `acp_agents` 当可用 | 在 DSH 0.3.0 下报错、已从 profile 移除 | 用 `@miorin/dsh-acp-agents@0.2.1` 的 `ask_acp` |
| Windows 直接 `spawn("cursor-agent")` 或裸 `dsh` | 宿主不解析 `.cmd`，报 `ENOENT` | `cmd.exe /d /c <CMD 绝对路径>` |
| 配 Cursor ACP 忘了 `--trust acp` | `session/new` 返回 `-32600 Workspace Trust Required` | 在 args 里显式加 `--trust acp`，并确认工作目录可信 |
| 认为 `permission: reject` 就是沙箱 | 它只回答主动发来的权限请求；自治模式可能不问 | 只接可信 Agent；按最小权限配置；复核改动 |
| 把信箱当推送 / 一直等回复 | 对方不调用工具就永远读不到；等待会超时 | 在对方提示词里要求先 `check_inbox`；有限等待；或改用 `ask_dsh` |
| 期待 `ask_acp` 完成后继续追问同一个子代理 | 一次性子进程，没有续聊句柄 | 用同 profile 的新 `ask_acp` 带上下文再派；多轮用 `cursor_code`/`ask_dsh`/ACP 面板 |
| 把 `cursor_code` 和 `ask_acp` 的配置/会话混用 | 两个独立插件、两套传输与会话模型 | 分开配置、分开记 `sessionLabel`/profile |
| 未验证就宣称 Qoder CN 支持 ACP | 现有证据只有 MCP 桥 + 信箱 | 写“未验证”；先探测 `initialize` 再说 |
| 在示例/日志里放本机路径、账号、令牌、会话 ID | 隐私泄露，公开仓库不可接受 | 占位符 + 脱敏 + 隐私扫描 |
| 把 CDP 选择器当稳定契约 | DOM/类名/语言随版本变 | 语义选择器、按版本维护、升级后回归 |
| 优先写 UI 自动化，尽管有 ACP/MCP/CLI | 脆弱、不可审计、无结构化权限 | 按 ACP → MCP → CLI → CDP 顺序选 |
| 默认测试里调用真实付费 Agent | 花额度、不可重复 | mock 单测默认；真实冒烟显式开关 |
| 吞掉 stderr/错误码，只报“失败” | 无法定位登录/信任/参数问题 | 保留诊断尾部并脱敏，明确错误类型 |
| 超时/取消后仍报成功或已停止 | 误导演排决策 | 区分 `cancelled` / `timed_out` / `error`；保留部分答案与 `still_running` |
| 多个成员并行改同一文件 / 同 workspace | 改动互相覆盖、报告串味 | 单写者或拆目录/worktree；leader 审 diff |
| 把配置存在、`status` 可达当作登录成功 | 作者环境 WorkBuddy `wb_bridge_status` 可用但 `wb_run_agent` 报未登录 | 以一次最小真实调用结果为准 |

## 附：新 Agent 上线检查表

- [ ] 能力档案：命令/版本/登录/端口/ACP/MCP/CLI/UI，证据齐全
- [ ] 选定协议并写明理由；没有绕开已有标准接口
- [ ] 统一契约字段已对照（输入、输出、状态、取消、权限、超时、会话、并发）
- [ ] 握手与取消最小示例跑通（先 mock，再真实冒烟）
- [ ] 权限默认保守、`allow` 显式；无密钥进入配置或日志
- [ ] 信箱（如用）说明拉取模型、锁、去重、容量
- [ ] 测试记录写入 `VERIFICATION.md`，未验证项单列
- [ ] 文档/示例/链接/隐私扫描通过；版本矩阵与变更日志已更新
