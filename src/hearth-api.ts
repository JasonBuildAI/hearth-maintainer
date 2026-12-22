/** Minimal structural contract of the Hearth Worker plugin API used by this bundle. */
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export type JsonSchema = Record<string, unknown>;

export interface ToolCallContextV1 {
  taskId: string | null;
  runId: string | null;
  generationId: string;
  signal: AbortSignal;
  workspaceRoot: string;
  outDir: string;
  goalRoot: string | null;
  fullAccess: boolean;
  mode: "build" | "plan";
  permissions: {
    readRoots: readonly string[];
    writeRoots: readonly string[];
    networkHosts: readonly string[];
    tools: readonly string[];
    approvalMode: string;
    networkMode: string;
    fullAccess: boolean;
  };
}

export interface ToolResultV1 {
  content: string;
  isError?: boolean;
  metadata?: JsonObject;
  error?: { code: string; detail?: JsonObject };
}

export interface ContributionProbeContextV1 {
  generationId: string;
  pluginId: string;
  config: JsonObject;
  signal: AbortSignal;
  dryRun: boolean;
}

export interface ContributionProbeResultV1 {
  ok: boolean;
  message: string;
  details?: JsonObject;
}

export interface RuntimeToolContributionV1 {
  descriptor: {
    name: string;
    description: string;
    parameters: JsonSchema;
    effect: "none" | "read" | "write" | "network" | "process" | "secret" | "external-side-effect";
    idempotency: "required" | "supported" | "not-supported" | "none";
    resources: string[];
    approval: "never" | "policy" | "always";
    timeoutMs: number;
    audited: boolean;
    requiresRunScope?: boolean;
  };
  execute(input: unknown, context: ToolCallContextV1): Promise<ToolResultV1>;
  probe?(context: ContributionProbeContextV1): Promise<ContributionProbeResultV1>;
}

export interface RunToolFactoryContextV1 {
  generationId: string;
  runId: string;
  taskId: string;
  task: JsonObject;
  outDir: string;
  goalId: string | null;
  mode: "build" | "plan";
  executorId: string;
  agentMode: "single" | "team";
  mcpServerIds: string[];
  signal: AbortSignal;
}

export interface RunToolContributionV1 {
  id: string;
  description: string;
  create(context: RunToolFactoryContextV1): RuntimeToolContributionV1[] | Promise<RuntimeToolContributionV1[]>;
}

export interface ModeContributionV1 {
  id: string;
  displayName: string;
  description: string;
  promptSectionIds: string[] | null;
  toolPolicy: { include: string[] | null; exclude: string[] };
  selfModification: boolean;
  riskLevel: "low" | "medium" | "high" | "critical";
}

export interface PromptSectionContributionV1 {
  id: string;
  title: string;
  priority: number;
  scope: "global" | "chat" | "task" | "plan" | "goal";
  characterBudget: number;
  dependsOn: string[];
  compose(input: {
    generationId: string;
    taskId: string | null;
    conversationId: string | null;
    workspaceRoot: string | null;
    values: Readonly<Record<string, string>>;
  }): string | Promise<string>;
}

export interface RouteRequestV1 {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal;
}

