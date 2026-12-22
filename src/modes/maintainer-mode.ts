import { MODE_ID } from "../contracts.js";
import type { ModeContributionV1 } from "../hearth-api.js";

export function maintainerMode(): ModeContributionV1 {
  return {
    id: MODE_ID,
    displayName: "Maintainer Build",
    description:
      "Evidence-driven repository maintenance with scoped project tasks and separately approved external effects.",
    promptSectionIds: ["maintainer.policy"],
    toolPolicy: {
      include: null,
      exclude: [
        "plugin_manager",
        "plugin_inspect",
        "plugin_customize",
        "tool-subagent-control",
        "tool-subagent",
        "tool-subagent-fork",
      ],
    },
    selfModification: false,
    riskLevel: "high",
  };
}
