import type {
  HearthPluginContext,
  HearthTasksServiceV1,
  JsonObject,
  JsonValue,
  PluginTaskDetailV1,
  PluginTaskSummaryV1,
} from "../../src/hearth-api.js";

export function taskSummary(overrides: Partial<PluginTaskSummaryV1> = {}): PluginTaskSummaryV1 {
  return {
    id: "task-1",
    title: "Repair a regression",
    goal: "Repair the failure",
    status: "queued",
    projectId: "project-hearth",
    executorId: "native",
    capabilityMode: "maintainer.build",
    profile: "workspace",
    approvalMode: "workspace",
    networkMode: "deny",
    networkHosts: [],
    expectedOutputs: ["result.md"],
    currentRunId: null,
    createdAt: "2026-12-22T00:00:00.000Z",
    updatedAt: "2026-12-22T00:00:00.000Z",
    nextAction: null,
    error: null,
    worktree: null,
    ...overrides,
  };
}

export function taskDetail(overrides: Partial<PluginTaskDetailV1> = {}): PluginTaskDetailV1 {
  return {
    ...taskSummary(),
    runs: [],
    approvals: [],
    artifacts: [],
    effects: [],
    followUps: [],
    checkpoints: [],
    ...overrides,
  };
}

export function fakeTasks(input: {
  projectPath: string;
  projectAvailable?: boolean;
  projectKind?: "git" | "folder";
  create?: HearthTasksServiceV1["create"];
  detail?: PluginTaskDetailV1;
  list?: PluginTaskSummaryV1[];
}): HearthTasksServiceV1 {
  const currentDetail =
    input.detail ??
    taskDetail({
      worktree: {
        path: input.projectPath,
        branch: "hearth/task-1",
        baseBranch: "main",
        baseSha: "a".repeat(40),
        available: true,
        dirty: false,
        error: null,
      },
    });
  return {
    async listProjects() {
      return [
        {
          id: "project-hearth",
          name: "Hearth OS",
          path: input.projectPath,
          kind: input.projectKind ?? "git",
          defaultBranch: "main",
          available: input.projectAvailable ?? true,
        },
      ];
    },
    async listExecutors() {
      return [{ id: "native", name: "Native", description: "Native executor", capabilities: [], supportsResume: true }];
    },
    create: input.create ?? (async () => ({ task: taskSummary(), replayed: false, scheduled: true })),
    async list() {
      return input.list ?? [taskSummary()];
    },
    async get() {
      return currentDetail;
    },
    async followUp({ taskId }) {
      return taskSummary({ id: taskId, status: "queued" });
    },
    async cancel({ taskId }) {
      return taskSummary({ id: taskId, status: "cancelled" });
    },
  };
}

export function fakeContext(config: JsonObject, tasks: HearthTasksServiceV1): HearthPluginContext {
  const values = new Map<string, JsonValue>();
  const noopDisposer = () => () => undefined;
  return {
    pluginId: "hearth.maintainer",
    generationId: "generation-test",
    config,
    signal: new AbortController().signal,
    inject<T>() {
      return tasks as T;
    },
    state: {
      async get<T extends JsonValue>(key: string, fallback: T) {
        return (values.get(key) ?? fallback) as T;
      },
      async set(key, value) {
        values.set(key, value);
      },
      async delete(key) {
        values.delete(key);
      },
      async keys() {
        return [...values.keys()];
      },
    },
    diagnostics: { report() {} },
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    tools: { register: noopDisposer },
    runTools: { register: noopDisposer },
    modes: { register: noopDisposer },
    prompts: { register: noopDisposer },
    routes: { register: noopDisposer },
    ui: { register: noopDisposer },
    workflows: { register: noopDisposer },
  };
}

export const TEST_CONFIG: JsonObject = {
  projects: [
    {
      projectId: "project-hearth",
      label: "Hearth OS",
      repoRoot: "D:/fixture/hearth-os",
      repository: "hearthproject/hearth-os",
      baseBranch: "main",
      allowedPaths: ["apps/**", "packages/**", "tests/**"],
      forbiddenPaths: [".env*"],
      sourceHosts: ["github.com"],
      defaultNetworkHosts: ["api.github.com"],
      defaultExecutorId: "native",
      defaultProfile: "workspace",
      checks: [{ id: "unit", executable: "node", args: ["--version"], required: true, timeoutMs: 10_000 }],
    },
  ],
  defaultBudget: { maxTurns: 30, maxToolCalls: 80, maxDurationMs: 1_200_000, maxUsd: 2 },
};
