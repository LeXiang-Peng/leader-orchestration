# 发布到 GitHub 前的检查清单

本仓库已推送到 GitHub；以下是后续更新的检查清单，不会自动 push。

## 1. 再跑一次验证

```powershell
node scripts/check-public-safe.mjs
node scripts/validate-repo.mjs

cd bridges/dsh-bridge-mcp
npm test

cd ..\..
powershell -NoProfile -ExecutionPolicy Bypass -File skills\leader-orchestration\scripts\validate-skill.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File skills\leader-orchestration\scripts\check-worklist.ps1 -Root examples
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\test-skill-tools.ps1
```

六条命令都应退出 0。隐私扫描是确定性兜底，不等于人工审查；提交前请再看一次 `git diff --cached`。

## 2. 检查暂存区

```powershell
git init -b main
git add -A
git status --short
git diff --cached --stat
```

- 确认 `_control/` 不在暂存区；它被 `.gitignore` 忽略，里面是内部编排记录。
- 确认没有 `.env`、`auth.json`、Cookie、会话日志、截图或本机配置文件。
- 确认文档里的路径都是 `<NODE_EXE>`、`<REPO_ROOT>`、`%USERPROFILE%` 一类占位符。

## 3. 提交与推送

```powershell
git -c user.name="Leader Orchestration Contributors" `
    -c user.email="noreply@example.invalid" `
    commit -m "Initial open-source release: leader-orchestration skill and agent bridges"
```

仓库已创建并设置 `origin`（`git@github.com:LeXiang-Peng/leader-orchestration.git`）。如需重建或迁移，在 GitHub 新建一个空仓库（不要勾选自动生成 README / LICENSE），然后：

```powershell
git remote add origin <YOUR_REPO_URL>
git push -u origin main
```

> 提交作者使用中性占位身份，避免把个人邮箱写进公开历史。若要改成你的 GitHub 身份，可在 push 前 `git commit --amend --reset-author`，或重新配置本地 `user.name` / `user.email` 后提交。

## 4. 发布后确认

- GitHub Actions 的 `validate` 工作流通过（Node 校验 + 技能 PowerShell 校验）。
- 仓库首页 README 的相对链接、目录链接正常显示。
- 在仓库设置中确认未开启会泄露 token 的 Actions 日志；不要提交任何真实凭据。
- 可创建标签与 Release，例如 `v0.1.0`；npm 包 `dsh-bridge-mcp` 仍保留 `private: true`，不要误发布。

## 不要做的事

- 不要把 `_control/` 强行加入仓库；它含内部任务分派和本机路径。
- 不要把 `.env`、`cordis.patch.yml`、Qoder/OpenCode 的真实配置、Cookie 或会话导出复制进仓库。
- 不要把“未验证”改写成“已通过”；桌面桥受应用版本影响，发布后仍需在目标机器冒烟测试。
