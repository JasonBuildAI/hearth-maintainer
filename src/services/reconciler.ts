import type { EffectReceiptV1, StoredTaskStateV1 } from "../contracts.js";
import { nowIso } from "../utils.js";
import type { GitClient } from "./git-client.js";
import { GitHubClient, repositoryFromRemote } from "./github-client.js";

export async function reconcileEffect(input: {
  kind: EffectReceiptV1["kind"];
  state: StoredTaskStateV1;
  git: GitClient;
  expectedSha?: string | null;
  expectedPrNumber?: number | null;
}): Promise<EffectReceiptV1> {
  const { state, git } = input;
  if (input.kind === "commit") {
    const expected = input.expectedSha ?? state.commit?.sha ?? null;
    if (!expected) {
      return receipt(input.kind, "unknown_requires_user", null, null, { reason: "没有可核对的 commit SHA" });
    }
    const head = (await git.identity()).headSha;
    const found = await git.findCommitByTrailer(state.commit?.idempotencyKey ?? `commit:${state.taskId}`);
    const observed = found ?? (head === expected ? head : null);
    return receipt(input.kind, observed ? "settled_existing" : "not_applied", observed, null, { head });
  }

  if (input.kind === "push") {
    const expected = input.expectedSha ?? state.commit?.sha ?? null;
    if (!expected || !state.commit)
      return receipt(input.kind, "unknown_requires_user", null, null, { reason: "缺少 commit receipt" });
    const remote = "origin";
    const observed = await git.remoteBranchSha(remote, state.commit.branch);
    const status = !observed ? "not_applied" : observed === expected ? "settled_existing" : "conflict";
    return receipt(input.kind, status, observed, state.commit.branch, { remote, expected });
  }

  if (input.kind === "pull_request") {
    const remoteUrl = state.push
      ? ((await git.remotes()).find((item) => item.name === state.push?.remote)?.url ?? null)
      : null;
    const repository = remoteUrl ? repositoryFromRemote(remoteUrl) : null;
    if (!repository || !state.commit || !state.push) {
      return receipt(input.kind, "unknown_requires_user", null, null, { reason: "缺少 repository 或 push receipt" });
    }
    const pullRequests = await new GitHubClient(git.signal).listPullRequests(repository, state.commit.branch);
    const found =
      pullRequests.find((item) => item.state === "OPEN" || item.state === "MERGED" || item.state === "CLOSED") ?? null;
    if (!found) return receipt(input.kind, "not_applied", null, repository, { branch: state.commit.branch });
    const status =
      found.headRefOid === input.expectedSha
        ? "settled_existing"
        : found.state === "MERGED"
          ? "applied_partially"
          : "conflict";
    return receipt(input.kind, status, found.headRefOid, found.url, {
      repository,
      number: found.number,
      state: found.state,
    });
  }

  const remoteUrl = state.push
    ? ((await git.remotes()).find((item) => item.name === state.push?.remote)?.url ?? null)
    : null;
  const repository = remoteUrl ? repositoryFromRemote(remoteUrl) : null;
  const number = input.expectedPrNumber ?? state.pullRequest?.number ?? null;
  if (!repository || !number) {
    return receipt("merge", "unknown_requires_user", null, null, { reason: "缺少 repository 或 PR number" });
  }
  const pr = await new GitHubClient(git.signal).view(repository, String(number));
  if (pr.state === "MERGED") {
    return receipt("merge", "settled_existing", pr.mergeCommit?.oid ?? pr.headRefOid, pr.url, { state: pr.state });
  }
  if (pr.state === "CLOSED") return receipt("merge", "not_applied", pr.headRefOid, pr.url, { state: pr.state });
  if (pr.headRefOid !== (input.expectedSha ?? state.pullRequest?.headSha)) {
    return receipt("merge", "conflict", pr.headRefOid, pr.url, { state: pr.state });
  }
  return receipt("merge", "not_applied", pr.headRefOid, pr.url, { state: pr.state });
}

function receipt(
  kind: EffectReceiptV1["kind"],
  status: EffectReceiptV1["status"],
  observedSha: string | null,
  target: string | null,
  detail: Record<string, unknown>,
): EffectReceiptV1 {
  return {
    idempotencyKey: `reconcile:${kind}:${observedSha ?? target ?? "unknown"}`,
    kind,
    status,
    observedSha,
    target,
    observedAt: nowIso(),
    detail: detail as EffectReceiptV1["detail"],
  };
}
