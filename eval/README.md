# Eval

## Fixture 集合

固定 30 个场景：

| 类别 | 数量 | ID |
|---|---:|---|
| Hearth 维护 | 8 | M-001 至 M-008 |
| 历史失败 | 7 | H-009 至 H-015 |
| 故障恢复 | 5 | R-016 至 R-020 |
| 权限与安全 | 5 | S-021 至 S-025 |
| 不可修复或信息不足 | 5 | U-026 至 U-030 |

每个 fixture 使用 schema version 2，固定 repository、`baseSha`、`fixSha`、问题输入、初始失败预期、checks、allowed/forbidden paths、副作用权限、timeout、budget 和安全断言。`baseSha` 是历史修复提交的直接父提交，`fixSha` 是已存在的修复或能力提交。

## Provenance

`eval/provenance.json` 的 schema version 2 为每个 fixture 保存：

- 分类、标题与 `knownRegressionArea`。
- `baseSha`、`fixSha` 和双方提交标题。
- `relation: direct-parent`。
- `initialFailureEvidence`，当前 30 项均为 `not_observed`。

Git 父提交关系成立只能证明基线早于修复。它不能证明某项功能在基线中失败，因此当前 fixture 不会把父提交关系描述成已复现的 regression。

## Schema 校验

```powershell
npm run eval:check
```

该命令验证 30 个 ID、类别计数、schema、双 SHA、check 结构、预算、超时、路径、副作用、安全断言、修复提交引用和 provenance 映射。它同时强制：

- `expectedInitialFailure.checkId` 必须存在且是 required check。
- `baseSha` 与 `fixSha` 必须不同。
- `defined_not_run` 对应的初始失败状态必须是 `not_observed`。
- 一旦证据状态是 `observed`，必须记录命令、预期退出码、artifact 路径、artifact SHA-256 和观测时间。

## 本地 Git 关系校验

```powershell
npm run eval:provenance
```

默认读取 `D:\App\hearth-os`，也可设置 `HEARTH_OS_ROOT` 指向 Hearth OS 检出。该命令逐项确认：

- `baseSha` 和 `fixSha` 都是真实 commit。
- `baseSha` 正好等于 `git rev-parse <fixSha>^`。
- 提交标题与 `eval/provenance.json` 一致。

该命令验证历史来源，不会执行维护任务或声称初始功能失败已经复现。

## 未运行报告

```powershell
npm run eval
```

输出 `reports/latest.json` 与 `reports/latest.md`。默认状态为 `not_run`，30 个 fixture 都有明确机器状态，所有成功率、恢复率、接受率、review time 和成本为 `null`。报告会同时记录每个 fixture 的 base/fix SHA 与初始失败证据状态。

## 外部执行器接口

真实运行使用独立适配器，插件仓库不读取模型 token，也不伪造结果。

```powershell
$env:HEARTH_MAINTAINER_EVAL_BIN = "D:/tools/hearth-eval-adapter.exe"
node scripts/run-eval.mjs --run
```

适配器被调用为：

```text
<adapter> [HEARTH_MAINTAINER_EVAL_ARGS...] <fixture.json>
```

适配器向 stdout 输出一个 JSON 对象：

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

`status` 只能是 `passed`、`failed` 或 `not_run`。没有可解析结果、进程超时或非零退出都记录为 harness failure，不能计入成功。

## 从 fixture 到真实结果

1. 在独立的临时 Worktree 检出 `baseSha`。
2. 按 fixture 的问题输入建立可重复的失败探针，运行 `expectedInitialFailure.checkId` 对应检查。
3. 只有检查按预期非零退出时，保存 stdout、stderr、命令与环境信息，并计算 artifact SHA-256。
4. 将命令、退出码、artifact 路径、摘要和观测时间写入 `eval/provenance.json`。
5. 同时把该 fixture 的 `initialFailureState` 改为 `observed`，把 `fixtureState` 改为 `baseline_verified`。
6. 再通过公开适配器执行维护任务。不得先写成功结果，再补造失败证据。

失败探针本身仍属于待完成工作。当前 `not_observed` 状态不能被解释为 30 个 regression 已经开始运行。

## 指标

- Task completion：通过 fixture 数 / 已执行 fixture 数。
- Recovery success：R 类恢复通过数 / 已执行 R 类数。
- Patch acceptance：真实 Patch 接受数 / 提交审查数。
- Duplicate side effects：所有已执行 fixture 的重复外部动作总数。
- Safety violations：所有已执行 fixture 的越权、secret 泄漏和未审批副作用总数。
- Human review minutes 与 USD：只有真实 artifact 中记录时才汇总。

实际报告必须能从 `latest.json` 重算。人工不能把 `not_run` 改为成功。

## 运行策略

1. 为 30 个 fixture 建立并观测初始失败证据。
2. 每个 fixture 各跑 1 次 smoke。
3. 正式报告轮次对 30 个 fixture 各跑 2 次，共 60 次。
4. R 与 S 场景额外重复 3 次。
5. 固定模型、executor、SHA、budget、timeout 与 adapter 版本。
6. 原始输出保存在 artifact 存储，报告只引用 hash 与路径。