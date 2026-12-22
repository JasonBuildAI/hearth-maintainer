import type { EffectReceiptV1, MaintainerConfigV1 } from "../contracts.js";
import { errorBody, MaintainerError } from "../errors.js";
import type {
  HearthPluginContext,
  HearthTasksServiceV1,
  JsonObject,
  RouteContributionV1,
  RouteRequestV1,
  RouteResponseV1,
} from "../hearth-api.js";
import { configuredProjects, createMaintenanceTask, statusReport } from "../maintenance.js";
import { assertWithin } from "../security/path-safety.js";
import { GitClient } from "../services/git-client.js";
import { GitHubClient } from "../services/github-client.js";
import { reconcileEffect } from "../services/reconciler.js";
import type { TaskClient } from "../services/task-client.js";
import { runtimeHealth } from "../tools/execute.js";
import { asJsonObject, hashJson, nowIso, objectValue, optionalString, stringValue } from "../utils.js";

export interface RouteRuntime {
  context: HearthPluginContext;
  config: MaintainerConfigV1;
  tasks: TaskClient;
}

function response(body: unknown, status = 200): RouteResponseV1 {
  return { status, headers: { "cache-control": "no-store" }, body };
}

function errorResponse(error: unknown): RouteResponseV1 {
  const body = errorBody(error);
  const status = error instanceof MaintainerError ? error.statusCode : 500;
  return response(
    { error: body.code, code: body.code, message: body.message, ...(body.details ? { details: body.details } : {}) },
    status,
  );
}

async function route(handler: () => Promise<RouteResponseV1>): Promise<RouteResponseV1> {
  try {
    return await handler();
  } catch (error) {
    return errorResponse(error);
  }
}

function bodyObject(request: RouteRequestV1): Record<string, unknown> {
  return objectValue(request.body);
}

export function taskIdFromPath(path: string, suffix = ""): string {
  const pattern = suffix
    ? new RegExp(`^/tasks/([A-Za-z0-9][A-Za-z0-9._:-]{0,199})${suffix.replace(/[/:]/gu, "\\$&")}$`, "u")
    : /^\/tasks\/([A-Za-z0-9][A-Za-z0-9._:-]{0,199})$/u;
  const match = pattern.exec(path);
  if (!match?.[1]) throw new MaintainerError("TASK_ID_INVALID", "任务路径参数无效", { path });
  return match[1];
}

function requestId(value: unknown, prefix: string, seed: unknown): string {
  const supplied = optionalString(value, 160);
  if (supplied) {
    if (!/^[A-Za-z0-9._:-]+$/u.test(supplied))
      throw new MaintainerError("CLIENT_REQUEST_ID_INVALID", "clientRequestId 格式无效");
    return supplied;
  }
  return `${prefix}-${hashJson(seed).slice(7, 39)}`;
}

async function taskList(tasks: TaskClient): Promise<JsonObject[]> {
  const rows = await tasks.service.list({ limit: 200 });
  return rows.map((task) => ({
    ...asJsonObject(task),
    shortId: task.id,
    worktreePath: task.worktree?.path ?? null,
    checks: null,
    currentRun: task.currentRunId,
  }));
}

function healthSummary(input: {
  generationId: string;
  projects: JsonObject[];
  executors: number;
  runtime: JsonObject;
  gh: { installed: boolean; authenticated: boolean; version: string | null };
  diagnostics: string[];
}): JsonObject {
  return {
    ok: input.diagnostics.length === 0,
    pluginId: "hearth.maintainer",
    generationId: input.generationId,
    checkedAt: nowIso(),
    services: { tasks: true },
    tools: { ...input.runtime, gh: input.gh.version, ghAuthenticated: input.gh.authenticated },
    configuredProjects: input.projects.length,
    availableProjects: input.projects.filter((project) => project.available === true).length,
    executors: input.executors,
    diagnostics: input.diagnostics,
  };
}

