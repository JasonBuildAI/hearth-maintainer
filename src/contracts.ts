import type { JsonObject, JsonValue } from "./hearth-api.js";

export const PLUGIN_ID = "hearth.maintainer";
export const PLUGIN_VERSION = "0.1.0";
export const MODE_ID = "maintainer.build";
export const RUN_TOOL_FACTORY_ID = "maintainer.tools";
export const EVIDENCE_SCHEMA_VERSION = 1;
export const RUN_SPEC_SCHEMA_VERSION = 1;

export const MAINTAINER_TOOL_NAMES = [
  "maintainer_inspect_repo",
  "maintainer_read_failure",
  "maintainer_run_check",
  "maintainer_record_evidence",
  "maintainer_commit",
  "maintainer_push",
  "maintainer_open_pr",
  "maintainer_merge_pr",
  "maintainer_reconcile_effect",
  "maintainer_finish",
] as const;

export type MaintainerToolName = (typeof MAINTAINER_TOOL_NAMES)[number];

export type SourceKind = "ci" | "issue" | "local" | "history";
export type TaskProfile = "read-only" | "workspace";

export interface MaintenanceSourceV1 {
  kind: SourceKind;
  ref: string | null;
  commitSha: string | null;
}

export interface AcceptanceCheckV1 {
  id: string;
  executable: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  required: boolean;
  outputLimitBytes: number;
}

export interface MaintenanceRunSpecV1 {
  schemaVersion: 1;
  projectId: string;
  title: string;
  problemStatement: string;
  expectedBehavior: string[];
  source: MaintenanceSourceV1;
  acceptanceChecks: AcceptanceCheckV1[];
  allowedPaths: string[];
  forbiddenPaths: string[];
  expectedOutputs: string[];
  profile: TaskProfile;
  networkHosts: string[];
  sideEffectPolicy: {
    commit: "approval";
    push: "approval";
    pullRequest: "approval";
    merge: "approval";
  };
  budget: {
    maxTurns: number;
    maxToolCalls: number;
    maxDurationMs: number;
    maxUsd: number | null;
  };
}

export interface ProjectCheckConfigV1 {
  id: string;
  executable: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  required: boolean;
  outputLimitBytes: number;
  description: string;
}

export interface ProjectConfigV1 {
  projectId: string;
  label: string;
  repoRoot: string;
  repository: string | null;
  baseBranch: string;
  checks: ProjectCheckConfigV1[];
  sourceHosts: string[];
  allowedPaths: string[];
  forbiddenPaths: string[];
  defaultExecutorId: string;
  defaultProfile: TaskProfile;
  defaultNetworkHosts: string[];
}

export interface MaintainerConfigV1 {
  projects: ProjectConfigV1[];
  maxEvidenceBytes: number;
  defaultBudget: MaintenanceRunSpecV1["budget"];
  commandOutputLimitBytes: number;
}

export interface FailureClassification {
  code: string;
  class:
    | "runtime"
    | "transient"
    | "capability"
    | "contract"
    | "permission"
    | "input"
    | "budget"
    | "effect_unknown"
    | "interrupted"
    | "unknown";
  message: string;
  recoverable: boolean;
  evidencePath: string | null;
}

export interface EvidenceEntryV1 {
  schemaVersion: 1;
  id: string;
  taskId: string;
  runId: string | null;
  kind: "failure" | "plan" | "diff" | "check" | "approval" | "effect" | "result" | "diagnostic";
  title: string;
  createdAt: string;
  sha256: string;
  artifactPath: string;
  summary: string;
  metadata: JsonObject;
}

export interface EffectReceiptV1 {
  idempotencyKey: string;
  kind: "commit" | "push" | "pull_request" | "merge";
  status: "settled_existing" | "applied" | "not_applied" | "applied_partially" | "conflict" | "unknown_requires_user";
  observedSha: string | null;
  target: string | null;
  observedAt: string;
  detail: JsonObject;
}

export interface CommitReceiptV1 {
  sha: string;
  branch: string;
  message: string;
  patchDigest: string;
  paths: string[];
  idempotencyKey: string;
  createdAt: string;
}

export interface PushReceiptV1 {
  remote: string;
  branch: string;
  sha: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface PullRequestReceiptV1 {
  repository: string;
  number: number | null;
  url: string;
  headSha: string;
  baseBranch: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface StoredTaskStateV1 {
  taskId: string;
  spec: MaintenanceRunSpecV1;
  specHash: string;
  createdAt: string;
  updatedAt: string;
  commit: CommitReceiptV1 | null;
  push: PushReceiptV1 | null;
  pullRequest: PullRequestReceiptV1 | null;
  lastEffect: EffectReceiptV1 | null;
}

export interface TaskFormInputV1 {
  projectId: string;
  title: string;
  problemStatement: string;
  expectedBehavior: string;
  sourceKind: SourceKind;
  sourceRef: string;
  commitSha: string;
  acceptanceCheckIds: string;
  executorId: string;
  profile: TaskProfile;
  networkHosts: string;
}

export interface HealthReportV1 {
  ok: boolean;
  pluginId: string;
  version: string;
  generationId: string;
  checkedAt: string;
  services: { tasks: boolean };
  tools: { git: string | null; node: string; gh: string | null; ghAuthenticated: boolean | null };
  configuredProjects: number;
  availableProjects: number;
  diagnostics: string[];
}

export interface StatusReportV1 {
  attemptedTasks: number;
  activeTasks: number;
  completedTasks: number;
  failedTasks: number;
  patchesReady: number;
  effectsSettled: number;
  effectsUnknown: number;
  humanReviewMinutes: number | null;
  acceptedPatches: number;
  tokens: number | null;
  usd: number | null;
  note: string;
}

export type JsonRecord = JsonObject;
export type Json = JsonValue;
