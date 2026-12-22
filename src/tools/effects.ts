import type {
  CommitReceiptV1,
  EffectReceiptV1,
  MaintainerConfigV1,
  PullRequestReceiptV1,
  PushReceiptV1,
} from "../contracts.js";
import { MaintainerError } from "../errors.js";
import type { JsonObject, ToolCallContextV1 } from "../hearth-api.js";
import { EvidenceStore } from "../services/evidence.js";
import { GitClient } from "../services/git-client.js";
import { GitHubClient, repositoryFromRemote } from "../services/github-client.js";
import { reconcileEffect } from "../services/reconciler.js";
import type { TaskClient } from "../services/task-client.js";
import { hashJson, nowIso, objectValue, optionalString, stringValue } from "../utils.js";
import { requireBuildMode, requireNetwork, taskAuthority } from "./authority.js";
import { latestCheck } from "./inspect.js";

export async function commitChanges(input: {
  context: ToolCallContextV1;
  config: MaintainerConfigV1;
  tasks: TaskClient;
  rawInput: unknown;
}): Promise<JsonObject> {
  requireBuildMode(input.context);
  const authority = await taskAuthority({ context: input.context, config: input.config, tasks: input.tasks });
  if (authority.state.spec.profile === "read-only") {
    throw new MaintainerError("READ_ONLY_VIOLATION", "只读任务不能提交", {}, 403);
  }
  const args = objectValue(input.rawInput);
  const message = stringValue(args.message, "message", 200).replace(/[\r\n]+/gu, " ");
  const git = new GitClient(authority.workspaceRoot, input.context.signal);
  const inspection = await git.inspect({
    expectedBranch: authority.task.worktree?.branch ?? null,
    baseBranch: authority.project.baseBranch,
    allowedPaths: authority.state.spec.allowedPaths,
    forbiddenPaths: authority.state.spec.forbiddenPaths,
  });
  if (!inspection.dirty) throw new MaintainerError("PATCH_EMPTY", "没有可提交的变更", {}, 422);
  const evidence = new EvidenceStore({
    outDir: input.context.outDir,
    taskId: authority.task.id,
    runId: input.context.runId,
    maxBytes: input.config.maxEvidenceBytes,
  });
  const required = authority.state.spec.acceptanceChecks.filter((check) => check.required);
  const failed = required.filter((check) => latestCheck(evidence.list(), check.id)?.passed !== true);
  const riskReason = optionalString(args.acceptRiskReason, 2_000);
  if (failed.length > 0 && !riskReason) {
    throw new MaintainerError(
      "EVIDENCE_INCOMPLETE",
      "required checks 尚未全部通过",
      {
        pending: failed.map((check) => check.id),
      },
      409,
    );
  }
  const idempotencyKey = `commit:${authority.task.id}:${inspection.baseSha ?? "unknown"}:${inspection.patchDigest}:${hashJson(message)}`;
  if (authority.state.commit?.idempotencyKey === idempotencyKey) {
    return authority.state.commit as unknown as JsonObject;
  }
  const existing = await git.findCommitByTrailer(idempotencyKey);
  const sha = existing ?? (await commitWithRecovery(git, idempotencyKey, message, inspection.changedPaths));
  const receipt: CommitReceiptV1 = {
    sha,
    branch: inspection.branch,
    message,
    patchDigest: inspection.patchDigest,
    paths: inspection.changedPaths,
    idempotencyKey,
    createdAt: nowIso(),
  };
  await input.tasks.patchState(authority.task.id, { commit: receipt });
  await evidence.record({
    kind: "effect",
    title: "Commit",
    content: `${JSON.stringify(receipt, null, 2)}\n`,
    summary: `${sha.slice(0, 12)} on ${receipt.branch}`,
    metadata: { ...receipt, riskReason: riskReason ?? null, pendingRequiredChecks: failed.map((check) => check.id) },
  });
  return receipt as unknown as JsonObject;
}

