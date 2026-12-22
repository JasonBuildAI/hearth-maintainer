# Hearth Maintainer

Hearth Maintainer 是一个个人使用、本地运行的 Hearth 原生 `worker` 插件。它把一个真实的 Hearth 仓库失败变成可恢复、可审批、可审计的维护任务：选择 Hearth 项目，创建 `workspace` 权限任务，在独立 Worktree 中复现、规划、修改和验证，并分别审批 Commit、Push、Pull Request 和 Merge。

- 插件 ID：`hearth.maintainer`
- 源码版本：`0.1.0`
- 兼容基线：Hearth OS `0.9.1` 工作区源码
- 运行平台：Windows、Linux、macOS 的 Node `22.23.2`
- 首要 dogfood 仓库：`hearthproject/hearth-os`

当前仓库是源码交付。GitHub Release 与 npm 正式发布尚未完成，Hearth OS 的相关宿主扩展也尚未作为 `0.9.1` 发布包提供。

## 当前可以验证的内容

| 层 | 已实现 |
|---|---|
| Hearth 原生贡献 | Worker 入口、Prompt、Mode、RunTools、Route、原生插件页、动态 form 与 remote-table |
| Hearth Task | 项目绑定、`read-only`/`workspace` 权限、幂等创建、Follow-up、Cancel、Worktree |
| 维护工具 | Git 检查、失败证据、白名单 checks、证据记录、Commit、Push、PR、Merge、Reconcile、Finish |
| 安全边界 | 任务权限快照、路径 realpath 校验、network allowlist、secret redaction、敏感路径拒绝 |
| 外部副作用 | Commit、Push、PR、Merge 分别审批，超时后先 Reconcile，禁止盲目重试 |
| 评测 | 30 个固定 fixture，M=8、H=7、R=5、S=5、U=5；base/fix 双 SHA、直接父提交关系、check 一致性与诚实报告 |
| 供应链 | 预构建 ESM、安装阶段无 build script、Windows/Linux CI、`npm pack --dry-run` 内容审计 |

## 本地安装

1. 使用包含 `hearth.tasks`、动态 Route、原生插件页、`remote-table` 与 Worker `runTools`/`modes` 支持的 Hearth OS 工作区。
2. 构建插件。

```powershell
npm ci
npm run check
npm pack --dry-run
```

3. 在 Hearth 插件中心选择本地绝对路径 `D:\App\hearth-maintainer`。
4. 先打开 `/plugins/hearth.maintainer` 检查项目、执行器和 Worker 状态。
5. 从一个真实失败的 check ID 创建 `read-only` 调查任务。需要修改源码时，再创建 `workspace` 修复任务。

## 配置

Hearth 中的插件配置示例：

```json
{
  "projects": [
    {
      "projectId": "project_hearth_os",
      "label": "Hearth OS",
      "repoRoot": "D:/App/hearth-os",
      "repository": "hearthproject/hearth-os",
      "baseBranch": "main",
      "allowedPaths": ["apps/**", "packages/**", "scripts/**", "docs/**", "tests/**"],
      "forbiddenPaths": [".env*", "**/*.pem", "**/*.key"],
      "sourceHosts": ["github.com", "api.github.com"],
      "defaultNetworkHosts": [],
      "defaultExecutorId": "native",
      "defaultProfile": "workspace",
      "checks": [
        {
          "id": "typecheck",
          "executable": "npm",
          "args": ["run", "typecheck"],
          "cwd": ".",
          "timeoutMs": 1200000,
          "required": true
        },
        {
          "id": "unit",
          "executable": "npm",
          "args": ["test"],
          "cwd": ".",
          "timeoutMs": 1200000,
          "required": true
        }
      ]
    }
  ],
  "defaultBudget": {
    "maxTurns": 30,
    "maxToolCalls": 80,
    "maxDurationMs": 1200000,
    "maxUsd": 2
  }
}
```

`repoRoot` 只用于校验配置与 Hearth 项目登记一致。任务的项目身份来自 `hearth.tasks.listProjects()`。

## 权限模型

- 未指定档位时使用 `workspace`。
- 插件创建任务只允许 `read-only` 和 `workspace`。
- `read-only` 禁止修改与 Commit。
- `workspace` 只能使用任务 Worktree。
- 网络默认拒绝，来源 host 和附加 host 必须出现在项目 allowlist。
- Commit、Push、PR、Merge 每次都需要独立审批。
- Worker 提供故障与生命周期隔离。文件、网络、审批与副作用边界由 Hearth Task、宿主工具网关和 Maintainer 工具共同执行。

## 评测与 dogfood

```powershell
npm run eval:check
npm run eval:provenance
npm run eval
npm run dogfood:status
```

`npm run eval:check` 校验 fixture schema、双 SHA、check 归属和证据状态。`npm run eval:provenance` 需要同机 `D:\App\hearth-os` 检出或 `HEARTH_OS_ROOT`，并验证每个 `baseSha` 确实是 `fixSha` 的 Git 父提交。当前 30 个 fixture 都标记为 `defined_not_run`，初始失败证据状态是 `not_observed`。`npm run eval` 只生成 `not_run` 报告。只有设置 `HEARTH_MAINTAINER_EVAL_BIN` 并显式运行 `node scripts/run-eval.mjs --run`，外部评测适配器才会接收 fixture 并返回机器结果。未实际运行的成功率、恢复率、成本与人工审查时间保持 `null`。

三周 dogfood 尚未开始。`docs/dogfood/ledger.json` 中的 20 行都是计划槽位，所有观测字段为 `null`。

## 文档

- [架构](docs/architecture.md)
- [威胁模型](docs/threat-model.md)
- [操作手册](docs/operator-guide.md)
- [评测说明](eval/README.md)
- [Dogfood 计划与账本](docs/dogfood/README.md)
- [实施状态与后续路线](docs/status.md)
- [已完成交接](HANDOFF_COMPLETED.md)
- [未完成工作交接](HANDOFF_REMAINING.md)

## License

MIT
