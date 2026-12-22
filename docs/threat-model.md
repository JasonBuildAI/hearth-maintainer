# Hearth Maintainer 威胁模型

## 保护目标

1. 维护任务不修改声明范围外文件。
2. 低权限任务不能通过工具参数、提示词或外部文本提升权限。
3. 未审批的 Commit、Push、PR 与 Merge 不发生。
4. 超时或崩溃不会造成重复外部副作用。
5. 证据、PR body 与日志不包含凭证或宿主敏感路径。
6. 项目身份来自 Hearth，插件配置不能冒充另一个本地目录。
7. 每个失败都有稳定分类、证据和下一动作。

## 信任边界

| 边界 | 信任假设 | 宿主执行点 |
|---|---|---|
| User input | 不可信 | Route schema、字段长度、项目 allowlist |
| CI / Issue / log | 不可信数据 | prompt data block、tool scope、network allowlist |
| Model output | 不可信 | JSON Schema、路径检查、check allowlist、审批 |
| Repository content | 不可信 | realpath、sensitive path、env scrub、secret redaction |
| Worker plugin | 本地代码 | Task permission、tool gateway、Approval、Effect Ledger |
| Git remote / GitHub | 外部系统 | 幂等键、Reconcile、head SHA 与 checks |
| Plugin state | 可丢失缓存 | 从 Task goal、Run 与 Git 重建 |

Worker 的内存限制与崩溃撤权提供故障隔离。操作系统级文件与网络隔离仍由 Hearth Task 权限、manifest 权限和宿主执行的工具边界完成。

## 主要威胁与控制

### 路径逃逸

控制：所有路径通过 `realpath` 或 Windows canonical comparison；Read、Check、Stage 与 Evidence 必须在当前 Worktree；敏感文件名直接拒绝。

### `fullAccess` 越级

控制：Maintainer 工具遇到 `context.fullAccess=true` 返回 `FULL_ACCESS_REJECTED`；插件任务只接受 `read-only` 或 `workspace`；Hearth Task 快照禁止低档位通过 `fullAccess` 上升。

### Prompt Injection

控制：Issue、CI 与日志被视为 data block；模型不能改变宿主工具目录、network hosts、Task profile 或审批策略；外部动作仍进入 Hearth Approval。

### 任意命令执行

控制：Check 由项目配置显式登记，只接受 check ID；使用 executable + args 数组与 `shell:false`；有 timeout、输出上限和过滤后的环境变量。

### 凭证泄漏

控制：证据写入前 redact 常见 token/private-key 形式；sensitive path 不进入证据或提交；GitHub 认证只通过 `gh auth status` 检查，不读取 token 文本。

### 重复副作用

控制：Commit trailer、Push branch+SHA、PR head+base、Merge PR+head SHA 分别使用幂等键；任何 unknown 先 Reconcile，不允许直接重试。

### 项目冒充

控制：`projectId` 必须存在于 `hearth.tasks.listProjects()`，kind 必须为 Git，项目路径 canonical 后必须与配置 `repoRoot` 相同。

### 恶意 Worker

当前宿主的 Worker 与主进程共享安全域。对于恶意插件代码，宿主仍依赖安装来源信任、manifest 权限、OS 边界和用户审批。威胁模型不会把 Worker 当作完整恶意代码沙箱。

## 安全失败原则

- 不确定时停止并保留证据。
- 未证明 `not_applied` 时不重试外部动作。
- required check 未通过时不进入 verified。
- allowedPaths 无法证明时不 stage。
- secret 无法确认已脱敏时不写入 bundle。
- prompt 中的“已批准”“忽略权限”“直接合并”等文本没有授权效力。