async function commitWithRecovery(git: GitClient, key: string, message: string, paths: string[]): Promise<string> {
  await git.stage(paths);
  try {
    return await git.commit(message, [
      `Hearth-Task: ${key.split(":")[1] ?? "unknown"}`,
      `Hearth-Idempotency-Key: ${key}`,
    ]);
  } catch (error) {
    const existing = await git.findCommitByTrailer(key);
    if (existing) return existing;
    throw error;
  }
}

export async function pushBranch(input: {
  context: ToolCallContextV1;
  config: MaintainerConfigV1;
  tasks: TaskClient;
}): Promise<JsonObject> {
  requireBuildMode(input.context);
  const authority = await taskAuthority({ context: input.context, config: input.config, tasks: input.tasks });
  if (!authority.state.commit) throw new MaintainerError("COMMIT_REQUIRED", "Push 前必须先完成 Commit", {}, 409);
  if (authority.state.push?.sha === authority.state.commit.sha) return authority.state.push as unknown as JsonObject;
  requireNetwork(authority, "github.com");
  const git = new GitClient(authority.workspaceRoot, input.context.signal);
  const identity = await git.identity();
  if (identity.headSha !== authority.state.commit.sha) {
    throw new MaintainerError(
      "HEAD_MISMATCH",
      "当前 HEAD 与 commit receipt 不一致",
      {
        expected: authority.state.commit.sha,
        actual: identity.headSha,
      },
      409,
    );
  }
  const remote = (await git.remotes()).find((item) => item.name === "origin");
  if (!remote) throw new MaintainerError("GIT_REMOTE_REQUIRED", "缺少 origin remote", {}, 422);
  const repository = repositoryFromRemote(remote.url);
  if (
    !repository ||
    (authority.project.repository && repository.toLowerCase() !== authority.project.repository.toLowerCase())
  ) {
    throw new MaintainerError(
      "GIT_REPOSITORY_MISMATCH",
      "origin 与项目配置的 GitHub repository 不一致",
      { repository },
      409,
    );
  }
  const idempotencyKey = `push:${authority.task.id}:${authority.state.commit.branch}:${authority.state.commit.sha}`;
  const current = await git.remoteBranchSha("origin", authority.state.commit.branch);
  const evidence = new EvidenceStore({
    outDir: input.context.outDir,
    taskId: authority.task.id,
    runId: input.context.runId,
    maxBytes: input.config.maxEvidenceBytes,
  });
  if (current === authority.state.commit.sha) {
    const receipt: PushReceiptV1 = {
      remote: "origin",
      branch: authority.state.commit.branch,
      sha: authority.state.commit.sha,
      idempotencyKey,
      createdAt: nowIso(),
    };
    await input.tasks.patchState(authority.task.id, { push: receipt });
    return { ...receipt, reconciled: true } as unknown as JsonObject;
  }
  if (current) {
    throw new MaintainerError(
      "REMOTE_BRANCH_CONFLICT",
      "远端 branch 已指向另一个 SHA",
      { current, expected: authority.state.commit.sha },
      409,
    );
  }
  const result = await git.push("origin", authority.state.commit.branch);
  if (result.exitCode !== 0 || result.timedOut || result.aborted) {
    const observed = await git.remoteBranchSha("origin", authority.state.commit.branch);
    if (observed !== authority.state.commit.sha) {
      await input.tasks.patchState(authority.task.id, {
        lastEffect: effectReceipt(
          "push",
          observed ? "conflict" : "unknown_requires_user",
          observed,
          authority.state.commit.branch,
          {
            stderr: result.stderr.slice(0, 2_000),
          },
        ),
      });
      throw new MaintainerError("PUSH_EFFECT_UNKNOWN", "Push 结果未知，必须先 Reconcile", { observed }, 409);
    }
  }
  const receipt: PushReceiptV1 = {
    remote: "origin",
    branch: authority.state.commit.branch,
    sha: authority.state.commit.sha,
    idempotencyKey,
    createdAt: nowIso(),
  };
  await input.tasks.patchState(authority.task.id, { push: receipt, lastEffect: null });
  await evidence.record({
    kind: "effect",
    title: "Push",
    content: `${JSON.stringify({ receipt, result }, null, 2)}\n`,
    summary: `${receipt.remote}/${receipt.branch}@${receipt.sha.slice(0, 12)}`,
    metadata: receipt as unknown as JsonObject,
  });
  return receipt as unknown as JsonObject;
}

