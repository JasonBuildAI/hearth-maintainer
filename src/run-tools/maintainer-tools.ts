import { MAINTAINER_TOOL_NAMES, type MaintainerToolName, RUN_TOOL_FACTORY_ID } from "../contracts.js";
import type { RunToolContributionV1, ToolResultV1 } from "../hearth-api.js";
import { TOOL_DESCRIPTORS } from "../tools/descriptors.js";
import { executeMaintainerTool, type MaintainerToolRuntime } from "../tools/execute.js";

export function maintainerRunTools(runtime: MaintainerToolRuntime): RunToolContributionV1 {
  return {
    id: RUN_TOOL_FACTORY_ID,
    description:
      "Maintainer inspection, checks, evidence, approvals, Git/GitHub effects, reconciliation, and finish tools.",
    create(factoryContext) {
      if (factoryContext.mode === "plan") {
        const names: MaintainerToolName[] = ["maintainer_inspect_repo", "maintainer_read_failure"];
        return names.map((name) => ({
          descriptor: TOOL_DESCRIPTORS[name],
          execute: async (input, context): Promise<ToolResultV1> =>
            await executeMaintainerTool({ name, value: input, context, runtime }),
        }));
      }
      return MAINTAINER_TOOL_NAMES.map((name) => ({
        descriptor: TOOL_DESCRIPTORS[name],
        execute: async (input, context): Promise<ToolResultV1> =>
          await executeMaintainerTool({ name, value: input, context, runtime }),
      }));
    },
  };
}
