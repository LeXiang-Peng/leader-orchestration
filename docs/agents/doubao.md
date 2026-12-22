# 豆包接入 dsh-doubao

把本机豆包桌面客户端通过 CDP 接到 DeepSeek Harness（dsh）：查界面状态、读当前会话、在豆包界面里发消息、新建/切换会话。插件源码与配置表见 [bridges/dsh-doubao/README.md](../../bridges/dsh-doubao/README.md)，验证记录见 [VERIFICATION.md](../../bridges/dsh-doubao/VERIFICATION.md)。

## 前提

- Windows，已安装并登录豆包桌面客户端。
- 知道 `Doubao.exe` 的绝对路径（下称 `<DOUBAO_EXE>`）；本仓库不内置任何真实安装路径。
- Node.js：`package.json` 要求 `>=20`，但 CDP 调用依赖全局 `WebSocket`，建议 Node >= 22.4。
- 本插件已作为 DSH 本地插件/bundle 安装（见 [README](../../bridges/dsh-doubao/README.md) 的安装与配置段）。

## 配置

插件条目 `id: dsh-doubao` 的 `config`：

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

- `exe` 默认是占位符 `<DOUBAO_EXE>`，也可用环境变量 `DSH_DOUBAO_EXE` 提供；未配置时 `doubao_relaunch` 会在结束进程前报错。
- `port` 默认 `9222`，需与豆包启动参数 `--remote-debugging-port` 一致。

## 启动方式（CDP 端口）

先完全退出当前豆包实例，再启动：

```powershell
"<DOUBAO_EXE>" --remote-debugging-port=9222
```

或调用工具 `doubao_relaunch({ confirm: true })`：它会强制结束正在运行的 `Doubao.exe`，通过 Windows 计划任务带 `--remote-debugging-port=<port>` 重启，等待端口应答后删除临时任务。该工具需要先配置 `exe` / `DSH_DOUBAO_EXE`。

## DSH 工具名

- `doubao_status`：检查 CDP 可达性与界面状态（只读）。
- `doubao_read`：读取当前会话最近消息，可传 `limit`（只读）。
- `doubao_send`：在界面里输入并点击发送，可传 `text`、`waitMs`；会在豆包账号内真实发送。
- `doubao_new_chat`：点击新建会话。
- `doubao_sessions`：列出侧栏会话卡片（只读）。
- `doubao_open`：按索引打开会话。
- `doubao_relaunch`：带调试端口重启豆包，需 `confirm: true`。

## 最短验证

```powershell
node --check bridges/dsh-doubao/index.js
```

在 dsh 加载插件后（豆包已带调试端口启动）：

1. `doubao_status({})` → `ok: true`，`ui.composer.found`、`ui.sendButton.found` 为真。
2. `doubao_read({ limit: 5 })` → 返回当前会话最近消息（只读，不发消息）。
3. 发送验证：本轮 leader 的摘要关已通过 `doubao_new_chat` + `doubao_send` 实际发送并收到回复（4 张派工摘要卡，另有纠偏、验证派工与追加复核摘要）；`doubao_relaunch`、`doubao_open`、`doubao_sessions` 等其余工具未复测。

## 已知限制

- 选择器依赖豆包当前 DOM（`chat_input_input`、`chat_input_send_button`、`message-list`、`conversation-list-v2-item` 等），版本更新后可能失效，需改 `index.js` 顶部常量。
- `doubao_send` 用轮询判断回复稳定，不是 token 级流式；超时会返回 `timedOut: true` 与已读到的部分回复。
- CDP 端口只绑 `127.0.0.1`，但本机任何进程都能借它控制豆包；不用时关闭豆包或下次不带调试参数启动。
- `doubao_relaunch` 仅面向 Windows，并会结束正在运行的豆包进程。
- 作者环境曾验证过这些工具，版本敏感；本仓库做了语法检查、ESM 导入、占位符失败路径检查与摘要关真实收发，未复测全部工具或全新安装。
