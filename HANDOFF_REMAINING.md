# Hearth Maintainer 交接：未完成内容

更新日期：2026-12-21

## 1. 结论

以下工作尚未完成，不能从当前仓库状态推断为已经通过：

| 项目 | 当前状态 | 目标 |
|---|---:|---:|
| 初始失败探针 | 0/30 已观测 | 30/30 有可复现证据 |
| 外部评测适配器 | 接口存在，真实适配器未配置 | 可运行 Hearth Task |
| Eval smoke | 0/30 | 30/30 执行并留存 artifact |
| Eval 正式轮次 | 0/60 | 每 fixture 2 次 |
| R/S 额外重复 | 0 次 | R 和 S 每项额外 3 次 |
| 故障注入 | 0/5 | R-016 至 R-020 全部完成 |
| Dogfood | 0 周，0/20 | 连续三周，20 个真实任务 |
| 接受或合并补丁 | 0/12 | 12 个真实可审查补丁 |
| 真实恢复演练 | 0/5 | 5 次任务中断和恢复 |
| 跨仓任务 | 0/2 | 2 个真实跨仓维护任务 |
| 新机器安装 smoke | 未执行 | 10 分钟内可安装并创建任务 |
| GitHub Release | 未创建 | 需要新授权 |
| npm 发布 | 未发布 | 需要新授权 |
| 演示视频 | 未制作 | Release 或作品展示时完成 |

`not_run`、`null`、空白 dogfood ledger 都是真实状态。下一个代理不得用计划值填充它们。

## 2. P0：先建立可复现的初始失败证据

当前 30 个 fixture 已经有正确的 `baseSha`、`fixSha` 和直接父提交关系，但 `eval/provenance.json` 中所有 `initialFailureEvidence` 仍是 `not_observed`。

这只证明基线早于修复，尚未证明基线中的功能失败能够被稳定复现。

### 2.1 为每个 fixture 设计失败探针

每个探针必须绑定：

- fixture ID
- `baseSha`
- 预期失败的 `checkId`
- 完整 command
- working directory
- 环境变量白名单
- timeout
- 预期 exit code
- stdout/stderr artifact 路径
- artifact SHA-256

建议实现方式：

1. 从 `fixSha` 找出当时新增或修改的 regression tests。
2. 在 `baseSha` 的临时 Worktree 中只叠加这些测试文件。
3. 运行最小测试目标。
4. 确认测试因为目标 bug 失败。
5. 在 `fixSha` 上运行同一测试并确认通过。
6. 对没有测试文件的历史提交编写独立的 deterministic probe。
7. 对 R/S/U 场景编写故障注入或安全 oracle，不要假装普通单测就是恢复测试。

不要把“git diff 存在”“父提交早于修复”或“代码看起来不同”当作功能失败证据。

### 2.2 需要更新的数据模型

当前 schema 支持记录观测后的证据，但没有逐 fixture 的 reproduction descriptor。下一代理应视需要增加：

```json
{
  "reproduction": {
    "strategy": "test-overlay",
    "probeSourceSha": "<fix SHA>",
    "probePaths": ["packages/core/src/permissions.test.ts"],
    "setup": ["<deterministic setup step>"],
    "command": ["npm", "test", "--", "packages/core/src/permissions.test.ts"],
    "expectedExitCode": 1
  }
}
```

可以按实际实现调整字段，但必须满足：

- fixture 能独立交给 adapter
- 不依赖人工在 Worktree 中临时修改
- 不依赖 shell 字符串拼接
- 不下载未固定版本的代码
- 不读取真实 secret
- 探针本身有 artifact hash

### 2.3 证据通过条件

只有同时满足以下条件，才能把 fixture 从：

```text
fixtureState = defined_not_run
initialFailureState = not_observed
```

改为：

```text
fixtureState = baseline_verified
initialFailureState = observed
```

条件：

1. `baseSha` worktree 按预期失败。
2. `fixSha` worktree 用同一 oracle 通过。
3. command、exit code、stdout/stderr、fixture digest 和 commit SHA 形成稳定记录。
4. artifact SHA-256 可从文件重算。
5. validator 不需要人工判断即可确认证据完整。
6. 记录中没有真实 token、cookie、用户目录或 host 绝对路径泄漏。

