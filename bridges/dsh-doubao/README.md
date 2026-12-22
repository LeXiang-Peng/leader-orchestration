# dsh-doubao

通过 Chrome DevTools Protocol（CDP）从 DeepSeek Harness（dsh）驱动本机豆包桌面客户端：查状态、读当前会话、在界面里发消息、新建/切换会话，或在缺少调试端口时重启豆包。

> 面向 Windows。作者环境曾验证过这些工具，但豆包界面更新很快，DOM 选择器版本敏感，**请按你的豆包版本复测**。本仓库的交付前检查未启动 Electron；随后 leader 摘要关通过本插件实际调用 `doubao_new_chat` + `doubao_send` 并收到回复。

## 前提

- Windows，已安装并登录豆包桌面客户端。
- 豆包需带 `--remote-debugging-port=<port>` 启动（默认端口 `9222`），否则 `/json/list` 连不上。
- Node.js：`package.json` 声明 `>=20`，但实际 CDP 调用使用全局 `WebSocket`，建议 Node >= 22.4。
- 无需第三方 npm 依赖。

## 安装

把本目录作为本地 DSH 插件 / bundle 交给 DSH 插件管理安装（`package.json` 已声明 `dsh.bundle.patch` 指向 `cordis.patch.yml`），安装后刷新 dsh 页面。具体安装命令因 DSH 版本而异，以你的 DSH 文档为准。

## 配置

插件条目 `id: dsh-doubao`，`config` 可覆盖以下默认值：

```yaml
- insert:
    - id: dsh-doubao
      name: dsh-doubao
      config:
        port: 9222
        exe: "<DOUBAO_EXE>"
        waitMs: 60000
        readLimit: 30
        relaunchWaitMs: 25000
```

| 键 | 默认 | 说明 |
|---|---|---|
| `port` | `9222` | 豆包启动参数 `--remote-debugging-port` 的端口 |
| `exe` | `<DOUBAO_EXE>` | `Doubao.exe` 的绝对路径；必须替换成你的实际路径，或用环境变量 `DSH_DOUBAO_EXE` 提供 |
| `waitMs` | `60000` | `doubao_send` 等待助手回复的默认毫秒数 |
| `readLimit` | `30` | `doubao_read` 默认返回的消息条数 |
| `relaunchWaitMs` | `25000` | `doubao_relaunch` 等待 CDP 端口就绪的上限（毫秒） |

`exe` 仍是占位符或文件不存在时，`doubao_relaunch` 会在结束豆包进程前报错，提示配置可执行文件路径。

## 启动豆包

- 手动启动：`"<DOUBAO_EXE>" --remote-debugging-port=9222`（先退出当前豆包实例）。
- 或调用工具 `doubao_relaunch({ confirm: true })`：它会结束正在运行的 `Doubao.exe`，通过 Windows 计划任务带调试端口重启，等待端口应答后删除临时任务。需要先配置好 `exe` / `DSH_DOUBAO_EXE`。
- `doubao_status` 可检查 CDP 是否可达及界面状态。

## 工具（7 个）

- `doubao_status`：检查 CDP 是否可达，返回页面、输入框、发送按钮、消息数、是否流式中（只读）。
- `doubao_read`：读取当前打开会话的最近消息（`limit`，只读）。
- `doubao_send`：向当前会话输入并点击发送（`text`、可选 `waitMs`），等待新的助手回复；使用 CDP 受信任输入事件。
- `doubao_new_chat`：点击新建会话控件。
- `doubao_sessions`：列出侧栏会话卡片（索引、id、是否选中、标题；只读）。
- `doubao_open`：按 `doubao_sessions` 的索引打开会话。
- `doubao_relaunch`：带调试端口重启豆包（需 `confirm: true`）。

## 最短验证

```powershell
node --check index.js
```

在 DSH 中加载插件后（豆包已带调试端口启动）：

1. `doubao_status({})` → `ok: true`，`ui.composer.found` 与 `ui.sendButton.found` 为真。
2. `doubao_read({ limit: 5 })` → 返回当前会话最近消息（只读，不发消息）。
3. 如需验证发送，请在测试会话中调用 `doubao_send`；本轮 leader 摘要关已实际发送并收到 4 张派工摘要卡，另有纠偏、验证派工与追加复核摘要（`doubao_new_chat` → `doubao_send`）。

完整记录见 [VERIFICATION.md](VERIFICATION.md)。

## 已知限制

- 选择器（`chat_input_input`、`chat_input_send_button`、`message-list`、`conversation-list-v2-item` 等）依赖豆包当前页面结构，升级后可能失效，需要调整 `index.js` 顶部常量。
- `doubao_send` 通过轮询界面判断回复是否稳定，不是 token 级流式；超时返回 `timedOut: true` 和已读到的部分回复。
- 发送会在你登录的豆包账号内真实执行并消耗该账号额度。
- CDP 端口只绑 `127.0.0.1`，但本机任何进程都能借它控制豆包；不用时关闭豆包或下次不带调试参数启动。
- `doubao_relaunch` 使用 Windows `taskkill` / `schtasks`，仅面向 Windows；它会强制结束正在运行的豆包。
- 本仓库在真实豆包实例上实测了 `doubao_status`、`doubao_new_chat`、`doubao_send`（摘要关）；未复测 `doubao_relaunch` / `doubao_open` / `doubao_sessions` / `doubao_read` 等其余工具或全新安装。

## 许可

MIT，见 [LICENSE](LICENSE)。
