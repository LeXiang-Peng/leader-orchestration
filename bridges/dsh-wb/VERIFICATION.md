# dsh-wb 验证记录

验证日期：2026-12-22。环境：Windows，Node v24.22.3。所有命令均在仓库根目录执行，未启动 WorkBuddy/Electron，未发送真实消息，未修改源插件目录。

## 语法检查

| 命令 | 结果 |
|---|---|
| `node --check bridges/dsh-wb/index.js` | exit 0 |
| `node --check bridges/dsh-wb/client.js` | exit 0 |
| `node --check bridges/dsh-wb/domains/sync/index.js` | exit 0 |
| `node --check bridges/dsh-wb/domains/sync/sync-core.js` | exit 0 |
| `node --check bridges/dsh-wb/domains/sync/wb-assets.js` | exit 0 |
| `node --check bridges/dsh-wb/domains/bridge/index.js` | exit 0 |
| `node --check bridges/dsh-wb/domains/bridge/wb-runner.js` | exit 0 |
| `node --check bridges/dsh-wb/domains/gui/index.js` | exit 0 |
| `node --check bridges/dsh-wb/domains/gui/wb-gui.js` | exit 0 |
| `node --check bridges/dsh-wb/domains/chat/index.js` | exit 0 |
| `node --check bridges/dsh-wb/domains/chat/wb-lite.js` | exit 0 |

以上命令均无输出、退出码 0（改动 `domains/chat/wb-lite.js`、`domains/bridge/wb-runner.js` 注释后已重跑，仍为 exit 0）。

## ESM 加载检查

```powershell
node --input-type=module -e "const m=await import('./bridges/dsh-wb/index.js'); console.log(JSON.stringify({name:m.name,inject:m.inject,domains:m.DOMAINS,exports:Object.keys(m)}))"
```

输出：`{"name":"dsh-wb","inject":["tools","webServer"],"domains":["sync","bridge","gui","chat"],"exports":["CATALOG","DOMAINS","apply","inject","name"]}`，exit 0。

## 隐私扫描

`node scripts/check-public-safe.mjs --root bridges/dsh-wb` → `PASS: privacy scan clean (19 public text files checked)`，exit 0。

- 隐私扫描曾报 `domains/chat/wb-lite.js` 示例路径含用户名样例；已将三行改为 `<USER_HOME>` / `<user-home-slug>`，并把 `domains/bridge/wb-runner.js` 注释中的用户目录写法改为 `<USER_HOME>/**`，随后重跑 `node --check` 与隐私扫描。
- 人工复核：`client.js`、`domains/`、`locale/` 未发现真实账号、token、Cookie 或本机用户路径。

## 脱敏与清理

- 保留：`index.js`、`client.js`、`package.json`、`cordis.patch.yml`、`domains/`（9 个 JS 文件）、`locale/{en,zh}.json`、原 `LICENSE`（MIT，Copyright (c) 2026 YE-ZINAN，未改动）。
- 新增：`docs/architecture.md`（重写为通用架构/配置/限制说明，替换原 4 份含本机实测流水与日期的详细文档）、`README.md`（重写）、本文件。
- 删除（未复制）：`LOCAL-NOTES.md`、`screenshots.json`、`docs/shots/`（个人截图）、`domains/bridge/out/`（含本机路径与任务预览的日志）、`domains/sync/out/`（含本机路径的技能镜像）、`.gitignore`、`.gitattributes`、`node_modules`、`.git`、tmp。
- 代码改动：`domains/gui/wb-gui.js` 去掉写死的自定义安装路径与基于 homedir 的候选探测，回退值改为占位符 `<WORKBUDDY_EXE>`；`domains/gui/index.js` 的 `workbuddyExe` 默认改为 `process.env.DSH_WORKBUDDY_EXE || '<WORKBUDDY_EXE>'`（仍保留 config 覆盖；WorkBuddy 已在运行时优先取运行中进程路径）。`package.json` 去掉截图相关 files 项与指向原仓库的 repository/homepage 字段。
- `wb-lite.js` / `wb-runner.js` 注释中的本机路径样例改为通用占位符。

## 未验证项

- 未启动 WorkBuddy，未实际连接 CDP（9223），未验证 GUI 选择器、发送、切模型、`wb_gui_relaunch` 在当前 WorkBuddy 版本下的行为。
- 未运行 `codebuddy` CLI，未验证 `bridge` 的 `wb_run_agent` / 作业管理 / 权限档，也未验证 `chat` 的流式路由与面板。
- 作者环境历史（2026-12-19）：无界面 `wb_run_agent` 因未登录返回 `Authentication required. Please use /login command`（exitCode 0 但 result 为 null），当时未通过；本仓库未复测。详见 [兼容矩阵](../../docs/compatibility.md)。
- 未验证 `sync` 的读写/同步/技能镜像在真实 WorkBuddy 数据目录上的行为。
- 未在 DSH 宿主中实际安装/加载本插件；原仓库的测试文件未随包复制，本仓库只做了语法检查、ESM 导入与隐私扫描。
- 未验证 `gui.workbuddyExe` 配置覆盖后的实际重启流程（仅静态检查代码路径）。
