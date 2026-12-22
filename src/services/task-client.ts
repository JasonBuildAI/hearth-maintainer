import { projectConfig } from "../config.js";
import type { MaintainerConfigV1, MaintenanceRunSpecV1, StoredTaskStateV1 } from "../contracts.js";
import { MaintainerError } from "../errors.js";
import type { HearthPluginContext, HearthTasksServiceV1, JsonValue, PluginTaskDetailV1 } from "../hearth-api.js";
import { asJsonObject, hashJson, isObject } from "../utils.js";

const SPEC_START = "<!-- hearth-maintainer-spec:";
const SPEC_END = ":hearth-maintainer-spec -->";

export class TaskClient {
  readonly service: HearthTasksServiceV1;

  constructor(private readonly context: HearthPluginContext) {
    this.service = context.inject<HearthTasksServiceV1>("hearth.tasks");
  }

  async detail(taskId: string): Promise<PluginTaskDetailV1> {
    return await this.service.get({ taskId });
  }

  async spec(taskId: string): Promise<MaintenanceRunSpecV1> {
    const cached = await this.context.state.get<JsonValue>(`task:${taskId}:state`, null);
    if (isObject(cached) && isObject(cached.spec)) return cached.spec as unknown as MaintenanceRunSpecV1;
    const detail = await this.detail(taskId);
    const spec = parseRunSpec(detail.goal);
    if (!spec) throw new MaintainerError("TASK_SPEC_MISSING", "任务不包含可恢复的维护规格", { taskId }, 422);
    return spec;
  }

  async state(taskId: string, config?: MaintainerConfigV1): Promise<StoredTaskStateV1> {
    const stored = await this.context.state.get<JsonValue>(`task:${taskId}:state`, null);
    if (isObject(stored) && stored.taskId === taskId && isObject(stored.spec))
      return stored as unknown as StoredTaskStateV1;
    const detail = await this.detail(taskId);
    const spec = parseRunSpec(detail.goal);
    if (!spec) throw new MaintainerError("TASK_SPEC_MISSING", "任务不包含可恢复的维护规格", { taskId }, 422);
    if (config) projectConfig(config, spec.projectId);
    const now = new Date().toISOString();
    const state: StoredTaskStateV1 = {
      taskId,
      spec,
      specHash: hashJson(spec),
      createdAt: now,
      updatedAt: now,
      commit: null,
      push: null,
      pullRequest: null,
      lastEffect: null,
    };
    await this.save(state);
    return state;
  }

  async save(state: StoredTaskStateV1): Promise<void> {
    state.updatedAt = new Date().toISOString();
    await this.context.state.set(`task:${state.taskId}:state`, asJsonObject(state));
  }

  async patchState(taskId: string, patch: Partial<StoredTaskStateV1>): Promise<StoredTaskStateV1> {
    const state = await this.state(taskId);
    Object.assign(state, patch, { updatedAt: new Date().toISOString() });
    await this.save(state);
    return state;
  }
}

export function embedRunSpec(goal: string, spec: Omit<MaintenanceRunSpecV1, "schemaVersion">): string {
  const encoded = JSON.stringify({ ...spec, schemaVersion: 1 });
  return `${goal.trim()}\n\n${SPEC_START}${Buffer.from(encoded, "utf8").toString("base64url")}${SPEC_END}`;
}

export function parseRunSpec(goal: string): MaintenanceRunSpecV1 | null {
  const start = goal.lastIndexOf(SPEC_START);
  const end = goal.lastIndexOf(SPEC_END);
  if (start < 0 || end <= start) return null;
  try {
    const encoded = goal.slice(start + SPEC_START.length, end);
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as unknown;
    if (!isObject(parsed) || parsed.schemaVersion !== 1 || typeof parsed.projectId !== "string") return null;
    return parsed as unknown as MaintenanceRunSpecV1;
  } catch {
    return null;
  }
}