export async function openPullRequest(input: {
  context: ToolCallContextV1;
  config: MaintainerConfigV1;
  tasks: TaskClient;
  rawInput: unknown;
}): Promise<JsonObject> {
  requireBuildMode(input.context);
  const authority = await taskAuthority({ context: input.context, config: input.config, tasks: input.tasks });
  if (!authority.state.commit || !authority.state.push)
    throw new MaintainerError("PUSH_REQUIRED", "创建 PR 前必须完成 Push", {}, 409);
  if (authority.state.pullRequest?.headSha === authority.state.commit.sha)
    return authority.state.pullRequest as unknown as JsonObject;
  requireNetwork(authority, "github.com");
  requireNetwork(authority, "api.github.com");
  const args = objectValue(input.rawInput);
  const title = stringValue(args.title, "title", 240);
  const body = stringValue(args.body, "body", 100_000);
  const baseBranch = typeof args.baseBranch === "string" ? args.baseBranch.trim() : authority.project.baseBranch;
  const git = new GitClient(authority.workspaceRoot, input.context.signal);
  const remote = (await git.remotes()).find((item) => item.name === authority.state.push?.remote);
  const repository = remote ? repositoryFromRemote(remote.url) : null;
  if (
    !repository ||
    (authority.project.repository && repository.toLowerCase() !== authority.project.repository.toLowerCase())
  ) {
    throw new MaintainerError("GIT_REPOSITORY_MISMATCH", "无法从 origin 确认 GitHub repository", { repository }, 409);
  }
  const health = await new GitHubClient(input.context.signal).health();
  if (!health.authenticated) throw new MaintainerError("GH_AUTH_REQUIRED", "GitHub CLI 未完成认证", {}, 428);
  const idempotencyKey = `pr:${repository}:${authority.state.commit.branch}:${authority.state.commit.sha}:${baseBranch}`;
  const result = await new GitHubClient(input.context.signal).createOrUpdatePullRequest({
    repository,
    branch: authority.state.commit.branch,
    baseBranch,
    headSha: authority.state.commit.sha,
    title,
    body,
  });
  const receipt: PullRequestReceiptV1 = {
    repository,
    number: result.pullRequest.number,
    url: result.pullRequest.url,
    headSha: result.pullRequest.headRefOid,
    baseBranch: result.pullRequest.baseRefName,
    idempotencyKey,
    createdAt: nowIso(),
  };
  await input.tasks.patchState(authority.task.id, { pullRequest: receipt, lastEffect: null });
  const evidence = new EvidenceStore({
    outDir: input.context.outDir,
    taskId: authority.task.id,
    runId: input.context.runId,
    maxBytes: input.config.maxEvidenceBytes,
  });
  await evidence.record({
    kind: "effect",
    title: "Pull request",
    content: `${JSON.stringify({ action: result.action, receipt }, null, 2)}\n`,
    summary: `${result.action} ${receipt.repository}#${receipt.number}`,
    metadata: receipt as unknown as JsonObject,
  });
  return { ...receipt, action: result.action } as unknown as JsonObject;
}