export interface RouteResponseV1 {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface RouteContributionV1 {
  id: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  permissions: string[];
  handler(request: RouteRequestV1): Promise<RouteResponseV1>;
  probe?(context: ContributionProbeContextV1): Promise<ContributionProbeResultV1>;
}

export interface WorkflowStepV1 {
  id: string;
  kind: "tool" | "service" | "agent" | "condition" | "transform" | "delay" | "notify";
  config: JsonObject;
  dependsOn: string[];
  timeoutMs: number;
  retries: number;
  concurrencyKey: string | null;
  idempotencyKey: string | null;
  missedRun: "skip" | "run-once";
}

export interface WorkflowContributionV1 {
  id: string;
  displayName: string;
  runOn?: Array<"cron" | "event" | "webhook" | "file-change" | "manual">;
  steps: WorkflowStepV1[];
  inputSchema: JsonSchema;
  outputSchema: JsonSchema;
  run(input: JsonObject, context: { generationId: string; signal: AbortSignal; dryRun: boolean }): Promise<JsonObject>;
}

export interface UiActionV1 {
  id: string;
  label: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  confirmText: string | null;
}

export interface UiContributionV1 {
  id: string;
  slot: string;
  priority: number;
  title: string;
  icon: string | null;
  visibleWhen: JsonObject | null;
  renderer:
    | "form"
    | "table"
    | "remote-table"
    | "workflow"
    | "tool-result"
    | "diagnostic-list"
    | "empty-state"
    | "trusted-local-component";
  component: string | null;
  props: JsonObject;
  actions: UiActionV1[];
  permission: string | null;
}

export interface PluginTaskSummaryV1 {
  id: string;
  title: string;
  goal: string;
  status: string;
  projectId: string;
  executorId: string;
  capabilityMode: string;
  profile: "read-only" | "workspace";
  approvalMode: string;
  networkMode: string;
  networkHosts: string[];
  expectedOutputs: string[];
  currentRunId: string | null;
  createdAt: string;
  updatedAt: string;
  nextAction: string | null;
  error: JsonObject | null;
  worktree: null | {
    path: string;
    branch: string;
    baseBranch: string;
    baseSha: string;
    available: boolean;
    dirty: boolean;
    error: string | null;
  };
}

export interface PluginTaskDetailV1 extends PluginTaskSummaryV1 {
  runs: JsonObject[];
  approvals: JsonObject[];
  artifacts: JsonObject[];
  effects: JsonObject[];
  followUps: JsonObject[];
  checkpoints: JsonObject[];
}

export interface HearthTasksServiceV1 {
  listProjects(input?: { availableOnly?: boolean }): Promise<
    Array<{
      id: string;
      name: string;
      path: string;
      kind: "git" | "folder";
      defaultBranch: string;
      available: boolean;
    }>
  >;
  listExecutors(): Promise<
    Array<{
      id: string;
      name: string;
      description: string;
      capabilities: string[];
      supportsResume: boolean;
    }>
  >;
  create(input: Record<string, unknown>): Promise<{
    task: PluginTaskSummaryV1;
    replayed: boolean;
    scheduled: boolean;
  }>;
  list(input?: { status?: string[]; limit?: number }): Promise<PluginTaskSummaryV1[]>;
  get(input: { taskId: string }): Promise<PluginTaskDetailV1>;
  followUp(input: { taskId: string; message: string; clientRequestId: string }): Promise<PluginTaskSummaryV1>;
  cancel(input: { taskId: string; reason?: string; clientRequestId: string }): Promise<PluginTaskSummaryV1>;
}

export interface HearthPluginContext {
  readonly pluginId: string;
  readonly generationId: string;
  readonly config: Readonly<JsonObject>;
  readonly signal: AbortSignal;
  inject<T = unknown>(serviceId: string): T;
  state: {
    get<T extends JsonValue>(key: string, fallback: T): Promise<T>;
    set(key: string, value: JsonValue): Promise<void>;
    delete(key: string): Promise<void>;
    keys(): Promise<string[]>;
  };
  diagnostics: { report(diagnostic: Record<string, unknown>): void };
  logger: {
    debug(message: string, details?: JsonObject): void;
    info(message: string, details?: JsonObject): void;
    warn(message: string, details?: JsonObject): void;
    error(message: string, details?: JsonObject): void;
  };
  tools: { register(contribution: RuntimeToolContributionV1): () => void };
  runTools: { register(contribution: RunToolContributionV1): () => void };
  modes: { register(contribution: ModeContributionV1): () => void };
  prompts: { register(contribution: PromptSectionContributionV1): () => void };
  routes: { register(contribution: RouteContributionV1): () => void };
  ui: { register(contribution: UiContributionV1): () => void };
  workflows: { register(contribution: WorkflowContributionV1): () => void };
}
