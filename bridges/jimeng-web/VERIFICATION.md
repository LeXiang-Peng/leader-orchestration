# jimeng-web 验证记录

- 本仓库验证日期：2026-12-22。
- 环境：Windows；Node.js v24.22.3。
- 本轮只做语法检查，未启动 Edge、未登录即梦、未发送真实提示词、未消耗积分。

## 语法检查

```powershell
node --check bridges/jimeng-web/jimeng-enter-agent.mjs
node --check bridges/jimeng-web/jimeng-send-test.mjs
node --check bridges/jimeng-web/cdp-eval.mjs
```

结果：三个脚本均退出 0、无输出。

## 历史验证（作者环境，2026-12-19）

- 通过专用 Edge CDP 打开 `https://jimeng.jianying.com/ai-tool/home`，进入「Agent 模式」，使用「提示词」输入框提交过一条只要求回复文本的探针；页面返回了探针回复。
- 历史记录显示该次操作产生了 1 点积分消耗；具体余额、账号、workspace ID 不公开。
- 官方 `dreamina` CLI 当时因会员限制不可用；本目录只涉及网页 Agent。

## 未验证项

- 未在当前即梦网页版本上复测选择器、Agent 模式入口、回复轮询和真实发送。
- 未验证 Edge 安装路径、登录流程、额度/会员状态、生成任务与取消行为。
- 未验证长时间运行、并发会话、页面改版后的恢复。
