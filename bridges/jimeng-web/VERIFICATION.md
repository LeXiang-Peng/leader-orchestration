# jimeng-web 验证记录

- 本仓库验证日期：2026-12-22。
- 环境：Windows；Node.js v24.22.3；Microsoft Edge；专用 Edge profile；CDP 端口 9225。
- 本轮：语法检查 + **2 次真实即梦发送**（测试机会已用完）。未保存页面原文、账号、积分余额、workspace ID 或截图。

## 语法检查

```powershell
node --check bridges/jimeng-web/jimeng-enter-agent.mjs
node --check bridges/jimeng-web/jimeng-send-test.mjs
node --check bridges/jimeng-web/cdp-eval.mjs
```

结果：三个脚本均退出 0、无输出。

## 本仓库实测（2026-12-22）

测试图：合成的 `jimeng-ref-test.png`（米色背景、蓝色正方形边框、橙红色圆形、底部文字 `JIMENG REF TEST`）。

1. **只附加参考图（不发送）**：
   ```powershell
   node jimeng-send-test.mjs --attach-only --image "<IMAGE_PATH>"
   ```
   输出包含 `attached ... (reference images: 1)` 与 `{"attachedImages":1,"attachOnly":true}`；没有提交提示词，未消耗积分。
2. **测试 1：已附参考图后发送**：页面返回描述——橙色圆形、蓝色边框、米色背景，并识别出圆形和方形边框。页面显示本次生成产生积分消耗。
3. **测试 2：`--image` 从空 composer 附加并发送**：页面返回描述——米白背景、蓝色正方形边框、橙红色圆形、底部文字 `JIMENG REF TEST`。页面显示本次生成产生积分消耗。

测试细节：测试 1 使用的脚本版本在 `JIMENG_EXPECT` 与 prompt 文本重合时会提前结束；之后已改为按 baseline 计数。测试 2 使用 `JIMENG_EXPECT=橙色`，但回复用词是「橙红色」，脚本等待 120 秒后超时退出，页面回复其实已经出现；实际使用时请选择回复中会出现的词，或查看输出 `tail`。

## 实现备注

- 参考图通过 CDP `Input.dispatchDragEvent` 把本地文件拖到「提示词」编辑框，等待 `[data-content-generator-references] img` 数量增加。
- 资产库「上传素材」会走系统文件选择器，但本机 Edge/CDP 的 `Page.fileChooserOpened` 只返回 `frameId`/`mode`，没有 `backendNodeId`；因此没有采用 `DOM.setFileInputFiles`。
- 当前只实测单张 PNG；`--image` 支持重复传参，但多张未实测；JPG/WebP 仅做了 MIME 映射，未实测。

## 未验证项

- 多张参考图、JPG/WebP、上传失败/重试、取消与并发。
- 长时间运行、页面改版后的选择器恢复、额度/会员状态、真实生成任务的结果与取消。
- 历史验证：作者环境 2026-12-19 曾通过专用 Edge 进入 Agent 模式并收到文本探针回复；当时官方 `dreamina` CLI 因会员限制不可用，本目录只涉及网页 Agent。
