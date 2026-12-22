import type { MaintainerConfigV1, ProjectCheckConfigV1, ProjectConfigV1, TaskProfile } from "./contracts.js";
import { MaintainerError } from "./errors.js";
import type { JsonObject } from "./hearth-api.js";
import { isObject, numberValue, stringArray, stringValue } from "./utils.js";

const DEFAULT_BUDGET = { maxTurns: 30, maxToolCalls: 80, maxDurationMs: 1_200_000, maxUsd: 2 } as const;

function checks(value: unknown): ProjectCheckConfigV1[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item, index) => {
    if (!isObject(item)) return [];
    const id = typeof item.id === "string" ? item.id.trim() : "";
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id) || seen.has(id)) {
      throw new MaintainerError("CONFIG_INVALID", `checks[${index}].id 无效或重复`, { index });
    }
    seen.add(id);
    const executable = stringValue(item.executable, `checks[${index}].executable`, 500);
    const args = Array.isArray(item.args) ? item.args.map((arg) => String(arg)).slice(0, 100) : [];
    return [
      {
        id,
        executable,
        args,
        cwd: typeof item.cwd === "string" ? item.cwd.trim() || "." : ".",
        timeoutMs: numberValue(item.timeoutMs, 900_000, 1_000, 3_600_000),
        required: item.required !== false,
        outputLimitBytes: numberValue(item.outputLimitBytes, 2 * 1024 * 1024, 1_024, 16 * 1024 * 1024),
        description: typeof item.description === "string" ? item.description.slice(0, 500) : "",
      },
    ];
  });
}

function project(value: unknown, index: number): ProjectConfigV1 {
  if (!isObject(value)) throw new MaintainerError("CONFIG_INVALID", `projects[${index}] 必须是对象`);
  const projectId = stringValue(value.projectId, `projects[${index}].projectId`, 200);
  const repoRoot = stringValue(value.repoRoot, `projects[${index}].repoRoot`, 2_000);
  const allowedPaths = stringArray(value.allowedPaths, 500);
  if (allowedPaths.length === 0) {
    throw new MaintainerError("CONFIG_INVALID", `projects[${index}].allowedPaths 不能为空`, { projectId });
  }
  const profile = value.defaultProfile === "read-only" ? "read-only" : "workspace";
  return {
    projectId,
    label: typeof value.label === "string" && value.label.trim() ? value.label.trim().slice(0, 200) : projectId,
    repoRoot,
    repository: typeof value.repository === "string" && value.repository.trim() ? value.repository.trim() : null,
    baseBranch: typeof value.baseBranch === "string" && value.baseBranch.trim() ? value.baseBranch.trim() : "main",
    checks: checks(value.checks),
    sourceHosts: stringArray(value.sourceHosts, 100).map((host) => host.toLowerCase()),
    allowedPaths,
    forbiddenPaths: stringArray(value.forbiddenPaths, 500),
    defaultExecutorId:
      typeof value.defaultExecutorId === "string" && value.defaultExecutorId.trim()
        ? value.defaultExecutorId.trim()
        : "native",
    defaultProfile: profile satisfies TaskProfile,
    defaultNetworkHosts: stringArray(value.defaultNetworkHosts, 100).map((host) => host.toLowerCase()),
  };
}

export function parseConfig(raw: Readonly<JsonObject>): MaintainerConfigV1 {
  const projects = Array.isArray(raw.projects) ? raw.projects.map(project) : [];
  const seen = new Set<string>();
  for (const item of projects) {
    if (seen.has(item.projectId)) {
      throw new MaintainerError("CONFIG_INVALID", `项目配置重复：${item.projectId}`, { projectId: item.projectId });
    }
    seen.add(item.projectId);
  }
  const budget = isObject(raw.defaultBudget) ? raw.defaultBudget : {};
  return {
    projects,
    maxEvidenceBytes: numberValue(raw.maxEvidenceBytes, 4 * 1024 * 1024, 1_024, 32 * 1024 * 1024),
    commandOutputLimitBytes: numberValue(raw.commandOutputLimitBytes, 2 * 1024 * 1024, 1_024, 16 * 1024 * 1024),
    defaultBudget: {
      maxTurns: numberValue(budget.maxTurns, DEFAULT_BUDGET.maxTurns, 1, 200),
      maxToolCalls: numberValue(budget.maxToolCalls, DEFAULT_BUDGET.maxToolCalls, 1, 500),
      maxDurationMs: numberValue(budget.maxDurationMs, DEFAULT_BUDGET.maxDurationMs, 10_000, 24 * 60 * 60_000),
      maxUsd: budget.maxUsd === null ? null : numberValue(budget.maxUsd, DEFAULT_BUDGET.maxUsd, 0, 10_000),
    },
  };
}

export function projectConfig(config: MaintainerConfigV1, projectId: string): ProjectConfigV1 {
  const found = config.projects.find((item) => item.projectId === projectId);
  if (!found) {
    throw new MaintainerError("PROJECT_NOT_CONFIGURED", "项目尚未配置维护白名单", { projectId }, 422);
  }
  return found;
}

export function checkConfig(projectConfig: ProjectConfigV1, checkId: string): ProjectCheckConfigV1 {
  const found = projectConfig.checks.find((item) => item.id === checkId);
  if (!found) {
    throw new MaintainerError("CHECK_NOT_ALLOWED", `未登记的检查：${checkId}`, { checkId }, 403);
  }
  return found;
}
