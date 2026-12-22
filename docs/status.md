# 实施状态

更新时间：2026-12-21

## 已完成

- 独立 Worker 插件骨架、manifest、入口、Prompt、Mode、RunTools、Routes、Workflow 与原生 UI contribution。
- `hearth.tasks` 项目绑定、幂等创建、Follow-up、Cancel、Worktree 与 caller scope 的插件侧接入。
- 维护工具统一执行入口和稳定错误结构。
- Git/Check/Evidence/GitHub/Reconcile 服务。
- planning 只读工具面。
- 29 个 TypeScript 源文件与测试通过当前本地 typecheck。
- 30 个固定 Eval fixture、base/fix 双 SHA、直接父提交关系、check 归属与证据状态校验。
- `not_run` 评测报告生成器。
- 20 行空白 dogfood ledger。
- 预构建、包内容审计、Windows/Linux CI 配置。

## 待真实运行

- 30 个评测场景的真实模型与执行器运行。
- 故障注入结果。
- 三周 dogfood。
- 20 个真实维护任务。
- 12 个接受或合并补丁。
- 5 个真实恢复演练。
- 2 个跨仓任务。
- 安装、卸载、重装与新机器 10 分钟 smoke。
- GitHub Release、npm 发布、provenance 与演示视频。

这些项目没有在执行前填入成功数字。当前 fixture 的 `initialFailureState` 是 `not_observed`，不能因为 Git 父提交关系成立就宣称功能失败已复现。Eval 报告状态必须保持 `not_run`，dogfood 指标必须保持 `null`，直到对应 Task、artifact 与 PR 真实存在。

## 宿主验收

- Hearth OS 全部自动门禁通过。
- 推送后的 GitHub Actions 在该 SHA 上通过。
- 插件仓库 Windows/Linux CI 在该 SHA 上通过。
- 本地安装 smoke 通过。

## 后续优先级

1. 在完整 Hearth 桌面环境中完成本地安装、probe 和任务创建 smoke。
2. 接真实评测适配器运行 30 个 fixture 的 smoke。
3. 对 R-016 至 R-020 做真实故障注入。
4. 开始第一周 dogfood，只记录可追溯任务。
5. 根据真实失败更新 prompt、context、tools 或 host contract。
