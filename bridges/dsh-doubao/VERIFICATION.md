# dsh-doubao 验证记录

验证日期：2026-12-22。环境：Windows，Node v24.22.3。本目录交付时的语法/导入检查在仓库根目录执行，未启动豆包/Electron、未发送真实消息；随后 leader 在摘要关中通过已运行的豆包实例实际使用了本插件，见下。

## 语法检查

| 命令 | 结果 |
|---|---|
| `node --check bridges/dsh-doubao/index.js` | exit 0，无输出 |

## ESM 加载检查

```powershell
node --input-type=module -e "const m=await import('./bridges/dsh-doubao/index.js'); console.log(JSON.stringify({name:m.name,inject:m.inject,exports:Object.keys(m)}))"
```

输出：`{"name":"dsh-doubao","inject":["tools"],"exports":["apply","inject","name"]}`，exit 0。

## 占位符失败路径检查

用假 `ctx` 加载 `apply({})` 后直接调用 `doubao_relaunch({confirm:true})`（不接触豆包进程）：

输出：`{"ok":false,"reason":"Doubao executable is not configured: set config.exe (or env DSH_DOUBAO_EXE) to the full path of Doubao.exe"}`，exit 0。

说明默认 `exe` 为 `<DOUBAO_EXE>` 时会在结束进程前明确报错；可用 `config.exe` 或环境变量 `DSH_DOUBAO_EXE` 覆盖。

## 隐私扫描

`node scripts/check-public-safe.mjs --root bridges/dsh-doubao` → `PASS: privacy scan clean (6 public text files checked)`，exit 0。

人工检查：原默认 exe 绝对路径已替换为占位符；README 中的日期/版本流水已改写为通用说明；无账号、token、真实用户名或截图。

## 脱敏与文件清单

- 复制：`index.js`、`package.json`、`cordis.patch.yml`、`README.md`（后两者之外按需重写说明）。
- 新增：`LICENSE`（MIT，Copyright 2026 dsh-doubao contributors）、本文件。
- 代码改动：默认 `exe` 改为 `process.env.DSH_DOUBAO_EXE || '<DOUBAO_EXE>'`；`doubao_relaunch` 增加可执行文件未配置检查；头部注释去掉“某日/某版本已验证”的表述。
- 未复制 `node_modules`、`.git`、tmp、日志或截图。

## 未验证项

- 未在全新环境重新启动豆包客户端；未验证当前豆包版本下所有页面选择器。
- `doubao_status`、`doubao_new_chat`、`doubao_send` 已在 leader 摘要关实测；未验证 `doubao_read` / `doubao_sessions` / `doubao_open` 的完整结果。
- 未验证 `doubao_relaunch` 的计划任务重启路径（仅验证了占位符错误路径）。
- 未在全新 DSH profile 中重新安装/加载本插件（仅验证模块可导入、`node --check` 通过；当前会话已加载的插件来自本机原安装）。

## leader 摘要关实测（2026-12-22）

- 本轮 leader 调用 `doubao_new_chat` 新建会话，再用 `doubao_send` 发送派工摘要请求，返回 `ok: true, sent: true` 与 4 张派工摘要卡；随后对纠偏、验证派工与追加复核摘要再次收发并收到回复。
- 这验证了本插件的 `doubao_new_chat` + `doubao_send` 在本机当前豆包实例上的基本收发；不构成 `doubao_relaunch` / `doubao_open` / `doubao_sessions` 的完整验证。
