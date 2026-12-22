import { PLUGIN_ID } from "../contracts.js";
import type { UiContributionV1 } from "../hearth-api.js";

const prefix = `/api/ext/${PLUGIN_ID}`;

export function uiContributions(): UiContributionV1[] {
  return [
    {
      id: "maintainer-page-form",
      slot: "shell.page.main",
      priority: 100,
      title: "创建维护任务",
      icon: "terminal",
      visibleWhen: null,
      renderer: "form",
      component: null,
      props: {
        mode: "create-task",
        source: `${prefix}/projects`,
        submit: `${prefix}/tasks`,
        method: "POST",
        submitLabel: "创建 Hearth 项目任务",
        confirmText:
          "创建后可启动真实 Agent Run。任务默认使用 workspace 权限，网络默认拒绝，Commit/Push/PR/Merge 仍需分别审批。确认创建吗？",
        successPath: `/plugins/${PLUGIN_ID}`,
      },
      actions: [],
      permission: null,
    },
    {
      id: "maintainer-page-tasks",
      slot: "shell.page.main",
      priority: 80,
      title: "维护任务",
      icon: "workflow",
      visibleWhen: null,
      renderer: "remote-table",
      component: null,
      props: {
        source: `${prefix}/tasks`,
        columns: [
          { key: "id", label: "任务 ID" },
          { key: "title", label: "标题" },
          { key: "status", label: "状态" },
          { key: "profile", label: "权限" },
          { key: "currentRun", label: "当前 Run" },
          { key: "updatedAt", label: "更新时间" },
        ],
        empty: "还没有维护任务。先从一个真实的失败检查或本地问题开始。",
        refreshMs: 5_000,
      },
      actions: [],
      permission: null,
    },
    {
      id: "maintainer-page-metrics",
      slot: "shell.page.main",
      priority: 60,
      title: "真实 dogfood 指标",
      icon: "gauge",
      visibleWhen: null,
      renderer: "trusted-local-component",
      component: "metric-grid",
      props: {
        items: [
          { id: "attempted", label: "真实任务", value: null, detail: "由 Hearth Task 统计；未开始时不写 0。" },
          { id: "accepted", label: "接受补丁", value: null, detail: "必须来自 dogfood ledger。" },
          { id: "recovery", label: "恢复率", value: null, detail: "尚无已注入故障证据。" },
          { id: "cost", label: "accepted patch 成本", value: null, detail: "需要模型 usage 与真实接受结果。" },
        ],
      },
      actions: [],
      permission: null,
    },
    {
      id: "maintainer-page-health",
      slot: "shell.page.main",
      priority: 90,
      title: "权限与执行边界",
      icon: "activity",
      visibleWhen: null,
      renderer: "trusted-local-component",
      component: "status-summary",
      props: {
        title: "个人本地维护模式",
        message:
          "项目任务默认 workspace，网络默认拒绝，外部副作用逐项审批。Worker 是故障隔离层，不是恶意代码安全沙箱。",
        tone: "ok",
      },
      actions: [{ id: "health", label: "刷新健康状态", method: "GET", path: `${prefix}/health`, confirmText: null }],
      permission: null,
    },
  ];
}
