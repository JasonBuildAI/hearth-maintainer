import { parseConfig } from "./config.js";
import { PLUGIN_ID, PLUGIN_VERSION } from "./contracts.js";
import type { HearthPluginContext } from "./hearth-api.js";
import { maintainerMode } from "./modes/maintainer-mode.js";
import { maintainerPrompt } from "./prompts/maintainer-prompt.js";
import { createRoutes } from "./routes/index.js";
import { maintainerRunTools } from "./run-tools/maintainer-tools.js";
import { TaskClient } from "./services/task-client.js";
import { uiContributions } from "./ui/contributions.js";
import { maintenanceWorkflows } from "./workflows/maintenance-workflows.js";

export async function activate(context: HearthPluginContext): Promise<void> {
  if (context.pluginId !== PLUGIN_ID) {
    throw new Error(`PLUGIN_ID_MISMATCH: expected ${PLUGIN_ID}, received ${context.pluginId}`);
  }
  const config = parseConfig(context.config);
  const tasks = new TaskClient(context);
  const runtime = { context, config, tasks };

  context.prompts.register(maintainerPrompt());
  context.modes.register(maintainerMode());
  context.runTools.register(maintainerRunTools({ config, tasks }));
  for (const route of createRoutes(runtime)) context.routes.register(route);
  for (const ui of uiContributions()) context.ui.register(ui);
  for (const workflow of maintenanceWorkflows({ config, tasks })) context.workflows.register(workflow);

  context.diagnostics.report({
    code: "MAINTAINER_ACTIVE",
    severity: "info",
    pluginId: PLUGIN_ID,
    generationId: context.generationId,
    stage: "activate",
    message: `Hearth Maintainer ${PLUGIN_VERSION} activated with ${config.projects.length} configured project(s)`,
    details: { projects: config.projects.length },
    repairAction: null,
    nextStep: null,
  });
}

export default activate;
export const hearthPlugin = activate;
