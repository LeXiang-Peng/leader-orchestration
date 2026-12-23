# T-001-DOCS 重写安装文档并验证命令
> 先读 [项目边界卡](../BOUNDARIES.md) + 本页；依赖只读指针所指段落。任务页=任务包+工作清单块；≤40 行。

## 契约（改动需 leader 按变更控制确认）
- 状态 / Owner / 职能 / 维护：执行中｜docs-editor｜文档｜自维护
- 结果：新用户按 `docs/install/README.md` 可在干净环境跑通，所有命令与链接可验证。
- 验收：
  - AC1 从干净环境执行安装步骤成功（验证：记录每条命令与输出）。
  - AC2 相对链接有效、示例无个人路径/密钥（验证：仓库校验脚本）。
- 输入 / 指针：`docs/install/README.md`、`docs/install/old.md`（只读来源）；边界见 [BOUNDARIES.md](../BOUNDARIES.md) B-2/B-3/B-4。
- 边界 / 写域 / 禁止：只写 `docs/install/**` 与 `tests/install/**`；不改产品代码、不对外发布。
- 预算 / 停点：≤45 分钟；返工 ≤2 轮；回报 ≤10 行；缺前置/权限先回报 leader。
- 依赖 / 交接：无。
- 相关记忆：M-001、M-002（只读该条）。
- 回报：状态 + 改动（位置+证据）+ 验证 + 未验证/风险 + 本页是否更新；先回报 leader。

## 当前状态
- 已做改动：`docs/install/README.md` 重写完成；`node scripts/validate-repo.mjs` 通过；证据：`runs/T-001-DOCS.md`。
- 现在做：等待独立复核 → 下一步：按复核意见返修。
- 阻塞 / 待决：无。
- 验证记录：安装步骤在干净目录执行通过（待 verifier 复跑）。
- 最后更新：2026-01-01 10:00 / docs-editor
