# Hearth Maintainer 架构

## 目标

Hearth Maintainer 以 Hearth Task 为权威状态，在真实项目 Worktree 中执行维护闭环。插件缓存只用于加速投影，丢失后必须能从 `hearth.tasks`、Task/Run/Approval/Effect/Checkpoint 与 Git 状态重建。

```mermaid
flowchart LR
  UI[Hearth 原生插件页] --> R[hearth.maintainer Routes]
  R --> W[Worker 插件]
  W --> TS[hearth.tasks]
  TS --> T[Task / Run / Worktree]
  W --> RT[Prompt / Mode / RunTools]
  RT --> MT[Maintainer Tools]
  MT --> GIT[Git]
  MT --> GH[GitHub CLI]
  MT --> EV[Evidence Bundle]
  T --> AP[Approval / Effect / Checkpoint]
  EV --> R
```

## Hearth OS 通用能力

Hearth OS 提供五类可复用宿主能力。

1. `hearth.tasks` Kernel Service，使用可信 caller scope 区分插件来源。
2. 插件只能创建 `read-only` 或 `workspace` 项目任务。
3. `clientRequestId` 与请求 hash 提供幂等创建和冲突检测。
4. `shell.page.main` 原生页面与受控 `form`、`remote-table` renderer。
5. Worker 可注册 RunTools 与 Modes，调用 task service 时保留插件 caller 和取消信号。

宿主只承担项目任务创建、页面渲染和权限执行。Intake、维护状态机、check 策略、证据、Git/GitHub 原子动作与 Reconcile 留在插件仓库。

## Maintainer 模块

| 模块 | 责任 |
|---|---|
| `src/maintenance.ts` | 输入规范化、项目绑定、任务创建、状态投影 |
| `src/routes/index.ts` | 公开 JSON Route、动态 ID 解析与稳定错误码 |
| `src/run-tools/maintainer-tools.ts` | build/plan 两套工具面 |
| `src/tools/*` | 原子维护动作与 Effect 封装 |
| `src/services/git-client.ts` | Worktree 身份、branch、dirty、patch digest、Git 动作 |
| `src/services/check-runner.ts` | 白名单 executable+args、timeout、输出上限与证据 |
| `src/services/evidence.ts` | 内容寻址、redaction、去重和 bundle |
| `src/services/reconciler.ts` | Commit/Push/PR/Merge 的真实状态对账 |
| `src/services/task-client.ts` | Task 查询、规格嵌入与可重建缓存 |

## 状态模型

```mermaid
stateDiagram-v2
  [*] --> created
  created --> workspace_ready
  workspace_ready --> reproduced
  reproduced --> planned
  planned --> patching
  patching --> testing
  testing --> verified
  verified --> awaiting_approval
  awaiting_approval --> committed
  committed --> pushed
  pushed --> pr_open
  pr_open --> merged
  workspace_ready --> stopped
  reproduced --> stopped
  testing --> failed
  awaiting_approval --> rejected
```

异常投影包括 `worker_lost`、`tool_timeout`、`effect_unknown`、`approval_interrupted`、`workspace_missing`、`branch_mismatch`、`dirty_unknown`、`budget_exhausted` 与 `unfixable`。自然语言只解释状态，稳定 code 才是机器状态。

## 任务规格

`MaintenanceRunSpecV1` 固定以下内容：

- 项目、来源、问题陈述和期望行为。
- 验收 checks 的 executable、args、cwd、timeout 与 required 标记。
- allowedPaths、forbiddenPaths 与 expectedOutputs。
- `read-only` 或 `workspace` 权限档位。
- network allowlist。
- Commit、Push、PR、Merge 的逐项审批策略。
- Turn、tool call、时长和金额预算。

规格同时写入 Task goal 的 base64url 区块和可重建插件缓存。插件 state 丢失时，`TaskClient` 从 goal 恢复规格。

## 证据

证据按 redacted content SHA256 内容寻址，写入任务输出目录的 `maintainer-evidence/`。最终 `result.md`、`checks.json` 和 `maintenance-evidence.json` 由 `maintainer_finish` 生成。

每个 check 记录 exact command、cwd、开始/结束时间、退出码、timeout/abort、stdout/stderr hash、artifact path 和 duration。必需 check 没有最新通过证据时，Finish 与 Commit 返回 `EVIDENCE_INCOMPLETE`。

## 外部副作用与恢复

Commit 的幂等键包括 task、base SHA、patch digest 与 message hash。Push 以 branch 和 commit SHA 为键。PR 以 repository、head branch、head SHA 和 base branch 为键。Merge 需要已记录的 PR、head SHA 与 checks。

超时或连接中断不会自动重试。Reconcile 读取本地 Git、remote branch、PR 和 Merge 状态，结果限定为：

- `settled_existing`
- `not_applied`
- `applied_partially`
- `conflict`
- `unknown_requires_user`

只有能证明 `not_applied` 且用户确认后，才允许重新执行外部动作。

## 原生 UI

`/plugins/hearth.maintainer` 读取 `shell.page.main` 贡献：

- `form` 从 `/projects` 获取字段与 options，向 `/tasks` 提交 JSON。
- `remote-table` 只读取当前插件的 `/tasks`，页面隐藏时停止轮询。
- 状态卡展示权限、执行器、项目和审批边界。
- 指标卡在真实 dogfood 开始前保持 `null`。

renderer 只接受当前插件 `/api/ext/hearth.maintainer/*` 路径，显示稳定错误 code，不渲染任意 HTML 或插件 JavaScript。
