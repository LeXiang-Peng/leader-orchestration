# dsh-marvis

通过 Chrome DevTools Protocol（CDP）从 DeepSeek Harness（dsh）驱动本机 Marvis 桌面客户端：查状态、读当前会话、在界面里发消息、新建会话，或在缺少调试端口时启动 Marvis。

> 面向 Windows。作者环境曾验证过这些工具，但 Marvis 的界面样式名会随版本变化，**请按你的 Marvis 版本复测**。本仓库只做了语法检查，未启动 Electron、未发送真实消息。

## 前提

- Windows，已安装并登录 Marvis 桌面客户端。
- Marvis 需带 `--remote-debugging-port=<port>` 启动（默认端口 `9333`），并且工作目录必须是 Marvis 自己的安装目录（从其它目录启动时可能立即退出）。
- Node.js：`package.json` 声明 `>=20`，但实际 CDP 调用使用全局 `WebSocket`，建议 Node >= 22.4。
- 无需第三方 npm 依赖。

## 安装

把本目录作为本地 DSH 插件 / bundle 交给 DSH 插件管理安装（`package.json` 已声明 `dsh.bundle.patch` 指向 `cordis.patch.yml`），安装后刷新 dsh 页面。具体安装命令因 DSH 版本而异，以你的 DSH 文档为准。

## 配置

插件条目 `id: dsh-marvis`，`config` 可覆盖以下默认值：

```yaml
- insert:
    - id: dsh-marvis
      name: dsh-marvis
      config:
        port: 9333
        installRoot: "<MARVIS_INSTALL_ROOT>"
        exe: "<MARVIS_EXE>"
        waitMs: 60000
        readLimit: 30
        relaunchWaitMs: 25000
```

| 键 | 默认 | 说明 |
|---|---|---|
| `port` | `9333` | Marvis 启动参数 `--remote-debugging-port` 的端口 |
| `installRoot` | `<MARVIS_INSTALL_ROOT>` | 安装根目录，其下按数字开头命名的版本子目录会被自动探测；也可用环境变量 `DSH_MARVIS_INSTALL_ROOT` |
| `exe` | `<MARVIS_EXE>` | `Marvis.exe` 的绝对路径，作为自动探测失败时的回退；也可用环境变量 `DSH_MARVIS_EXE` |
| `waitMs` | `60000` | `marvis_send` 等待助手回复的默认毫秒数 |
| `readLimit` | `30` | `marvis_read` 默认返回的消息条数 |
| `relaunchWaitMs` | `25000` | `marvis_launch` 等待 CDP 端口就绪的上限（毫秒） |

`marvis_launch` 先在 `installRoot` 下查找版本号目录（按版本号降序）中的 `Marvis.exe`，找不到再用 `exe`。两者都未配置或不存在时，会在启动前报错提示设置 `config.exe` / `config.installRoot`（或对应环境变量）。

## 启动 Marvis

- 手动启动：在 Marvis 安装目录下执行 `"<MARVIS_EXE>" --remote-debugging-port=9333`（工作目录必须是 `Marvis.exe` 所在目录）。
- 或调用工具 `marvis_launch({})`：若端口已应答则直接返回 `alreadyRunning: true`；否则在临时目录写一个 `.cmd` 启动脚本（先 `cd /d` 到 exe 所在目录），通过 Windows 计划任务启动并等待端口就绪。
- 该插件**不会结束**正在运行的 Marvis 进程；如果 Marvis 正在运行但没带调试端口，请先手动关闭，再调用 `marvis_launch`。

## 工具（5 个）

- `marvis_status`：检查 CDP 是否可达，返回页面、输入框、发送按钮、用户消息数、助手卡片数（只读）。
- `marvis_read`：读取当前打开会话的最近消息（`limit`，只读）。
- `marvis_send`：向当前会话输入并点击发送（`text`、可选 `waitMs`），等待新的稳定助手回复；使用 CDP 受信任输入事件。
- `marvis_new_chat`：点击新建对话控件。
- `marvis_launch`：缺少调试端口时带端口启动 Marvis（不终止已有进程）。

## 最短验证

```powershell
node --check index.js
```

在 DSH 中加载插件后（Marvis 已带调试端口启动）：

1. `marvis_status({})` → `ok: true`，`ui.composer.found` 与 `ui.sendButton.found` 为真。
2. `marvis_read({ limit: 5 })` → 返回当前会话最近消息（只读，不发消息）。
3. 如需验证发送，请自行在测试会话中调用 `marvis_send`；本仓库未执行真实消息发送。

完整记录见 [VERIFICATION.md](VERIFICATION.md)。

## 已知限制

- Marvis 的界面是 Web 客户端（`https://marvis-client.yyb.qq.com/`），选择器为 CSS Module 哈希类名，升级后可能失效；需调整 `index.js` 顶部常量。
- 插件不尝试结束受保护的 Marvis 进程；已有实例未带端口时需要手动关闭。
- `marvis_send` 通过轮询界面判断回复是否稳定，不是 token 级流式；超时返回 `timedOut: true` 和已读到的部分回复。
- 发送会在你登录的 Marvis 账号内真实执行并消耗该账号额度。
- CDP 端口只绑 `127.0.0.1`，但本机任何进程都能借它控制 Marvis；不用时关闭 Marvis 或下次不带调试参数启动。
- `marvis_launch` 使用 Windows `schtasks` 与临时 `.cmd`，仅面向 Windows。
- 本仓库未在真实 Marvis 客户端上重新实测上述工具。

## 许可

MIT，见 [LICENSE](LICENSE)。
