import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { MaintainerConfigV1 } from "../contracts.js";
import { MaintainerError } from "../errors.js";
import type { JsonObject, ToolCallContextV1 } from "../hearth-api.js";
import { safeOutput } from "../security/output.js";
import { assertWithin } from "../security/path-safety.js";
import { EvidenceStore } from "../services/evidence.js";
import { GitClient } from "../services/git-client.js";
import type { TaskClient } from "../services/task-client.js";
import { isObject, objectValue, optionalString } from "../utils.js";
import { requireNetwork, taskAuthority } from "./authority.js";

export async function inspectRepo(
  context: ToolCallContextV1,
  config: MaintainerConfigV1,
  tasks: TaskClient,
): Promise<JsonObject> {
  const authority = await taskAuthority({ context, config, tasks });
  const git = new GitClient(authority.workspaceRoot, context.signal);
  const inspection = await git.inspect({
    expectedBranch: authority.task.worktree?.branch ?? null,
    baseBranch: authority.project.baseBranch,
    allowedPaths: authority.state.spec.allowedPaths,
    forbiddenPaths: authority.state.spec.forbiddenPaths,
  });
  const evidence = new EvidenceStore({
    outDir: context.outDir,
    taskId: authority.task.id,
    runId: context.runId,
    maxBytes: config.maxEvidenceBytes,
  });
  await evidence.record({
    kind: "diagnostic",
    title: "Repository inspection",
    content: `${JSON.stringify(inspection, null, 2)}\n`,
    summary: `${inspection.branch}@${inspection.headSha.slice(0, 12)} dirty=${inspection.dirty}`,
    metadata: { changedPaths: inspection.changedPaths, patchDigest: inspection.patchDigest },
  });
  return inspection as unknown as JsonObject;
}

export async function readFailure(
  context: ToolCallContextV1,
  config: MaintainerConfigV1,
  tasks: TaskClient,
  rawInput: unknown,
): Promise<JsonObject> {
  const authority = await taskAuthority({ context, config, tasks });
  const input = objectValue(rawInput);
  const maxBytes = Math.min(config.maxEvidenceBytes, typeof input.maxBytes === "number" ? input.maxBytes : 1024 * 1024);
  const artifactPath = optionalString(input.artifactPath, 4_000);
  let content: string;
  let sourceRef: string;
  if (artifactPath) {
    const candidate = resolve(authority.workspaceRoot, artifactPath);
    assertWithin(authority.workspaceRoot, candidate, "EVIDENCE_PATH_ESCAPE");
    const stats = statSync(candidate);
    if (!stats.isFile())
      throw new MaintainerError("FAILURE_SOURCE_NOT_FILE", "失败证据路径不是文件", { artifactPath }, 422);
    if (stats.size > maxBytes * 4)
      throw new MaintainerError("FAILURE_SOURCE_TOO_LARGE", "失败证据文件过大", { size: stats.size }, 413);
    content = safeOutput(readFileSync(candidate, "utf8"), maxBytes);
    sourceRef = `file:${artifactPath}`;
  } else {
    const ref = authority.state.spec.source.ref;
    if (!ref) throw new MaintainerError("FAILURE_SOURCE_REQUIRED", "任务没有失败来源", {}, 422);
    sourceRef = ref;
    if (/^https:\/\//iu.test(ref)) {
      const host = new URL(ref).hostname;
      requireNetwork(authority, host);
      const timeout = AbortSignal.timeout(20_000);
      const combined = AbortSignal.any([context.signal, timeout]);
      const response = await fetch(ref, {
        signal: combined,
        headers: { accept: "text/plain, application/json, text/html" },
      });
      if (!response.ok)
        throw new MaintainerError("FAILURE_FETCH_FAILED", "读取失败来源返回错误状态", { status: response.status }, 422);
      content = safeOutput(await response.text(), maxBytes);
    } else {
      const candidate = resolve(authority.workspaceRoot, ref);
      assertWithin(authority.workspaceRoot, candidate, "EVIDENCE_PATH_ESCAPE");
      content = safeOutput(readFileSync(candidate, "utf8"), maxBytes);
    }
  }
  const evidence = new EvidenceStore({
    outDir: context.outDir,
    taskId: authority.task.id,
    runId: context.runId,
    maxBytes: config.maxEvidenceBytes,
  });
  const entry = await evidence.record({
    kind: "failure",
    title: "Failure evidence",
    content,
    summary: content.slice(0, 500),
    metadata: { sourceRef },
  });
  return { sourceRef, content, evidence: entry as unknown as JsonObject };
}

export async function recordEvidence(
  context: ToolCallContextV1,
  config: MaintainerConfigV1,
  tasks: TaskClient,
  rawInput: unknown,
): Promise<JsonObject> {
  const input = objectValue(rawInput);
  if (
    !input.kind ||
    typeof input.kind !== "string" ||
    !["failure", "plan", "diff", "approval", "effect", "result", "diagnostic"].includes(input.kind)
  ) {
    throw new MaintainerError("EVIDENCE_KIND_INVALID", "证据类型无效");
  }
  const authority = await taskAuthority({ context, config, tasks });
  const store = new EvidenceStore({
    outDir: context.outDir,
    taskId: authority.task.id,
    runId: context.runId,
    maxBytes: config.maxEvidenceBytes,
  });
  const entry = await store.record({
    kind: input.kind as "failure" | "plan" | "diff" | "approval" | "effect" | "result" | "diagnostic",
    title: typeof input.title === "string" ? input.title : "Evidence",
    content: typeof input.content === "string" ? input.content : JSON.stringify(input.content ?? null, null, 2),
    ...(typeof input.summary === "string" ? { summary: input.summary } : {}),
  });
  return entry as unknown as JsonObject;
}

export function latestCheck(
  entries: Array<{ kind: string; metadata: unknown; createdAt?: string }>,
  checkId: string,
): { passed: boolean } | null {
  const matches = entries
    .filter((entry) => entry.kind === "check" && isObject(entry.metadata) && entry.metadata.checkId === checkId)
    .sort((left, right) => String(right.createdAt ?? "").localeCompare(String(left.createdAt ?? "")));
  const latest = matches[0];
  return latest && isObject(latest.metadata) ? { passed: latest.metadata.exitCode === 0 } : null;
}