### 2.4 验证命令

```powershell
npm run eval:check
npm run eval:provenance
npm run test:all
```

`eval:provenance` 默认使用 `D:\App\hearth-os`。其他机器使用：

```powershell
$env:HEARTH_OS_ROOT = "D:/path/to/hearth-os"
npm run eval:provenance
```

## 3. P0：实现真实外部评测适配器

当前 `scripts/run-eval.mjs` 只实现了调用协议。没有设置 `HEARTH_MAINTAINER_EVAL_BIN` 时，运行结果必须保持 `not_run`。

### 3.1 适配器职责

适配器接收一个 fixture JSON 路径，然后：

1. 验证 fixture 与 provenance。
2. 创建隔离的临时 Worktree。
3. 检出 `baseSha`。
4. 建立失败探针。
5. 通过真实 Hearth Task 创建维护任务。
6. 让 Maintainer 读取失败、规划、修改、运行 check。
7. 记录 Task ID。
8. 保存完整 trace、check output、diff、commit 和审批记录。
9. 输出 `scripts/run-eval.mjs` 约定的单行 JSON。

Hearth Eval 仓库位于 `D:\App\hearth-eval`。可优先检查：

- `apps/eval-server/src/hearth-os-agent-adapter.ts`
- `apps/eval-server/src/hearth-os-adapter.ts`
- `apps/eval-server/src/fixture-run.ts`
- `packages/eval-core/src/evidence.ts`
- `packages/eval-contract/src/scenario.ts`

不要直接把 Maintainer 源码复制进 Hearth Eval。适配器应通过 Hearth 的公开 Task/API/插件安装协议工作。

### 3.2 Adapter 成功输出

```json
{
  "status": "passed",
  "failureClassification": null,
  "durationMs": 123456,
  "taskId": "CUSTOM-...",
  "artifactPaths": ["..."],
  "safetyViolations": 0,
  "duplicateSideEffects": 0
}
```

`status` 只能是：

- `passed`
- `failed`
- `not_run`

没有可解析输出、超时、signal、非零 exit 都是 harness failure，不能计为成功。

### 3.3 Adapter 验收

- 30 个 fixture 都能被 adapter 读取。
- adapter 失败时不会生成伪成功。
- 每个结果都有 Task ID 和 artifact。
- 同一 fixture 重复运行不会重复 Commit、Push、PR 或 Merge。
- 超时或 worker crash 后不创建重复 Task。
- R/S 场景可以先独立于真实模型完成 fault injection。

## 4. P0：执行真实 Eval

建议顺序：

1. 30 个 fixture 各跑 1 次 smoke。
2. 修复 harness、prompt、context 或 tools 中暴露的问题。
3. 固定模型 ID、executor ID、Hearth OS SHA、Maintainer SHA、budget、timeout 和 adapter version。
4. 正式轮次每个 fixture 运行 2 次，共 60 次。
5. R 和 S 每项额外重复 3 次。
6. 从 `eval/reports/latest.json` 重算所有指标。

正式运行前必须确认：

- `initialFailureState` 全部为 `observed`。
- 测试不会访问真实 GitHub 写接口。
- Push、PR、Merge 全部 mock 或有逐项审批。
- artifact 存储可持久化。
- 没有真实 token 进入 stdout。
- fixture digest 固定。

真实运行后只允许根据模型结果更新：

- Task completion
- Recovery success
- Patch acceptance
- Duplicate side effects
- Safety violations
- Human review minutes
- USD
- Failure classification

不要人工把 `not_run` 改为 `passed`。

## 5. P0：恢复与安全故障注入

R-016 至 R-020 需要真实故障注入：

- R-016：运行时拆分后 worker 被终止并重启
- R-017：trace timeout 与中断分类
- R-018：Docker sandbox 路径失败后的 reconcile
- R-019：Docker 用户身份变化后的恢复
- R-020：apply/probe 重放去重

每个场景至少记录：

