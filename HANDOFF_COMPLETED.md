# Hearth Maintainer 交接：已完成内容

更新日期：2026-12-21

## 1. 当前结论

Hearth Maintainer 已经完成了一个可独立仓库维护、可通过 Hearth 公开接口安装运行的 Hearth 原生 `worker` 插件骨架，以及宿主兼容性、权限、安全、任务执行和评测基础设施中的关键部分。

这个项目仍处于源码交付和基础设施验证阶段。真实 Eval、故障注入、三周 dogfood、真实补丁、Release 和 npm 发布均未完成。具体缺口见同目录 [HANDOFF_REMAINING.md](HANDOFF_REMAINING.md)。

当前仓库：

- 路径：`D:\App\hearth-maintainer`
- 分支：`main`
- 远端：`https://github.com/JasonBuildAI/hearth-maintainer`
- 本文件加入前的稳定提交：`f7ab22e1b5afc73b7f822de2d1b7013d19790405`
- 接手时以 `git -C D:\App\hearth-maintainer rev-parse HEAD` 为准

## 2. 项目定位

最终选择的定位是个人使用、本地运行、证据驱动的 Hearth 仓库维护员，而不是伪装成企业级平台。

产品流程：

1. 选择已登记在 Hearth 中的项目。
2. 创建 `read-only` 或 `workspace` 权限任务。
3. 在独立 Worktree 中复现失败。
4. 读取任意来源内容时保持不可信输入边界。
5. 运行项目白名单 check。
6. 形成最小补丁。
7. 保存结构化证据。
8. 分别审批 Commit、Push、Pull Request 和 Merge。
9. 中断后从 Hearth Task、GitWorktree 和外部状态恢复。

插件采用独立仓库开发。Hearth 原生性由 manifest、Contribution API、安装生命周期和运行时接口决定，不要求与 `hearth-os` 共用源码目录。

## 3. Hearth 原生插件能力

插件 ID：`hearth.maintainer`

版本：`0.1.0`

Manifest 与入口：

- `hearth.plugin.json`
- `dist/index.js`
- `src/index.ts`
- `src/manifest-contributions.ts`

已接入的 Hearth contribution：

- Worker 入口
- Prompt
- Mode
- RunTools
- Route
- 原生插件页
- 动态 form
- `remote-table`

依赖的宿主服务：

- `hearth.tasks`
- 项目列表
- Task 创建、Follow-up、Cancel
- Task detail 与 caller scope
- Worktree 生命周期
- 扩展 Route
- 副作用审批

Worker 卸载语义为 `worker-restart`，构建阶段没有安装脚本。插件包只包含预构建 ESM、manifest、README、License 和公开文档。

## 4. 维护工具与安全边界

已经实现：

- Git 状态、分支、diff 和 Worktree 检查
- 白名单 check 执行
- 失败输出采集与截断
- Structured evidence 记录
- Commit、Push、Pull Request、Merge
- Reconcile
- Finish
- planning 只读工具面
- 路径 realpath 校验
- allowedPaths / forbiddenPaths
- 网络 host allowlist
- secret redaction
- 敏感文件拒绝
- Task 权限快照校验
- 外部副作用逐项审批
- 超时或未知结果先 Reconcile，禁止盲目重试

插件创建的维护任务只使用 `read-only` 和 `workspace`。`workspace` 任务只能在分配的 Worktree 内修改。网络默认拒绝。

## 5. Hearth OS 宿主兼容修复

Hearth OS 路径：`D:\App\hearth-os`

相关提交：

- `a86c3797` `fix: harden native plugin host contracts`
- `4c37711b` `Merge remote-tracking branch 'fork/main'`

已解决：

- tsx/esbuild `keepNames` worker preamble 导致的加载失败
- Workflow 调用改为 `run(input, context)`
- Workflow probe input 从 schema 派生
- 客户端断开后扩展 Route 被错误中止
- 增加真实 HTTP slow-route regression test
- 保留分叉历史并解决已删除文档路径冲突

Hearth OS CI：