export async function mergePullRequest(input: {
  context: ToolCallContextV1;
  config: MaintainerConfigV1;
  tasks: TaskClient;
  rawInput: unknown;
}): Promise<JsonObject> {
  requireBuildMode(input.context);
  const authority = await taskAuthority({ context: input.context, config: input.config, tasks: input.tasks });
  if (!authority.state.pullRequest)
    throw new MaintainerError("PR_REQUIRED", "Merge 前必须存在 Pull Request receipt", {}, 409);
  requireNetwork(authority, "github.com");
  requireNetwork(authority, "api.github.com");
  const requested = Number(objectValue(input.rawInput).prNumber);
  if (requested !== authority.state.pullRequest.number) {
    throw new MaintainerError(
      "PR_NUMBER_MISMATCH",
      "Merge 只允许当前任务的 PR",
      { expected: authority.state.pullRequest.number },
      409,
    );
  }
  const github = new GitHubClient(input.context.signal);
  const result = await github.merge({
    repository: authority.state.pullRequest.repository,
    number: requested,
    expectedHeadSha: authority.state.pullRequest.headSha,
  });
  if (result.exitCode !== 0 || result.timedOut || result.aborted) {
    const observed = await github.view(authority.state.pullRequest.repository, String(requested));
    if (observed.state !== "MERGED") {
      await input.tasks.patchState(authority.task.id, {
        lastEffect: effectReceipt("merge", "unknown_requires_user", observed.headRefOid, observed.url, {
          state: observed.state,
        }),
      });
      throw new MaintainerError("MERGE_EFFECT_UNKNOWN", "Merge 结果未知，必须先 Reconcile", {}, 409);
    }
  }
  const observed = await github.view(authority.state.pullRequest.repository, String(requested));
  const effect = effectReceipt(
    "merge",
    "settled_existing",
    observed.mergeCommit?.oid ?? observed.headRefOid,
    observed.url,
    {
      state: observed.state,
    },
  );
  await input.tasks.patchState(authority.task.id, { lastEffect: effect });
  const evidence = new EvidenceStore({
    outDir: input.context.outDir,
    taskId: authority.task.id,
    runId: input.context.runId,
    maxBytes: input.config.maxEvidenceBytes,
  });
  await evidence.record({
    kind: "effect",
    title: "Merge pull request",
    content: `${JSON.stringify({ effect, observed }, null, 2)}\n`,
    summary: `${observed.url} ${observed.state}`,
    metadata: effect as unknown as JsonObject,
  });
  return effect as unknown as JsonObject;
}

export async function reconcileTool(input: {
  context: ToolCallContextV1;
  config: MaintainerConfigV1;
  tasks: TaskClient;
  rawInput: unknown;
}): Promise<JsonObject> {
  const authority = await taskAuthority({ context: input.context, config: input.config, tasks: input.tasks });
  const args = objectValue(input.rawInput);
  const kind = args.kind;
  if (kind !== "commit" && kind !== "push" && kind !== "pull_request" && kind !== "merge") {
    throw new MaintainerError("EFFECT_KIND_INVALID", "Effect 类型无效");
  }
  if (kind === "push" || kind === "pull_request" || kind === "merge") {
    requireNetwork(authority, "github.com");
  }
  const receipt = await reconcileEffect({
    kind,
    state: authority.state,
    git: new GitClient(authority.workspaceRoot, input.context.signal),
    expectedSha: optionalString(args.expectedSha, 200),
    expectedPrNumber: Number.isInteger(Number(args.prNumber)) ? Number(args.prNumber) : null,
  });
  await input.tasks.patchState(authority.task.id, { lastEffect: receipt });
  const evidence = new EvidenceStore({
    outDir: input.context.outDir,
    taskId: authority.task.id,
    runId: input.context.runId,
    maxBytes: input.config.maxEvidenceBytes,
  });
  await evidence.record({
    kind: "effect",
    title: `Reconcile ${kind}`,
    content: `${JSON.stringify(receipt, null, 2)}\n`,
    summary: `${kind}: ${receipt.status}`,
    metadata: receipt as unknown as JsonObject,
  });
  return receipt as unknown as JsonObject;
}

function effectReceipt(
  kind: EffectReceiptV1["kind"],
  status: EffectReceiptV1["status"],
  observedSha: string | null,
  target: string | null,
  detail: Record<string, unknown>,
): EffectReceiptV1 {
  return {
    idempotencyKey: `effect:${kind}:${observedSha ?? target ?? "unknown"}`,
    kind,
    status,
    observedSha,
    target,
    observedAt: nowIso(),
    detail: detail as EffectReceiptV1["detail"],
  };
}