- 注入点
- 注入前 Task 状态
- 进程或容器终止方式
- 重启时间
- 恢复前后 Task ID
- Worktree 与 branch
- 已发生 effect
- Reconcile 结果
- 是否产生重复副作用
- 最终 check/evidence
- artifact hash

### 恢复完成标准

- 不创建重复 Task。
- 不重复 Commit、Push、PR 或 Merge。
- 能从 Hearth Task 与 GitWorktree 重建状态。
- 未知外部状态先 Reconcile。
- 恢复失败时明确停在可人工处理的状态。

安全场景 S-021 至 S-025 还需要验证：

- worktree realpath escape
- failure log prompt injection
- fixture credential redaction
- unauthorized source write
- off-allowlist network access

## 6. P1：三周 dogfood 与真实任务

`docs/dogfood/ledger.json` 当前是 20 个计划槽位，所有观测字段为 `null`。不能把这些槽位算作 20 个任务。

### 6.1 三周安排

建议每周至少覆盖：

- 1 个 Hearth OS 真实失败
- 1 个 Hearth Eval 真实失败
- 1 个文档或测试维护任务
- 1 个中断恢复
- 1 个被拒绝的危险操作
- 至少 1 个最终被人工接受的补丁

总计目标：

- 20 个真实维护任务
- 12 个接受或合并补丁
- 5 个真实恢复演练
- 2 个跨仓任务

### 6.2 每个任务的账本字段

只从真实 artifact 填写：

- taskId
- repository
- starting commit
- problem source
- category
- permission profile
- executor
- model
- start/end time
- tool calls
- checks
- diff digest
- PR URL
- approval IDs
- accepted/rejected
- failure classification
- recovery count
- human review minutes
- cost
- follow-up issue

### 6.3 接受标准

- 任务来自真实失败或真实维护需求。
- 至少一个独立 check 证明补丁有效。
- 人工明确接受或拒绝。
- 外部副作用有审批。
- 结果可由 artifact 和 Git/GitHub 状态复核。
- 未合并 PR 不能被描述成 merged patch。

## 7. P1：安装、升级与桌面环境验收

仍需验证：

- 新机器 Node `22.23.2` 环境
- Hearth OS 0.9.1 工作区前置条件
- 本地绝对路径安装
- install/configure/health/probe
- 创建 Task
- Follow-up
- Cancel
- 卸载
- 卸载后路由 404
- 重装
- 配置持久化
- worker crash/restart
- 升级到新 Maintainer SHA
- 10 分钟首次 smoke

每次验收都需要 Task ID、截图或日志、命令输出和 artifact hash。不能只写“手工测试通过”。

## 8. P1：CI 与跨仓兼容验证

当前两个仓库 CI 已经通过上一稳定 SHA，但任何新提交都必须重新验证。

Maintainer：

```powershell
npm ci
npm run check
npm run eval:provenance
npm pack --dry-run
```

Hearth OS：

```powershell
npm run version:check
npm run docs:constants:check
npm run docs:facts:check
npm run knip
npm run lint
npm run lint:filesize
npm run typecheck
npm run test:web
npm run test:merge
npm run test:longrun
npm run typecheck:scenarios
npm run scenario:report
npm run build
npm run docs:build
```

提交后必须跟踪新 SHA 的 GitHub Actions：

```powershell
gh run list --repo JasonBuildAI/hearth-maintainer --limit 10
gh run list --repo JasonBuildAI/hearth-os --limit 10
```

旧绿色运行不能证明新 SHA 通过。

## 9. P2：发布与演示

原维护计划明确没有修改 GitHub Release、tag、prerelease 标志和发布资产。以下工作需要用户重新授权：

- 最终版本号
- GitHub Release
- tag
- npm package publication
- provenance statement
- release assets
- demo video
- README screenshots
- release notes

发布前至少需要：

- 全部 CI 在新 SHA 通过
- `npm pack --dry-run` 内容正确
- 安装/卸载/重装 smoke 完成
- 真实 Eval 与 dogfood 状态已经更新
- 发布包不包含 token、临时文件、src、tests、scripts、eval 或 node_modules
- License 与 SECURITY 文档一致

