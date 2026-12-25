# 即梦网页 Agent（实验性）

把即梦网页端的 **Agent 模式** 接到 DSH 的 leader 编排里：用专用 Edge 打开网页，通过 CDP 点击「Agent 模式」，向「提示词」输入框发送任务并轮询页面回复。这是网页自动化，不是官方 API，也不是 DSH 插件；只作实验性分享。

可运行脚本与最小说明见 [`bridges/jimeng-web/`](../../bridges/jimeng-web/README.md)。

> **Leader 使用门禁（准确优先）：** 每次付费调用前先向 Boss 确认本次次数与预算；已有参考图就用 Boss 提供的素材并先复述清单与用途，没有现成素材时先确认纯文字能否准确满足验收，确需参考图再生成并核对内容与尺寸。**在保证准确性的前提下再保证经济性**；真实发送前先 `--attach-only` 验证并设发送次数上限。详见技能 `references/economy.md` 第 6.2 节「付费工具通用门禁」与 `references/cost-policy.json`。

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

# 3. 只附加参考图、不发送（不消耗积分）
node jimeng-send-test.mjs --attach-only --image "<IMAGE_PATH>"

# 4. 附加参考图并发送（会真实发送，可能消耗积分）
node jimeng-send-test.mjs --image "<IMAGE_PATH>" "请查看我上传的参考图，只用文字描述图中最明显的颜色和形状。"

# 5. 多张参考图：重复 --image
node jimeng-send-test.mjs --image "<IMAGE_A>" --image "<IMAGE_B>" "请查看我上传的两张参考图，分别描述。"

# 6. 只读诊断页面状态
node cdp-eval.mjs 9225 jimeng
```

`jimeng-send-test.mjs` 默认发送“请只回复：即梦 Agent 探针通过。不要生成图片或视频。”，等待页面出现 `JIMENG_EXPECT`（默认“探针通过”）或失败提示后退出。也可以传入自己的提示词，并用环境变量指定期望关键词。`--image` 可重复传多个；`--attach-only` 只验证参考图附加，不发送。

## 关键经验

- **首页会跳转**：`/ai-tool/home` 加载后可能很快跳到 `/ai-tool/generate`，`Agent 模式` 入口只短暂出现；要轮询后立刻点击，不要固定等待。
- **用受信任输入事件**：输入框是 Tiptap/ProseMirror 的 `contenteditable`，可访问名是「提示词」。先聚焦，再用 CDP `Input.insertText`；直接改 DOM 值或 `execCommand` 经常不生效。
- **提交按钮要选对**：点击 `button[aria-label="生成"]:not([disabled])`，不要点文本同为「生成」的其它 tab/按钮。
- **回复靠轮询**：等待期望关键词、`生成失败`、`积分不足` 或超时；不要固定 `sleep`，也不要把页面“有生成按钮”当作任务完成。
- **UI 会变**：`Agent 模式`、输入框和按钮都依赖页面 DOM/aria 标签；即梦改版后先跑 `jimeng-enter-agent.mjs` 与 `cdp-eval.mjs` 的只读探测，再改选择器。
- **官方 CLI 是另一条路**：历史记录里官方 `dreamina` CLI 当时受会员限制，网页 Agent 可用；你的账号是否可用以官方当前状态为准。

## 参考图 / 参考素材

- **即梦网页 Agent 本身支持参考素材**：官方[《即梦网页版产品手册》](https://jimeng.jianying.com/tutorials/web-manual)的「Agent 创作」说明可以把想法、脚本或参考素材发给 Agent；对话生成也支持提供参考素材。具体入口、可用数量和模型限制随页面版本变化，以当前页面为准。
- **当前脚本已支持多张参考图**：`jimeng-send-test.mjs --image <path>` 用 CDP `Input.dispatchDragEvent` 把本地图片逐张拖到「提示词」编辑框，等待 `[data-content-generator-references] img` 数量增加后再继续；`--attach-only` 只附加不发送。已实测 1/2/3 张 PNG。
- **实现备注**：资产库里的「上传素材」会走系统文件选择器，但本机 Edge/CDP 的 `Page.fileChooserOpened` 不返回 `backendNodeId`，无法直接 `DOM.setFileInputFiles`；因此改用原生拖拽事件。即梦页面没有常驻的 `input[type=file]`。

## 验证状态

- **作者环境历史验证（2026-12-19）**：曾通过专用 Edge 进入 Agent 模式、提交文本探针并收到回复；历史记录显示产生过积分消耗。
- **本仓库单图实测（2026-12-22，2 次真实发送）**：测试 1 在已附加测试图后发送，页面正确描述出橙色圆形、蓝色边框、米色背景；测试 2 用 `--image` 从空 composer 附加并发送，页面正确描述出米白背景、蓝色正方形边框、橙红色圆形及底部文字。两次均产生积分消耗。
- **本仓库多图实测（2026-12-22，第二批 2 次真实发送）**：`--attach-only` 两张附加成功（`attachedImages: 2`）；两张参考图发送后页面分别正确描述 REF A（橙红圆形、深蓝方框、米白底）与 REF B（黄色三角形、红色竖条、深墨绿底）；三张参考图成功附加并提交，页面显示 `1 / 1 生成完成`，结果以图片呈现，`JIMENG_EXPECT=菱形` 未匹配到文字并超时。两次均产生积分消耗。
- **测试细节**：`JIMENG_EXPECT` 应与回复措辞匹配，或查看输出 `tail`；三张图那次结果是图片而不是文字描述。测试用图为合成图，未保存页面原文、workspace ID、账号或截图。
- **未验证**：JPG/WebP、4 张及以上、上传失败/重试、取消、并发、长时间运行和页面改版后的选择器恢复。

## 隐私与限制

- 不提交 Cookie、登录态、账号、积分余额、workspace ID、运行日志或截图。
- 不要把页面全文、会话 ID 或调试输出原样贴进公开 issue；只给脱敏结论与必要的占位符。
- 不要把这个 Edge profile 当作可公开复用的登录态；它是本机私有状态。
