import { MAINTAINER_TOOL_NAMES, type MaintainerToolName } from "../contracts.js";
import type { RuntimeToolContributionV1 } from "../hearth-api.js";

type Descriptor = RuntimeToolContributionV1["descriptor"];

const common = {
  idempotency: "supported" as const,
  resources: [] as string[],
  approval: "never" as const,
  audited: true,
  requiresRunScope: true,
};

function descriptor(input: Descriptor): Descriptor {
  return input;
}

export const TOOL_DESCRIPTORS: Record<MaintainerToolName, Descriptor> = {
  maintainer_inspect_repo: descriptor({
    ...common,
    name: "maintainer_inspect_repo",
    description: "Inspect the current Hearth Worktree branch, HEAD, dirty files, remotes, and patch digest.",
    parameters: {
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false,
    },
    effect: "read",
    timeoutMs: 120_000,
  }),
  maintainer_read_failure: descriptor({
    ...common,
    name: "maintainer_read_failure",
    description:
      "Read bounded failure data from the task source or a file inside the current workspace and record redacted evidence.",
    parameters: {
      type: "object",
      properties: {
        artifactPath: { type: "string" },
        maxBytes: { type: "number", minimum: 1024, maximum: 8388608 },
      },
      required: [],
      additionalProperties: false,
    },
    effect: "network",
    approval: "policy",
    timeoutMs: 60_000,
  }),
  maintainer_run_check: descriptor({
    ...common,
    name: "maintainer_run_check",
    description: "Run one project-configured check by ID using an executable and argument array, without a shell.",
    parameters: {
      type: "object",
      properties: { checkId: { type: "string", minLength: 1, maxLength: 64 } },
      required: ["checkId"],
      additionalProperties: false,
    },
    effect: "process",
    approval: "policy",
    timeoutMs: 900_000,
  }),
  maintainer_record_evidence: descriptor({
    ...common,
    name: "maintainer_record_evidence",
    description: "Record redacted, content-addressed maintenance evidence in the task output directory.",
    parameters: {
      type: "object",
      properties: {
        kind: { enum: ["failure", "plan", "diff", "approval", "effect", "result", "diagnostic"] },
        title: { type: "string", minLength: 1, maxLength: 300 },
        content: { type: "string", minLength: 1 },
        summary: { type: "string" },
      },
      required: ["kind", "title", "content"],
      additionalProperties: false,
    },
    effect: "write",
    timeoutMs: 30_000,
  }),
  maintainer_commit: descriptor({
    ...common,
    name: "maintainer_commit",
    description:
      "Commit reviewed paths after approval. Rejects path escapes, forbidden files, missing checks, and duplicate effects.",
    parameters: {
      type: "object",
      properties: {
        message: { type: "string", minLength: 1, maxLength: 200 },
        acceptRiskReason: { type: "string", maxLength: 2000 },
      },
      required: ["message"],
      additionalProperties: false,
    },
    effect: "external-side-effect",
    approval: "always",
    timeoutMs: 300_000,
  }),
  maintainer_push: descriptor({
    ...common,
    name: "maintainer_push",
    description:
      "Push the committed maintenance branch after independent approval. Detects already-pushed and divergent remotes.",
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    effect: "external-side-effect",
    approval: "always",
    timeoutMs: 300_000,
  }),
  maintainer_open_pr: descriptor({
    ...common,
    name: "maintainer_open_pr",
    description: "Create or update a GitHub pull request for the pushed maintenance branch after independent approval.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 240 },
        body: { type: "string", minLength: 1, maxLength: 100000 },
        baseBranch: { type: "string", minLength: 1, maxLength: 200 },
      },
      required: ["title", "body"],
      additionalProperties: false,
    },
    effect: "external-side-effect",
    approval: "always",
    timeoutMs: 300_000,
  }),
  maintainer_merge_pr: descriptor({
    ...common,
    name: "maintainer_merge_pr",
    description: "Merge an approved pull request only when its head SHA and checks still match the recorded review.",
    parameters: {
      type: "object",
      properties: { prNumber: { type: "number", minimum: 1 } },
      required: ["prNumber"],
      additionalProperties: false,
    },
    effect: "external-side-effect",
    approval: "always",
    timeoutMs: 300_000,
  }),
  maintainer_reconcile_effect: descriptor({
    ...common,
    name: "maintainer_reconcile_effect",
    description: "Reconcile a commit, push, pull request, or merge effect without retrying the external action.",
    parameters: {
      type: "object",
      properties: {
        kind: { enum: ["commit", "push", "pull_request", "merge"] },
        expectedSha: { type: "string" },
      },
      required: ["kind"],
      additionalProperties: false,
    },
    effect: "read",
    timeoutMs: 120_000,
  }),
  maintainer_finish: descriptor({
    ...common,
    name: "maintainer_finish",
    description: "Validate evidence completeness and finalize result.md, checks.json, and maintenance-evidence.json.",
    parameters: {
      type: "object",
      properties: { summary: { type: "string", minLength: 1, maxLength: 20000 } },
      required: ["summary"],
      additionalProperties: false,
    },
    effect: "write",
    timeoutMs: 60_000,
  }),
};

export function toolDescriptors(): Descriptor[] {
  return MAINTAINER_TOOL_NAMES.map((name) => TOOL_DESCRIPTORS[name]);
}
