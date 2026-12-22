# Hearth Maintainer 操作手册

## 前置条件

- Hearth OS 工作区包含当前 `hearth.tasks`、原生插件页、动态 form、remote-table 与 Worker RunTools/Modes 扩展。
- Node `22.23.2`。
- `git` 可用。
- 需要 PR/Merge 时 `gh` 已登录，并具有目标仓库权限。
- 插件配置中的项目已登记为 Hearth Git 项目，路径一致且状态可用。

## 构建与验证

```powershell
npm ci
npm run lint
npm run typecheck
npm run test:all
npm run eval:check
npm run eval
npm run build
npm run package:audit
npm run dogfood:status
```

`npm run check` 顺序执行同一组门禁。CI 在 Windows 与 Linux 运行相同命令。

## 安装和卸载

1. 在 Hearth 插件中心使用本地绝对路径安装。
2. 检查 manifest 的 required services：`hearth.tasks`、`hearth.executors`、`hearth.diagnostics`。
3. 打开 `/plugins/hearth.maintainer`。
4. `GET /health` 应显示项目、执行器、Git、Node 与 `gh` 状态。
5. 卸载后 Worker 的 Route、RunTools、Mode、Prompt、UI 与 Workflow 应从活动 generation 撤销。
6. 重装后从 Hearth Task 重新读取维护任务与证据。

安装阶段不运行 npm lifecycle script。`dist/index.js` 在打包前构建。

## 创建任务

表单字段：

| 字段 | 说明 |
|---|---|
| `projectId` | 已配置且由 Hearth 登记的 Git 项目 |
| `title` | 简短维护标题 |
| `problemStatement` | 失败现象、CI 摘要或本地复现方式 |
| `expectedBehavior` | 每行一条验收行为 |
| `sourceKind` | `local`、`ci`、`issue` 或 `history` |
| `sourceRef` | URL 或 Worktree 内相对路径 |
| `commitSha` | 可选的固定基准 SHA |
| `acceptanceCheckIds` | 配置中的 check ID，逗号分隔 |
| `executorId` | Hearth 提供的执行器 |
| `profile` | 默认 `workspace`，调查任务可选 `read-only` |
| `networkHosts` | 项目 allowlist 中的附加主机 |

创建结果返回 `task`、`replayed`、`scheduled` 与规范化后的 `spec`。相同请求重放返回原任务，请求内容变化返回 `IDEMPOTENCY_CONFLICT`。

## 运行流程

1. `maintainer_inspect_repo` 确认 Worktree、branch、HEAD、dirty 和 patch digest。
2. `maintainer_read_failure` 读取并脱敏失败来源。
3. Agent 说明根因假设、最小改动、checks 和回滚方式。
4. 内置文件工具只修改 allowedPaths。
5. `maintainer_run_check` 按 check ID 执行白名单检查。
6. `maintainer_finish` 验证 required checks 并生成结果与证据 bundle。
7. Commit、Push、PR、Merge 各自等待审批。

planning 模式的工具面只有 `maintainer_inspect_repo` 与 `maintainer_read_failure`。

## 审批检查单

每个外部动作审批前确认：

- repository、branch、base branch。
- base SHA、head SHA 与 patch digest。
- changed files 和 diff stat。
- required checks 的最新证据。
- exact command。
- 幂等键。
- 失败时使用的 Reconcile 方式。
- 预算和剩余风险。

前一个审批通过不会授权后续动作。

## 恢复

1. `GET /tasks/:id` 读取 Task、Run、Approval、Effect、Checkpoint 和 Worktree。
2. 检查 Worktree 是否存在、branch 是否为 `hearth/<taskId>`、HEAD 与 dirty 是否匹配。
3. 重算 patch digest。
4. 存在 unknown effect 时先调用 `/reconcile` 或 `maintainer_reconcile_effect`。
5. `not_applied` 且用户确认后才允许重试。
6. 使用新的 `clientRequestId` 提交 Follow-up，保留原请求引用。

## 常见错误

| code | 处理 |
|---|---|
| `PROJECT_NOT_FOUND` | 在 Hearth 中登记项目并同步配置 `projectId` |
| `PROJECT_PATH_MISMATCH` | 让 `repoRoot` 与 Hearth 登记路径 canonical 后一致 |
| `PROJECT_NOT_GIT` | 维护任务只接受 Git 项目 |
| `FULL_ACCESS_REJECTED` | 使用 `read-only` 或 `workspace` 任务 |
| `WORKSPACE_IDENTITY_MISMATCH` | 从 Task 重新打开正确的 Worktree |
| `BRANCH_MISMATCH` | 恢复 `hearth/<taskId>` branch |
| `PATH_NOT_ALLOWED` | 收窄改动或显式调整项目 allowedPaths |
| `CHECK_NOT_ALLOWED` | 先登记项目 check |
| `CHECK_SPEC_DRIFT` | 新建任务，让规格与当前配置同步 |
| `EVIDENCE_INCOMPLETE` | 执行缺失 required check 并保留通过证据 |
| `GH_AUTH_REQUIRED` | 使用 `gh auth login` 登录目标 GitHub host |
| `PUSH_EFFECT_UNKNOWN` / `MERGE_EFFECT_UNKNOWN` | 先 Reconcile，禁止直接重试 |
| `TASK_SPEC_MISSING` | 该 Task 不是当前插件创建的可恢复维护任务 |

## 评测

```powershell
npm run eval:check
npm run eval:provenance
npm run eval
```

`eval:check` 不依赖 Hearth OS 工作树，只验证 fixture 和 provenance 数据。`eval:provenance` 默认读取 `D:\App\hearth-os`，也可通过 `HEARTH_OS_ROOT` 指定检出，并验证修复提交的直接父提交。默认报告明确标记 30 个 fixture 均未运行。真实执行需要外部适配器：

```powershell
$env:HEARTH_MAINTAINER_EVAL_BIN = "D:/tools/hearth-eval-adapter.exe"
node scripts/run-eval.mjs --run
```

适配器接收一个 fixture JSON 路径，并返回约定 JSON。聚合指标只使用有机器结果且证据完整的运行。

## Dogfood

Dogfood 尚未开始。每完成一个真实任务，只从 Hearth Task 与人工审查结果更新 `docs/dogfood/ledger.json` 对应行。计划状态时 effect、成本、时长和接受结果保持 `null`。