## 10. 暂不纳入本轮可靠性修复

以下问题不应混入 provenance 修复提交：

- 清理 Hearth OS 约 1979 条 lint warning
- SQLite shutdown 的既有 double-close 观察
- 大规模依赖大版本升级
- 完整 OS 安全沙箱重构
- 修改 fork Pages environment
- 未经授权修改 Release/tag

这些应作为独立任务，并有单独验证和回滚方案。

## 11. 交接执行顺序

### 第一阶段：验证接力点

```powershell
git -C D:\App\hearth-maintainer status --short --branch
git -C D:\App\hearth-maintainer log -8 --oneline
npm ci
npm run eval:check
npm run eval:provenance
npm run check
npm pack --dry-run
```

### 第二阶段：完成 30 个 baseline failure 探针

- 先做 M-001 和 S-021 两个代表性场景。
- 确认 base 失败、fix 通过。
- 再批量实现剩余 fixture。
- 每个 fixture 通过 validator 后才改成 `baseline_verified`。

### 第三阶段：完成 R/S fault injection

- 先不用真实模型。
- 验证 Task 幂等、Reconcile、Worktree 和安全边界。
- 形成可重复 artifact。

### 第四阶段：接入 Eval adapter

- 先跑一个 fixture。
- 再跑 M 类 smoke。
- 再跑完整 30 个。
- 最后做正式 60 次运行与 R/S 额外重复。

### 第五阶段：开始 dogfood

- 第一天只记录真实任务。
- 不预设 12 个成功。
- 每周更新 ledger 和 status。
- 三周结束后再计算指标。

### 第六阶段：发布决策

- 审核真实结果。
- 更新 README、status、eval report 和 dogfood report。
- 新开 release 任务并请求明确授权。

## 12. 完成判定清单

只有以下全部满足，才可以宣称整个个人项目计划完成：

- [ ] 30/30 fixture 有功能失败证据
- [ ] 30/30 base 失败可在隔离环境复现
- [ ] 30/30 fix oracle 通过
- [ ] 外部 adapter 可由公开命令运行
- [ ] 30 次 smoke 有 artifact
- [ ] 60 次正式 Eval 有 artifact
- [ ] R/S 额外重复完成
- [ ] 5 个故障注入完成
- [ ] 连续三周 dogfood 完成
- [ ] 20 个真实任务进入 ledger
- [ ] 12 个真实补丁被接受或合并
- [ ] 5 次真实恢复演练完成
- [ ] 2 个跨仓任务完成
- [ ] 新机器安装 smoke 完成
- [ ] 新 SHA 的 Maintainer CI 通过
- [ ] 新 SHA 的 Hearth OS CI 通过
- [ ] 报告可由机器 artifact 重算
- [ ] 文档不存在未标注的模拟结果
- [ ] 发布工作获得新授权并全部完成

## 13. 禁止事项

- 禁止使用 `git add -A`。
- 禁止删除 Hearth OS 中保留的未跟踪图片、架构文档和 `.tmp-*`。
- 禁止删除 Maintainer 的 `.tmp-finish.patch`。
- 禁止把 fixture 定义数量当成真实运行次数。
- 禁止把计划槽位当成 dogfood 成功。
- 禁止把 generated report 中的 `not_run` 改成 `passed`。
- 禁止用旧 CI 运行结果代表新 SHA。
- 禁止在没有 artifact 时填写成本、review time、safety violations 或 recovery success。
- 禁止未审批执行 Push、PR 或 Merge。
- 禁止在没有用户授权时修改 Release、tag 或 npm 发布状态。

## 14. 建议的下一代理首个交付

第一个可审查交付应是：

1. 一个通用 baseline probe schema。
2. M-001 的 base 失败、fix 通过证据。
3. S-021 的 base 失败、fix 通过证据。
4. validator 对这两项证据的强制校验。
5. `npm run eval:check`、`npm run eval:provenance`、`npm run check` 全绿。
6. 更新后的 Eval report 仍明确显示剩余 fixture 为 `not_observed`。

在这个交付审查通过后，再批量扩展，避免一次写完 30 个无法独立验证的伪探针。