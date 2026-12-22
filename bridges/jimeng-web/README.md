# jimeng-web（实验性）

用专用 Microsoft Edge + Chrome DevTools Protocol（CDP）驱动**即梦网页端的 Agent 模式**。这是实验性的网页自动化脚本，不是稳定的官方 API，也不是 DSH 插件。

## 前提

- Windows，已安装 Microsoft Edge，并已登录即梦网页端。
- Node.js >= 22.4（使用全局 `fetch` 与 `WebSocket`）。
- 使用**独立的 Edge 配置目录**，不要拿日常浏览器 profile 做自动化；登录由你在该窗口里手动完成。
- 即梦网页端会消耗账号积分；`jimeng-send-test.mjs` 会真实发送并可能触发任务。只在测试会话里用，不要提交 Cookie 或运行日志。

## 启动专用 Edge

把 `<EDGE_PROFILE_DIR>` 换成你自己的空目录（不要提交到仓库）：

```powershell
& "<EDGE_EXE>" `
  --remote-debugging-port=9225 `
  --user-data-dir="<EDGE_PROFILE_DIR>" `
  https://jimeng.jianying.com/ai-tool/home
```

首次需要在该窗口里登录即梦。`9225` 是默认端口；可用环境变量 `JIMENG_CDP_PORT` 覆盖。

## 脚本

| 脚本 | 作用 | 是否会消耗积分 |
|---|---|---|
| `jimeng-enter-agent.mjs` | 打开首页，轮询并点击「Agent 模式」入口 | 否（只切换页面模式） |
| `jimeng-send-test.mjs` | 聚焦「提示词」输入框；可传 `--image <path>` 附加参考图，`Input.insertText` 填入提示词，点击「生成」并轮询页面文本 | 可能（真实发送） |
| `cdp-eval.mjs` | 只读诊断：列页面状态或执行自定义 JS 表达式 | 否 |

```powershell
node jimeng-enter-agent.mjs
node jimeng-send-test.mjs

# 只附加参考图、不发送（不消耗积分）
node jimeng-send-test.mjs --attach-only --image "<IMAGE_PATH>"

# 附加参考图并发送（会真实发送，可能消耗积分）
node jimeng-send-test.mjs --image "<IMAGE_PATH>" "请查看我上传的参考图，只用文字描述图中最明显的颜色和形状。"

# 多张参考图：重复 --image
node jimeng-send-test.mjs --image "<IMAGE_A>" --image "<IMAGE_B>" "请查看我上传的两张参考图，分别描述。"

# 也可以传入自己的提示词；JIMENG_EXPECT 是等待出现的关键词
$env:JIMENG_EXPECT = "<EXPECTED_TEXT>"
node jimeng-send-test.mjs "<PROMPT>"

# 只读诊断
node cdp-eval.mjs 9225 jimeng
```

## 经验要点

- 首页加载后可能很快跳转到 `/ai-tool/generate`；「Agent 模式」入口只短暂出现，要轮询后立刻点击。`jimeng-enter-agent.mjs` 就是处理这一步的。
- 输入框是 Tiptap/ProseMirror 的 `contenteditable`，可访问名是「提示词」。先聚焦，再用 CDP `Input.insertText` 写入；直接改 `value` 或 `execCommand` 往往不生效。
- 提交要点击 `button[aria-label="生成"]:not([disabled])`，不要点文本为「生成」的其它 tab/按钮。
- 页面回复是异步的，要轮询页面文本；等待关键词、失败提示（「生成失败」「积分不足」）或超时，不要固定 sleep。
- 这是 UI 自动化：DOM/aria 标签随页面版本变化会失效。先在只读模式下确认页面和输入框存在，再运行发送脚本。
- 参考图用 CDP `Input.dispatchDragEvent` 拖到「提示词」编辑框，脚本会等待 `[data-content-generator-references] img` 数量增加；`--image` 可重复，已实测 1/2/3 张 PNG。资产库「上传素材」走系统文件选择器，但此 Edge/CDP 的 `Page.fileChooserOpened` 不返回 `backendNodeId`，无法直接用 `DOM.setFileInputFiles`，所以采用拖拽路径。

## 验证状态

作者环境历史记录（2026-12-19）曾验证网页 Agent 能返回探针回复；本仓库在 2026-12-22 用 2 次单图发送 + 2 次多图发送验证了参考图读取与 `--image` 上传流程。两张参考图的描述正确；三张参考图附加成功并生成完成（结果为图片）。测试细节与超时说明见 [VERIFICATION.md](VERIFICATION.md) 与 [即梦接入文档](../../docs/agents/jimeng.md)。

## 安全

- 调试端口只监听回环地址；端口开启时本机任何进程都能控制该 Edge。
- 不要把登录态、Cookie、真实账号、积分余额、workspace ID、运行日志或截图提交进仓库。
- 只在你信任的账号和测试会话里运行；用完关闭这个专用 Edge 窗口。