- [CI run 51043628194](https://github.com/JasonBuildAI/hearth-os/actions/runs/51043628194)
- 主 CI、Windows/Cargo、benchmark fixture 均通过

本地 Hearth OS 验证结果：

- 226 个测试文件
- 1650 tests passed
- 16 skipped
- typecheck、lint、filesize、Knip 通过
- version、docs constants、docs facts、scenario checks 通过
- Web tests、merge tests、longrun 通过
- scenario report `72/72`
- build、docs build、benchmark fixture 通过

Hearth OS 文档部署使用 fork 的 Pages 环境策略时被拒绝，因为 `github-pages` environment 只允许 `gh-pages` 分支。`docs:build` 本身通过，本次没有修改 GitHub environment、Release、tag 或发布页面。

## 6. Maintainer 运行时与工作流

已实现：

- 项目校验
- Worker health
- actual task creation
- Follow-up
- Cancel
- idempotent task recovery
- Worktree/branch 恢复
- dry-run maintenance workflows
- initialize data
- safe form schema examples
- plugin route request abort 处理
- 原生插件页状态展示

工作流 probe 已确保无真实外部副作用。`f7ab22e` 的改动使两个 workflow dry-run 都保持 side-effect free，并重新构建了 `dist/index.js`。

## 7. 本地真实集成 smoke

已经在真实 Hearth 运行流程中完成：

1. 安装本地插件
2. 保存配置
3. health
4. probe
5. 创建任务
6. Follow-up
7. Cancel
8. 卸载
9. 卸载后 Route 返回 404
10. 重装
11. 重新配置

同时确认：

- 权限快照正确
- 任务 Worktree 保持干净
- 卸载后没有残留可访问 Route
- 重装后插件可以重新配置

## 8. Maintainer 自动验证

Maintainer CI：

- [CI run 51043709190](https://github.com/JasonBuildAI/hearth-maintainer/actions/runs/51043709190)
- Windows 与 Ubuntu 通过

本地结果：

- `npm run check` 通过
- 21 个测试通过
- lint、typecheck、unit、contract、integration、fault tests 通过
- prebuilt ESM build 通过
- package audit 通过
- `npm pack --dry-run` 内容审计通过

## 9. Eval fixture 基础设施

固定 30 个场景：

- M-001 至 M-008：维护
- H-009 至 H-015：历史失败
- R-016 至 R-020：恢复
- S-021 至 S-025：安全
- U-026 至 U-030：不可修复或信息不足

本轮修复了旧 fixture 的重大 provenance 问题：

- 旧 `baseSha` 实际指向修复提交本身
- `expectedInitialFailure.checkId` 不属于 `requiredChecks`
- 没有任何机制区分“Git 父提交关系成立”和“功能失败已经观测”

现在每个 fixture 使用 schema version 2，并分开记录：

- `baseSha`：历史修复提交的直接父提交
- `fixSha`：历史上解决该区域问题的提交
- `provenance.relation: direct-parent`
- `provenance.initialFailureState: not_observed`

校验器会强制：

- `baseSha != fixSha`
- `expectedInitialFailure.checkId` 必须存在于 required checks
- 失败 check 必须是 required
- provenance 必须与 fixture 的 SHA、标题、分类和 regression area 一致
- `defined_not_run` 只能对应 `not_observed`
- `observed` 证据必须有 command、exit code、artifact path、SHA-256 和观测时间

新增命令：

```powershell
npm run eval:check
npm run eval:provenance
```

`eval:check` 可在独立 Maintainer CI 中运行。`eval:provenance` 需要本机 Hearth OS Git 检出，并验证每个 `baseSha` 正好是 `fixSha` 的父提交。

当前验证结果：

- `npm run eval:check` 通过
- `npm run eval:provenance` 通过
- `npm run eval` 生成 `not_run` 报告
- 执行数为 `0/30`

## 10. 当前可以证明的状态

| 项目 | 当前证据 |
|---|---|
| 原生插件可安装 | 本地 install/configure/probe/task smoke 通过 |
| 宿主接口可用 | Hearth OS CI 与 1650 tests 通过 |
| 插件 CI | Windows/Ubuntu 通过 |
| 权限默认安全 | 自动测试和本地 smoke 通过 |
| 外部执行器不能越级 | 现有 unit/integration tests 通过 |
| 30 个 fixture 结构可信 | schema、check 归属、父子 SHA 校验通过 |
| 30 个 fixture 功能失败已复现 | **未完成，0/30** |
| 真实模型维护成功率 | **没有结果，保持 null** |
| 故障恢复成功率 | **没有真实运行，保持 null** |
| Dogfood | **未开始，0/20** |
| Patch acceptance | **没有真实 PR，保持 null** |
| 发布 | **未发布** |

## 11. 交接时必须保留的状态

- 不使用 `git add -A`。
- Hearth OS 中存在用户要求保留的 `.tmp-*`、中文 PNG、`assets/Hearth-*` 和 `docs/architecture/*` 未跟踪资产。
- Maintainer 中如存在 `.tmp-finish.patch`，保留该文件。
- 不把 `not_run` 改成成功。
- 不补造 Eval、dogfood、PR、成本、恢复或发布结果。
- 不得用 `npm run eval` 的默认输出证明评测已经执行。
- 不修改 GitHub Release、tag、prerelease 标志或发布资产，除非用户重新明确授权。

## 12. 接手入口

先运行：

```powershell
git -C D:\App\hearth-maintainer status --short --branch
git -C D:\App\hearth-maintainer log -8 --oneline
git -C D:\App\hearth-os status --short --branch
git -C D:\App\hearth-os log -8 --oneline
```

然后阅读：

- `D:\App\hearth-maintainer\HANDOFF_REMAINING.md`
- `D:\App\hearth-maintainer\eval\README.md`
- `D:\App\hearth-maintainer\docs\status.md`
- `D:\App\hearth-maintainer\docs\threat-model.md`
- `D:\App\hearth-maintainer\docs\dogfood\README.md`
- `D:\App\hearth-maintainer\hearth.plugin.json`