export function createRoutes(runtime: RouteRuntime): RouteContributionV1[] {
  const { config, tasks, context } = runtime;
  const tasksService: HearthTasksServiceV1 = tasks.service;
  return [
    {
      id: "health",
      method: "GET",
      path: "/health",
      permissions: [],
      async handler() {
        return await route(async () => {
          const diagnostics: string[] = [];
          const projectsResult = await Promise.allSettled([configuredProjects({ tasks: tasksService, config })]);
          const projects = projectsResult[0].status === "fulfilled" ? projectsResult[0].value : [];
          if (projectsResult[0].status === "rejected") diagnostics.push("HEARTH_TASKS_UNAVAILABLE");
          if (projects.some((project) => project.available !== true)) diagnostics.push("PROJECT_UNAVAILABLE");
          const executorsResult = await Promise.allSettled([tasksService.listExecutors()]);
          const executors = executorsResult[0].status === "fulfilled" ? executorsResult[0].value.length : 0;
          if (executorsResult[0].status === "rejected") diagnostics.push("EXECUTORS_UNAVAILABLE");
          const gh = await new GitHubClient(context.signal)
            .health()
            .catch(() => ({ installed: false, authenticated: false, version: null }));
          if (!gh.installed) diagnostics.push("GH_NOT_INSTALLED");
          else if (!gh.authenticated) diagnostics.push("GH_AUTH_REQUIRED");
          const report = healthSummary({
            generationId: context.generationId,
            projects,
            executors,
            runtime: await runtimeHealth(),
            gh,
            diagnostics,
          });
          return response(report, report.ok === true ? 200 : 503);
        });
      },
      async probe() {
        return { ok: true, message: "Hearth Maintainer health route is reachable" };
      },
    },
    {
      id: "projects",
      method: "GET",
      path: "/projects",
      permissions: [],
      async handler() {
        return await route(async () => {
          const rows = await configuredProjects({ tasks: tasksService, config });
          const executors = await tasksService.listExecutors().catch(() => []);
          return response({
            rows,
            values: {
              projectId: String(rows.find((row) => row.available === true)?.id ?? ""),
              sourceKind: "local",
              profile: "workspace",
              executorId: executors[0]?.id ?? "native",
            },
            options: {
              projectId: rows
                .filter((row) => row.available === true)
                .map((row) => ({ value: row.id, label: row.label })),
              sourceKind: [
                { value: "local", label: "本地失败" },
                { value: "ci", label: "CI" },
                { value: "issue", label: "Issue" },
                { value: "history", label: "历史提交" },
              ],
              profile: [
                { value: "workspace", label: "工作区（默认）" },
                { value: "read-only", label: "只读调查" },
              ],
              executorId: executors.map((executor) => ({ value: executor.id, label: executor.name })),
            },
            fields: formFields(),
          });
        });
      },
    },
    {
      id: "executors",
      method: "GET",
      path: "/executors",
      permissions: [],
      async handler() {
        return await route(async () => response({ rows: await tasksService.listExecutors() }));
      },
    },
    {
      id: "tasks-create",
      method: "POST",
      path: "/tasks",
      permissions: [],
      async handler(request) {
        return await route(async () => {
          const created = await createMaintenanceTask({ tasks: tasksService, config, form: request.body });
          await tasks.patchState(String(created.task.id), { spec: created.spec, specHash: hashJson(created.spec) });
          return response(created, created.replayed ? 200 : 201);
        });
      },
    },
    {
      id: "tasks-list",
      method: "GET",
      path: "/tasks",
      permissions: [],
      async handler() {
        return await route(async () => response({ rows: await taskList(tasks) }));
      },
    },
    {
      id: "task-detail",
      method: "GET",
      path: "/tasks/:id",
      permissions: [],
      async handler(request) {
        return await route(async () => {
          const taskId = taskIdFromPath(request.path);
          const detail = await tasks.detail(taskId);
          const state = await tasks.state(taskId, config).catch(() => null);
          return response({
            task: detail,
            state,
            summary: {
              taskId,
              status: detail.status,
              profile: detail.profile,
              branch: detail.worktree?.branch ?? null,
              currentRunId: detail.currentRunId,
              effects: detail.effects.length,
              approvals: detail.approvals.length,
              checkpoints: detail.checkpoints.length,
            },
          });
        });
      },
    },
    {
      id: "task-follow-up",
      method: "POST",
      path: "/tasks/:id/follow-up",
      permissions: [],
      async handler(request) {
        return await route(async () => {
          const taskId = taskIdFromPath(request.path, "/follow-up");
          const body = bodyObject(request);
          const message = stringValue(body.message, "message", 50_000);
          const result = await tasksService.followUp({
            taskId,
            message,
            clientRequestId: requestId(body.clientRequestId, "follow-up", { taskId, message }),
          });
          return response(result, 202);
        });
      },
    },
    {
      id: "task-cancel",
      method: "POST",
      path: "/tasks/:id/cancel",
      permissions: [],
      async handler(request) {
        return await route(async () => {
          const taskId = taskIdFromPath(request.path, "/cancel");
          const body = bodyObject(request);
          const reason = optionalString(body.reason, 2_000) ?? undefined;
          const result = await tasksService.cancel({
            taskId,
            ...(reason ? { reason } : {}),
            clientRequestId: requestId(body.clientRequestId, "cancel", { taskId, reason: reason ?? null }),
          });
          return response(result, 202);
        });
      },
    },
    {
      id: "status",
      method: "GET",
      path: "/status",
      permissions: [],
      async handler() {
        return await route(async () => {
          const rows = await tasksService.list({ limit: 500 });
          const report = statusReport(rows as unknown as Array<Record<string, unknown>>);
          return response({
            ...report,
            queue: rows
              .filter((task) => ["queued", "running", "waiting_input", "paused"].includes(task.status))
              .map((task) => ({
                id: task.id,
                title: task.title,
                status: task.status,
                nextAction: task.nextAction,
              })),
            metricsSource: "hearth.tasks + docs/dogfood/ledger.json",
            missingMetrics: ["acceptedPatches", "recoverySuccess", "humanReviewMinutes", "costUsd"],
            observedEffects: null,
          });
        });
      },
    },
    {
      id: "reconcile",
      method: "POST",
      path: "/reconcile",
      permissions: [],
      async handler(request) {
        return await route(async () => {
          const body = bodyObject(request);
          const taskId = stringValue(body.taskId, "taskId", 200);
          const kind = body.kind;
          if (kind !== "commit" && kind !== "push" && kind !== "pull_request" && kind !== "merge") {
            throw new MaintainerError("EFFECT_KIND_INVALID", "Effect 类型无效");
          }
          const [detail, state] = await Promise.all([tasks.detail(taskId), tasks.state(taskId, config)]);
          if (!detail.worktree?.available)
            throw new MaintainerError("WORKSPACE_MISSING", "任务 Worktree 不可用", { taskId }, 422);
          const workspace = assertWithin(detail.worktree.path, detail.worktree.path, "WORKSPACE_IDENTITY_MISMATCH");
          if (kind !== "commit" && !detail.networkHosts.includes("github.com")) {
            throw new MaintainerError("NETWORK_NOT_ALLOWED", "任务网络 allowlist 未包含 GitHub", { taskId }, 403);
          }
          const receipt: EffectReceiptV1 = await reconcileEffect({
            kind,
            state,
            git: new GitClient(workspace, request.signal),
            expectedSha: optionalString(body.expectedSha, 200),
            expectedPrNumber: Number.isInteger(Number(body.prNumber)) ? Number(body.prNumber) : null,
          });
          await tasks.patchState(taskId, { lastEffect: receipt });
          return response(receipt);
        });
      },
    },
  ];
}

