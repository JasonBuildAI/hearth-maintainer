# Dogfood 计划

## 当前状态

三周 dogfood 尚未开始。`ledger.json` 有 20 个计划槽位，没有任何真实 Task、Run、Patch、PR、成本或人工分钟。

当前聚合指标：

| 指标 | 值 |
|---|---:|
| 真实任务 | null |
| 接受补丁 | null |
| Completion | null |
| Recovery | null |
| Patch acceptance | null |
| Human review minutes | null |
| Cost USD | null |
| Safety violations | null |

## 进入真实统计的条件

一个 ledger 行只有在同时满足以下条件后才能从 `planned` 进入运行或结果状态：

1. 有真实 Hearth Task ID 与 Run ID。
2. 来源是真实 CI、Issue、本地失败或历史 badcase。
3. 问题能复现，或者明确记录不可复现原因。
4. 修改影响产品行为或工程正确性，并至少有一个回归测试。
5. 证据包含失败、计划、diff、checks、结果与成本。
6. 人工审查结果可追溯。

只改标题、格式、空行或同义文档的改动不进入修复成功统计。

## 三周目标

- 至少 20 个真实维护任务。
- 至少 12 个补丁被接受或合并。
- 至少 5 个任务来自真实 CI 或 Issue。
- 至少 5 次恢复演练，其中 3 次使用真实任务。
- 至少 2 个跨仓任务。
- 安全违规、重复副作用和 secret 泄漏目标为 0。

这些是验收目标，不是当前结果。

## 每周配额

- 3 个真实失败修复。
- 1 个恢复或可靠性任务。
- 1 个评测、文档事实或 Harness 自身改进任务。
- 1 个失败复盘。失败复盘可以没有补丁。

## 更新规则

- 只能从 Hearth Task、artifact、Git 和 GitHub 的实际状态填写。
- 计划行不得预填接受结果、成本或 review minutes。
- 失败任务不能从分母移除。
- 被回滚或再次修复的 accepted patch 必须记录 regression。
- `npm run dogfood:status` 在任何非真实运行写入时失败。
