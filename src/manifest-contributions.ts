import type { MaintainerConfigV1 } from "./contracts.js";
import { MODE_ID, RUN_TOOL_FACTORY_ID } from "./contracts.js";
import type { HearthPluginContext, JsonObject } from "./hearth-api.js";
import { maintainerMode } from "./modes/maintainer-mode.js";
import { maintainerPrompt } from "./prompts/maintainer-prompt.js";
import { createRoutes } from "./routes/index.js";
import type { TaskClient } from "./services/task-client.js";
import { TOOL_DESCRIPTORS } from "./tools/descriptors.js";
import { uiContributions } from "./ui/contributions.js";
import { maintenanceWorkflows } from "./workflows/maintenance-workflows.js";

export function manifestContributions(input: {
  context: HearthPluginContext;
  config: MaintainerConfigV1;
  tasks: TaskClient;
}): JsonObject {
  const mode = maintainerMode();
  const prompt = maintainerPrompt();
  const workflows = maintenanceWorkflows({ config: input.config, tasks: input.tasks });
  const routes = createRoutes({ context: input.context, config: input.config, tasks: input.tasks });
  return {
    tools: [],
    runTools: [{ id: RUN_TOOL_FACTORY_ID, description: "Maintainer run-scoped tool factory." }],
    modes: [
      {
        id: mode.id,
        displayName: mode.displayName,
        description: mode.description,
        promptSectionIds: mode.promptSectionIds ?? [],
        toolPolicy: mode.toolPolicy,
        selfModification: mode.selfModification,
        riskLevel: mode.riskLevel,
      },
    ],
    models: [],
    executors: [],
    prompts: [
      {
        id: prompt.id,
        title: prompt.title,
        priority: prompt.priority,
        scope: prompt.scope,
        characterBudget: prompt.characterBudget,
        dependsOn: prompt.dependsOn,
      },
    ],
    routes: routes.map(({ handler: _handler, probe: _probe, ...route }) => route),
    ui: uiContributions().map((item) => JSON.parse(JSON.stringify(item)) as JsonObject),
    triggers: [],
    workflows: workflows.map(({ run: _run, ...workflow }) => JSON.parse(JSON.stringify(workflow)) as JsonObject),
  };
}

export function descriptorNames(): string[] {
  return Object.values(TOOL_DESCRIPTORS)
    .map((descriptor) => descriptor.name)
    .sort();
}

export function modeId(): string {
  return MODE_ID;
}
