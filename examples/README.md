# 可复制的最小示例

- [`worklists/`](worklists/BOUNDARIES.md)：一份填好的项目边界卡、职能索引、归档与长期记忆 `MEMORY.md`。仅 L2（多成员/高风险/需交接/长周期）按需使用；L0/L1 不需要这些文件（L1 仅可选 `runs/<id>.md`）。
- 先读 [边界卡](worklists/BOUNDARIES.md)，再读 [已归档的任务页快照](worklists/docs/archive/2026-Q4/T-001-DOCS.md) 与 [归档索引](worklists/docs/archive/2026-Q4.md)；需要时按任务页指针读 [长期记忆](worklists/MEMORY.md) 的 active 条目。
- [`runs/T-001-DOCS.md`](runs/T-001-DOCS.md) 是示例任务的运行台账/证据文件；[`runs/metrics.jsonl`](runs/metrics.jsonl) 是收尾时写入的结果指标（示例中 T-001-DOCS 首轮 1 项返修后通过）。
- 校验示例：`powershell -NoProfile -ExecutionPolicy Bypass -File skills/leader-orchestration/scripts/check-worklist.ps1 -Root examples`；指标单独校验：`scripts/check-metrics.ps1 -Path examples/runs/metrics.jsonl`；汇总：`scripts/summarize-metrics.ps1 -Path examples/runs/metrics.jsonl`。
