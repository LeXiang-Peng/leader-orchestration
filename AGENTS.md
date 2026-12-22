# Repository instructions

## Documentation

- README 与文档保持“结论先行、最短上手、边界清楚”，不要写成操作流水账。
- README 结构参考 [lintGuard](https://github.com/LeXiang-Peng/lintGuard/blob/main/README.md)：先讲价值，再给最短路径、真实输出和边界。
- 修改文档前先读目标文件；只改任务相关段落，不重写无关章节。

## Public-release safety

- 公开仓库不得包含真实账号、Cookie、token、API Key、本机绝对路径、私聊或会话日志、截图账号信息；统一使用占位符。
- 提交前运行 `node scripts/check-public-safe.mjs` 和 `node scripts/validate-repo.mjs`；涉及桥接时运行对应测试。
- 不提交 `_control/`、真实 `cordis.patch.yml`、MCP 配置或 `.env`。

## Skill maintenance

- `skills/leader-orchestration` 是公开技能源；修改规则后更新 `CHANGELOG.md`、当前版本快照并运行 `scripts/validate-skill.ps1`。
- 需要同步本机用户级技能时，保持本地特有路径与公开版差异，不要用公开版覆盖本机私有配置。
