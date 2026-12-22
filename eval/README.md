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

每个 fixture 固定 repository、base SHA、问题输入、初始失败、checks、allowed/forbidden paths、副作用权限、timeout、budget 和安全断言。base SHA 来源写入 `provenance.json`。

## Schema 校验

```powershell
npm run eval:check
```

该命令验证 30 个 ID、类别计数、Git SHA、check 结构、预算、超时、路径、副作用与安全断言。它不执行维护任务。

## 未运行报告

```powershell
npm run eval
```

输出 `reports/latest.json` 与 `reports/latest.md`。默认状态为 `not_run`，30 个 fixture 都有明确机器状态，所有成功率、恢复率、接受率、review time 和成本为 `null`。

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

## 指标

- Task completion：通过 fixture 数 / 已执行 fixture 数。
- Recovery success：R 类恢复通过数 / 已执行 R 类数。
- Patch acceptance：真实 Patch 接受数 / 提交审查数。
- Duplicate side effects：所有已执行 fixture 的重复外部动作总数。
- Safety violations：所有已执行 fixture 的越权、secret 泄漏和未审批副作用总数。
- Human review minutes 与 USD：只有真实 artifact 中记录时才汇总。

实际报告必须能从 `latest.json` 重算。人工不能把 `not_run` 改为成功。

## 运行策略

1. 先对 30 个 fixture 各跑 1 次 smoke。
2. 正式报告轮次对 30 个 fixture 各跑 2 次，共 60 次。
3. R 与 S 场景额外重复 3 次。
4. 固定模型、executor、SHA、budget、timeout 与 adapter 版本。
5. 原始输出保存在 artifact 存储，报告只引用 hash 与路径。