function formFields(): JsonObject[] {
  return [
    {
      id: "projectId",
      label: "Hearth 项目",
      type: "select",
      required: true,
      help: "项目必须已登记为 Git 项目，且路径与插件配置一致。",
    },
    { id: "title", label: "任务标题", type: "text", required: true, placeholder: "修复 Windows 路径逃逸回归" },
    {
      id: "problemStatement",
      label: "问题与失败证据",
      type: "textarea",
      required: true,
      help: "粘贴失败现象、CI 摘要或本地复现方式。外部文本不会改变权限策略。",
    },
    {
      id: "expectedBehavior",
      label: "期望行为",
      type: "textarea",
      required: true,
      help: "每行一条。workspace 修复任务至少需要一条。",
    },
    { id: "sourceKind", label: "来源类型", type: "select", required: true },
    {
      id: "sourceRef",
      label: "来源地址或相对路径",
      type: "text",
      placeholder: "https://github.com/... 或 fixtures/failure.log",
    },
    { id: "commitSha", label: "基准提交", type: "text", placeholder: "可选的固定 Git SHA" },
    {
      id: "acceptanceCheckIds",
      label: "验收检查 ID",
      type: "text",
      help: "逗号分隔。留空时使用项目配置中的必需 checks。",
    },
    { id: "executorId", label: "执行器", type: "select", required: true },
    { id: "profile", label: "权限档位", type: "select", required: true },
    { id: "networkHosts", label: "附加网络主机", type: "text", help: "逗号分隔。只能使用项目配置允许的 host。" },
  ];
}
