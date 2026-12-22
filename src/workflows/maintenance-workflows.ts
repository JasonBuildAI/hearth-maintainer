import type { MaintainerConfigV1 } from "../contracts.js";
import type { WorkflowContributionV1 } from "../hearth-api.js";
import { createMaintenanceTask, normalizeMaintenanceInput } from "../maintenance.js";
import type { TaskClient } from "../services/task-client.js";
import { hashJson } from "../utils.js";

const baseStep = {
  kind: "service" as const,
  config: { serviceId: "hearth.tasks" },
  dependsOn: [],
  timeoutMs: 120_000,
  retries: 0,
  concurrencyKey: "hearth.maintainer.task-create",
  idempotencyKey: "embedded-run-spec",
  missedRun: "skip" as const,
};

export function maintenanceWorkflows(input: {
  config: MaintainerConfigV1;
  tasks: TaskClient;
}): WorkflowContributionV1[] {
  return [
    {
      id: "maintainer.create-run",
      displayName: "Create maintenance run",
      runOn: ["manual", "webhook"],
      steps: [{ ...baseStep, id: "create-project-task" }],
      inputSchema: {
        type: "object",
        required: ["projectId", "title", "problemStatement", "expectedBehavior"],
        additionalProperties: true,
      },
      outputSchema: { type: "object", required: ["taskId", "replayed", "scheduled"] },
      async run(body, context) {
        if (context.dryRun) {
          const normalized = normalizeMaintenanceInput(body, input.config);
          return { valid: true, clientRequestId: normalized.clientRequestId, specHash: hashJson(normalized.spec) };
        }
        const created = await createMaintenanceTask({ tasks: input.tasks.service, config: input.config, form: body });
        await input.tasks.patchState(String(created.task.id), { spec: created.spec, specHash: hashJson(created.spec) });
        return {
          taskId: String(created.task.id),
          replayed: created.replayed,
          scheduled: created.scheduled,
          specHash: hashJson(created.spec),
        };
      },
    },
    {
      id: "maintainer.resume-run",
      displayName: "Resume maintenance run",
      runOn: ["manual"],
      steps: [{ ...baseStep, id: "queue-maintainer-follow-up", concurrencyKey: "hearth.maintainer.follow-up" }],
      inputSchema: { type: "object", required: ["taskId", "message"], additionalProperties: false },
      outputSchema: { type: "object", required: ["taskId", "status"] },
      async run(body, context) {
        const taskId = String(body.taskId ?? "").trim();
        const message = String(body.message ?? "").trim();
        if (!taskId || !message) throw new Error("TASK_AND_MESSAGE_REQUIRED");
        const clientRequestId = String(body.clientRequestId ?? `resume-${hashJson({ taskId, message }).slice(7, 39)}`);
        if (context.dryRun) return { valid: true, taskId, clientRequestId };
        const task = await input.tasks.service.followUp({ taskId, message, clientRequestId });
        return { taskId: task.id, status: task.status };
      },
    },
  ];
}
