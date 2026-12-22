# Marvis 接入 dsh-marvis

把本机 Marvis 桌面客户端通过 CDP 接到 DeepSeek Harness（dsh）：查界面状态、读当前会话、在 Marvis 界面里发消息、新建会话，或在缺少调试端口时带端口启动。插件源码与配置表见 [bridges/dsh-marvis/README.md](../../bridges/dsh-marvis/README.md)，验证记录见 [VERIFICATION.md](../../bridges/dsh-marvis/VERIFICATION.md)。

## 前提

- Windows，已安装并登录 Marvis 桌面客户端。
- 知道 Marvis 的安装根目录（下称 `<MARVIS_INSTALL_ROOT>`，其下为按版本命名的子目录）或 `Marvis.exe` 的绝对路径（下称 `<MARVIS_EXE>`）；本仓库不内置任何真实安装路径。
- Marvis 必须以 `--remote-debugging-port=<port>` 启动，且**工作目录必须是 Marvis 自己的安装目录**，否则可能立即退出。
- Node.js：`package.json` 要求 `>=20`，但 CDP 调用依赖全局 `WebSocket`，建议 Node >= 22.4。
- 本插件已作为 DSH 本地插件/bundle 安装（见 [README](../../bridges/dsh-marvis/README.md)）。

## 配置

插件条目 `id: dsh-marvis` 的 `config`：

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

- `installRoot` 默认占位符 `<MARVIS_INSTALL_ROOT>`，也可用环境变量 `DSH_MARVIS_INSTALL_ROOT`；`exe` 默认占位符 `<MARVIS_EXE>`，也可用 `DSH_MARVIS_EXE`。
- `marvis_launch` 会先扫描 `installRoot` 下数字开头的版本子目录（按版本号降序）寻找 `Marvis.exe`，找不到再退回 `exe`；都未配置或不存在时明确报错。
- `port` 默认 `9333`。

## 启动方式（CDP 端口 + 工作目录）

手动启动（工作目录切到 `Marvis.exe` 所在目录）：

```powershell
Set-Location "<MARVIS_EXE_DIR>"
& "<MARVIS_EXE>" --remote-debugging-port=9333
```

或调用工具 `marvis_launch({})`：端口已应答时直接返回 `alreadyRunning: true`；否则写一个临时 `.cmd`（先 `cd /d` 到 exe 所在目录再 `start`），通过 Windows 计划任务启动并等待端口就绪。

该插件**不会结束**已有 Marvis 进程：如果 Marvis 已在运行但没带调试端口，请先手动关闭，再调用 `marvis_launch`。

## DSH 工具名

- `marvis_status`：检查 CDP 可达性与界面状态（只读）。
- `marvis_read`：读取当前会话最近消息，可传 `limit`（只读）。
- `marvis_send`：在界面里输入并点击发送，可传 `text`、`waitMs`；会在 Marvis 账号内真实发送。
- `marvis_new_chat`：点击新建对话。
- `marvis_launch`：缺少调试端口时带端口启动 Marvis（不终止已有进程）。

## 最短验证

```powershell
node --check bridges/dsh-marvis/index.js
```

在 dsh 加载插件后（Marvis 已带调试端口启动）：

1. `marvis_status({})` → `ok: true`，`ui.composer.found`、`ui.sendButton.found` 为真。
2. `marvis_read({ limit: 5 })` → 返回当前会话最近消息（只读，不发消息）。
3. 发送验证请自行在测试会话里调用 `marvis_send`；本仓库未执行真实消息发送，也未启动 Marvis。

## 已知限制

- Marvis 的界面是 Web 客户端（`https://marvis-client.yyb.qq.com/`），选择器为 CSS Module 哈希类名，版本更新后可能失效，需改 `index.js` 顶部常量。
- 插件不终止受保护的 Marvis 进程；已有实例未带端口时需手动关闭后再启动。
- `marvis_send` 用轮询判断回复稳定，不是 token 级流式；超时会返回 `timedOut: true` 与已读到的部分回复。
- CDP 端口只绑 `127.0.0.1`，但本机任何进程都能借它控制 Marvis；不用时关闭 Marvis 或下次不带调试参数启动。
- `marvis_launch` 仅面向 Windows，使用 `schtasks` 与临时 `.cmd`。
- 作者环境曾验证过这些工具，版本敏感；本仓库只做了语法检查、ESM 导入与占位符失败路径检查，未复测真实客户端。
