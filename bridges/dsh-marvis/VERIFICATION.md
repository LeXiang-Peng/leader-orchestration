# dsh-marvis 验证记录

验证日期：2026-12-22。环境：Windows，Node v24.22.3。所有命令均在仓库根目录执行，未启动 Marvis/Electron，未发送真实消息，未修改源插件目录。

## 语法检查

| 命令 | 结果 |
|---|---|
| `node --check bridges/dsh-marvis/index.js` | exit 0，无输出 |

## ESM 加载检查

```powershell
node --input-type=module -e "const m=await import('./bridges/dsh-marvis/index.js'); console.log(JSON.stringify({name:m.name,inject:m.inject,exports:Object.keys(m)}))"
```

输出：`{"name":"dsh-marvis","inject":["tools"],"exports":["apply","inject","name"]}`，exit 0。

## 占位符失败路径检查

用假 `ctx` 加载 `apply({})` 后直接调用 `marvis_launch({})`（本机 9333 无服务，不启动进程）：

输出：`{"ok":false,"reason":"Marvis executable is not configured: set config.exe / config.installRoot (or env DSH_MARVIS_EXE / DSH_MARVIS_INSTALL_ROOT)"}`，exit 0。

说明默认 `installRoot` 为 `<MARVIS_INSTALL_ROOT>`、`exe` 为 `<MARVIS_EXE>` 时会在写启动脚本前明确报错；可用 `config.installRoot` / `config.exe` 或环境变量 `DSH_MARVIS_INSTALL_ROOT` / `DSH_MARVIS_EXE` 覆盖。

## 隐私扫描

`node scripts/check-public-safe.mjs --root bridges/dsh-marvis` → `PASS: privacy scan clean (6 public text files checked)`，exit 0。

人工检查：原默认 `installRoot` 与 `exe` 绝对路径已替换为占位符；README 中的日期/版本流水已改写为通用说明；无账号、token、真实用户名或截图。

## 脱敏与文件清单

- 复制：`index.js`、`package.json`、`cordis.patch.yml`、`README.md`（后两者之外按需重写说明）。
- 新增：`LICENSE`（MIT，Copyright 2026 dsh-marvis contributors）、本文件。
- 代码改动：默认 `installRoot` / `exe` 改为 `process.env.DSH_MARVIS_INSTALL_ROOT || '<MARVIS_INSTALL_ROOT>'`、`process.env.DSH_MARVIS_EXE || '<MARVIS_EXE>'`；`marvis_launch` 在写启动脚本前检查可执行文件是否已配置；头部注释去掉“某日/某版本已验证”的表述。
- 未复制 `node_modules`、`.git`、tmp、日志或截图。

## 未验证项

- 未启动 Marvis 客户端，未实际连接 CDP，未验证页面选择器在当前 Marvis 版本下仍匹配。
- 未验证 `marvis_status` / `marvis_read` / `marvis_send` / `marvis_new_chat` 的真实运行结果。
- 未验证 `marvis_launch` 的计划任务启动与工作目录行为（仅验证了占位符错误路径）。
- 未在 DSH 宿主中实际安装/加载本插件（仅验证模块可导入、`node --check` 通过）。
