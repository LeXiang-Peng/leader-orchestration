# jimeng-web 验证记录

- 本仓库验证日期：2026-12-22。
- 环境：Windows；Node.js v24.22.3；Microsoft Edge；专用 Edge profile；CDP 端口 9225。
- 真实发送：单图批次 2 次 + 多图批次 2 次（两次机会均已用完）。未保存页面原文、账号、积分余额、workspace ID 或截图。

## 语法检查

```powershell
node --check bridges/jimeng-web/jimeng-enter-agent.mjs
node --check bridges/jimeng-web/jimeng-send-test.mjs
node --check bridges/jimeng-web/cdp-eval.mjs
```

结果：三个脚本均退出 0、无输出。

## 单图验证（第一批 2 次）

测试图：合成的 `jimeng-ref-test.png`（米色背景、蓝色正方形边框、橙红色圆形、底部文字 `JIMENG REF TEST`）。

1. **只附加参考图（不发送）**：`--attach-only --image "<IMAGE_PATH>"` 输出 `attachedImages: 1`，未消耗积分。
2. **已附参考图后发送**：页面返回橙色圆形、蓝色边框、米色背景，并识别出圆形和方形边框。
3. **`--image` 从空 composer 附加并发送**：页面返回米白背景、蓝色正方形边框、橙红色圆形、底部文字 `JIMENG REF TEST`。

测试细节：早期版本在 `JIMENG_EXPECT` 与 prompt 文本重合时会提前结束，之后已改为按 baseline 计数。一次测试用 `JIMENG_EXPECT=橙色` 未匹配回复里的「橙红色」，120 秒超时但页面回复已出现；实际使用时请选择回复中会出现的词，或查看输出 `tail`。

## 多图验证（第二批 2 次）

测试图：A（米白底、深蓝方框、橙红圆）、B（深墨绿底、黄色三角、红色竖条）、C（浅灰底、紫色菱形、绿色竖条）。

1. **只附加两张（不发送）**：`--attach-only --image A --image B` 输出 `reference images: 1`、`reference images: 2`，最终 `{"attachedImages":2,"attachOnly":true}`；未消耗积分。
2. **测试 1：两张参考图发送**：`--image A --image B` 从空 composer 附加并发送；`referenceImages: 2`、`expectedMatched: true`；页面分别正确描述 REF A（米白底、橙红圆形、深蓝方形边框）与 REF B（深墨绿底、黄色三角形、红色长方形树干）。页面显示生成产生积分消耗。
3. **测试 2：三张参考图发送**：`--image A --image B --image C` 成功附加 3 张并提交；页面显示 `1 / 1 生成完成`，结果以图片形式呈现。`JIMENG_EXPECT=菱形` 未匹配到文字，120 秒后超时退出。该次上传与生成完成已验证，但三张图的文字描述未验证。

## 实现备注

- 参考图通过 CDP `Input.dispatchDragEvent` 把本地文件拖到「提示词」编辑框，等待 `[data-content-generator-references] img` 数量增加；每张图片单独附加，因此可重复传 `--image`。
- 资产库「上传素材」会走系统文件选择器，但本机 Edge/CDP 的 `Page.fileChooserOpened` 只返回 `frameId`/`mode`，没有 `backendNodeId`；因此没有采用 `DOM.setFileInputFiles`。
- 当前实测 PNG（1/2/3 张）；JPG/WebP 仅做了 MIME 映射，未实测。

## 未验证项

- JPG/WebP、4 张及以上、上传失败/重试、取消与并发。
- 三张参考图的文字描述（该次返回图片）。
- 长时间运行、页面改版后的选择器恢复、额度/会员状态、真实生成任务的取消。
- 历史验证：作者环境 2026-12-19 曾通过专用 Edge 进入 Agent 模式并收到文本探针回复；当时官方 `dreamina` CLI 因会员限制不可用，本目录只涉及网页 Agent。
