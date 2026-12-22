import { projectConfig } from "../config.js";
import type { MaintainerConfigV1, ProjectConfigV1, StoredTaskStateV1 } from "../contracts.js";
import { MaintainerError } from "../errors.js";
import type { HearthTasksServiceV1, PluginTaskDetailV1, ToolCallContextV1 } from "../hearth-api.js";
import { assertWithin, canonicalPath } from "../security/path-safety.js";
import type { TaskClient } from "../services/task-client.js";

export interface TaskAuthority {
  task: PluginTaskDetailV1;
  state: StoredTaskStateV1;
  project: ProjectConfigV1;
  workspaceRoot: string;
}

export async function taskAuthority(input: {
  context: ToolCallContextV1;
  config: MaintainerConfigV1;
  tasks: TaskClient;
}): Promise<TaskAuthority> {
  if (!input.context.taskId)
    throw new MaintainerError("TASK_CONTEXT_REQUIRED", "维护工具必须运行在 Hearth Task 内", {}, 422);
  if (input.context.fullAccess || input.context.permissions.fullAccess) {
    throw new MaintainerError("FULL_ACCESS_REJECTED", "维护插件拒绝 fullAccess 运行上下文", {}, 403);
  }
  const task = await input.tasks.detail(input.context.taskId);
  const state = await input.tasks.state(input.context.taskId, input.config);
  const project = projectConfig(input.config, task.projectId);
  if (!task.worktree)
    throw new MaintainerError("WORKSPACE_MISSING", "任务缺少 Worktree 记录", { taskId: task.id }, 422);
  const expected = canonicalPath(task.worktree.path);
  const actual = canonicalPath(input.context.workspaceRoot);
  assertWithin(expected, actual, "WORKSPACE_IDENTITY_MISMATCH");
  assertWithin(actual, expected, "WORKSPACE_IDENTITY_MISMATCH");
  if (task.profile === "read-only" && input.context.permissions.writeRoots.length > 0) {
    throw new MaintainerError("READ_ONLY_VIOLATION", "只读任务获得了写权限", {}, 403);
  }
  return { task, state, project, workspaceRoot: actual };
}

export function requireNetwork(authority: TaskAuthority, hostname: string): void {
  const host = hostname.toLowerCase();
  if (!authority.task.networkHosts.map((item) => item.toLowerCase()).includes(host)) {
    throw new MaintainerError("NETWORK_NOT_ALLOWED", "任务网络 allowlist 未包含主机", { host }, 403);
  }
}

export function requireBuildMode(context: ToolCallContextV1): void {
  if (context.mode !== "build") {
    throw new MaintainerError("PLAN_MODE_READ_ONLY", "planning 模式禁止写操作或外部副作用", {}, 403);
  }
}

export function taskService(context: ToolCallContextV1): HearthTasksServiceV1 {
  return context as unknown as HearthTasksServiceV1;
}
