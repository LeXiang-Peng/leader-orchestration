# Verification — dsh-bridge-mcp

- 验证对象：本目录 `bridges/dsh-bridge-mcp`（从只读源复制的副本，不是源目录）。
- 验证时间：2026-12-22 18:11（Asia/Shanghai）。
- 环境：Windows，Node.js `v24.22.3`，npm `11.19.1`。
- 工作目录：`<REPO_ROOT>\bridges\dsh-bridge-mcp`。

## 实际运行

命令：

```powershell
npm test
```

（`package.json` 中 `test` 脚本为 `node test/run-tests.js`。）

实际输出：

```text
> dsh-bridge-mcp@1.0.0 test
> node test/run-tests.js

PASS  mailbox unit: send, inbox, reply, wait, errors (1011ms)
PASS  mailbox unit: stale lock recovery and concurrent writers (524ms)
PASS  mcp: initialize, tools/list, ping, protocol errors (468ms)
PASS  mcp: ask_dsh wait=true, config options, session continuation (344ms)
PASS  mcp: ask_dsh async job, polling, timeout, busy, cancel (2315ms)
PASS  mcp: permission auto-approve and reject (288ms)
PASS  mcp: prompt failure and worker crash recovery (472ms)
PASS  mcp: idle worker shutdown, list_dsh_sessions, resume after shutdown (765ms)
PASS  mcp: mailbox messaging between qoder and dsh instances (3244ms)

All 9 tests passed
```

结果：**9/9 PASS，退出码 0**。测试只使用 `test/fake-acp.js`，使用系统临时目录并在结束时清理，不联网、不需要 dsh 凭据、不消耗配额。运行后副本目录无新增日志、`.test-home` 或其他运行产物。

## 其他检查

- `node --check server.js`、`node --check lib/*.js`、`node --check test/*.js`：全部通过。
- `package.json`、`examples/configs/qoder-cn/mcp.json`、`examples/configs/opencode/opencode.json`：JSON 解析通过。
- `server.js` 的 `TOOLS` 定义共 9 个工具，与 README 工具表一致。

## 未验证项

- 未运行 `npm run test:real` / `node test/real-acp.js`：需要已登录的 dsh 并会消耗 DeepSeek 配额。
- 未运行 `node test/run-tests.js --sdk`：可选的官方 MCP SDK v2 兼容测试，需要本机有 `@modelcontextprotocol/client`。
- 未运行 `test/dsh-overlay.yml` / `test/dsh-overlay-headless.yml`：它们是已脱敏的模板，`npm test` 不读取；模板中的 `<NODE_EXE>`、`<REPO_ROOT>` 需替换后才能用于真实 headless dsh。
- 未在真实 Qoder CN 或 OpenCode 客户端中加载示例配置做端到端验证；`docs/agents/*.md` 的客户端步骤基于 MCP 配置格式与插件协议。
- 未验证 `package.json` 的 `bin` 在 Windows 上经 npm link 安装后的行为（本包未发布到 npm，保留 `private: true`）。
