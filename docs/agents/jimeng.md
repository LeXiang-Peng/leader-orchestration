# 即梦网页 Agent（实验性）

把即梦网页端的 **Agent 模式** 接到 DSH 的 leader 编排里：用专用 Edge 打开网页，通过 CDP 点击「Agent 模式」，向「提示词」输入框发送任务并轮询页面回复。这是网页自动化，不是官方 API，也不是 DSH 插件；只作实验性分享。

可运行脚本与最小说明见 [`bridges/jimeng-web/`](../../bridges/jimeng-web/README.md)。

## 前提

- Windows；已安装 Microsoft Edge 并能在该浏览器登录即梦。
- Node.js >= 22.4（脚本使用全局 `fetch` 与 `WebSocket`）。
- 使用独立的 Edge profile（`--user-data-dir=<EDGE_PROFILE_DIR>`）；不要复用日常浏览器资料，也不要把该目录提交到仓库。
- 网页 Agent 会消耗账号积分；只在自己的测试会话里用。登录、额度与会员状态由你现场确认。

## 启动专用 Edge

```powershell
& "<EDGE_EXE>" `
  --remote-debugging-port=9225 `
  --user-data-dir="<EDGE_PROFILE_DIR>" `
  https://jimeng.jianying.com/ai-tool/home
```

首次在该窗口登录即梦。默认 CDP 端口 `9225`；可用 `JIMENG_CDP_PORT` 覆盖。调试端口只监听回环地址，但开启时本机任何进程都能控制这个 Edge。

## 运行

```powershell
cd bridges/jimeng-web

# 1. 等待并点击「Agent 模式」
node jimeng-enter-agent.mjs

# 2. 发送探针并轮询回复（会真实发送，可能消耗积分）
node jimeng-send-test.mjs

# 3. 只读诊断页面状态
node cdp-eval.mjs 9225 jimeng
```

`jimeng-send-test.mjs` 默认发送“请只回复：即梦 Agent 探针通过。不要生成图片或视频。”，等待页面出现 `JIMENG_EXPECT`（默认“探针通过”）或失败提示后退出。也可以传入自己的提示词，并用环境变量指定期望关键词。

## 关键经验

- **首页会跳转**：`/ai-tool/home` 加载后可能很快跳到 `/ai-tool/generate`，`Agent 模式` 入口只短暂出现；要轮询后立刻点击，不要固定等待。
- **用受信任输入事件**：输入框是 Tiptap/ProseMirror 的 `contenteditable`，可访问名是「提示词」。先聚焦，再用 CDP `Input.insertText`；直接改 DOM 值或 `execCommand` 经常不生效。
- **提交按钮要选对**：点击 `button[aria-label="生成"]:not([disabled])`，不要点文本同为「生成」的其它 tab/按钮。
- **回复靠轮询**：等待期望关键词、`生成失败`、`积分不足` 或超时；不要固定 `sleep`，也不要把页面“有生成按钮”当作任务完成。
- **UI 会变**：`Agent 模式`、输入框和按钮都依赖页面 DOM/aria 标签；即梦改版后先跑 `jimeng-enter-agent.mjs` 与 `cdp-eval.mjs` 的只读探测，再改选择器。
- **官方 CLI 是另一条路**：历史记录里官方 `dreamina` CLI 当时受会员限制，网页 Agent 可用；你的账号是否可用以官方当前状态为准。

## 参考图 / 参考素材

- **即梦网页 Agent 本身支持参考素材**：官方[《即梦网页版产品手册》](https://jimeng.jianying.com/tutorials/web-manual)的「Agent 创作」说明可以把想法、脚本或参考素材发给 Agent；对话生成也支持提供参考素材。具体入口、可用数量和模型限制随页面版本变化，以当前页面为准。
- **当前 `bridges/jimeng-web/` 脚本只支持文本提示词**：`jimeng-send-test.mjs` 用 `Input.insertText` 写入「提示词」，没有上传文件、粘贴图片或拖拽参考图的逻辑。要自动化参考图，需要先定位上传控件，再用 CDP `DOM.setFileInputFiles`（或受信任的拖拽/粘贴）附加图片，确认缩略图已出现后再提交；这部分未实现、未验证。

## 验证状态

- **作者环境历史验证（2026-12-19，未在本仓库复测）**：曾通过专用 Edge 进入 Agent 模式、提交文本探针并收到回复；历史记录显示产生过积分消耗。
- **本仓库已做**：三个脚本的 `node --check` 通过；未启动 Edge、未登录即梦、未发送真实提示词。
- **未验证**：当前即梦网页版本的选择器、登录流程、真实发送、额度扣减、生成任务、取消、并发，以及参考图上传。

## 隐私与限制

- 不提交 Cookie、登录态、账号、积分余额、workspace ID、运行日志或截图。
- 不要把页面全文、会话 ID 或调试输出原样贴进公开 issue；只给脱敏结论与必要的占位符。
- 不要把这个 Edge profile 当作可公开复用的登录态；它是本机私有状态。
