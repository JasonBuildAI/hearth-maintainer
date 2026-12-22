import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MaintainerError } from "../errors.js";
import { redactSecrets } from "../security/redaction.js";
import { asJsonValue, isObject, sha256 } from "../utils.js";
import { type CommandResult, runCommand } from "./command-runner.js";

export interface PullRequestView {
  number: number;
  url: string;
  state: string;
  headRefOid: string;
  baseRefName: string;
  mergeable: string;
  statusCheckRollup: unknown[];
  mergedAt: string | null;
  mergeCommit: { oid?: string } | null;
}

export class GitHubClient {
  constructor(private readonly signal?: AbortSignal) {}

  async run(args: string[], timeoutMs = 120_000): Promise<CommandResult> {
    return await runCommand("gh", args, {
      cwd: process.cwd(),
      timeoutMs,
      outputLimitBytes: 2 * 1024 * 1024,
      ...(this.signal ? { signal: this.signal } : {}),
    });
  }

  async health(): Promise<{ installed: boolean; authenticated: boolean; version: string | null }> {
    const version = await this.run(["--version"], 15_000);
    if (version.exitCode !== 0) return { installed: false, authenticated: false, version: null };
    const auth = await this.run(["auth", "status", "--hostname", "github.com"], 30_000);
    return {
      installed: true,
      authenticated: auth.exitCode === 0,
      version: (version.stdout.trim().split(/\r?\n/u)[0] ?? "").slice(0, 200),
    };
  }

  async listPullRequests(repository: string, branch: string): Promise<PullRequestView[]> {
    const result = await this.run(
      [
        "pr",
        "list",
        "--repo",
        repository,
        "--head",
        branch,
        "--state",
        "all",
        "--limit",
        "20",
        "--json",
        "number,url,state,headRefOid,baseRefName,mergeable,statusCheckRollup,mergedAt,mergeCommit",
      ],
      120_000,
    );
    if (result.exitCode !== 0) {
      throw new MaintainerError(
        "GH_PR_READ_FAILED",
        "无法读取 Pull Request",
        { stderr: result.stderr.slice(0, 2_000) },
        422,
      );
    }
    try {
      const parsed = JSON.parse(result.stdout) as unknown;
      return Array.isArray(parsed) ? (parsed.filter(isObject) as unknown as PullRequestView[]) : [];
    } catch {
      throw new MaintainerError("GH_JSON_INVALID", "gh 返回了无效 JSON");
    }
  }

  async createOrUpdatePullRequest(input: {
    repository: string;
    branch: string;
    baseBranch: string;
    headSha: string;
    title: string;
    body: string;
  }): Promise<{ pullRequest: PullRequestView; action: "created" | "updated" | "existing" }> {
    const existing = (await this.listPullRequests(input.repository, input.branch)).find(
      (pr) => pr.state === "OPEN" || pr.state === "MERGED",
    );
    const body = redactSecrets(input.body);
    const temporary = mkdtempSync(join(tmpdir(), "hearth-maintainer-pr-"));
    const bodyFile = join(temporary, "body.md");
    writeFileSync(bodyFile, body, { encoding: "utf8", mode: 0o600 });
    try {
      if (existing) {
        if (existing.headRefOid !== input.headSha) {
          throw new MaintainerError(
            "PR_HEAD_MISMATCH",
            "已有 PR 的 head SHA 与本地提交不一致",
            {
              number: existing.number,
              expected: input.headSha,
              actual: existing.headRefOid,
            },
            409,
          );
        }
        if (existing.state === "MERGED") return { pullRequest: existing, action: "existing" };
        const updated = await this.run(
          [
            "pr",
            "edit",
            String(existing.number),
            "--repo",
            input.repository,
            "--title",
            input.title,
            "--body-file",
            bodyFile,
          ],
          120_000,
        );
        if (updated.exitCode !== 0) {
          throw new MaintainerError(
            "GH_PR_UPDATE_FAILED",
            "更新 Pull Request 失败",
            { stderr: updated.stderr.slice(0, 2_000) },
            422,
          );
        }
        const view = await this.view(input.repository, String(existing.number));
        return { pullRequest: view, action: "updated" };
      }
      const created = await this.run(
        [
          "pr",
          "create",
          "--repo",
          input.repository,
          "--base",
          input.baseBranch,
          "--head",
          input.branch,
          "--title",
          input.title,
          "--body-file",
          bodyFile,
        ],
        120_000,
      );
      if (created.exitCode !== 0) {
        throw new MaintainerError(
          "GH_PR_CREATE_FAILED",
          "创建 Pull Request 失败",
          { stderr: created.stderr.slice(0, 2_000) },
          422,
        );
      }
      const url = created.stdout.trim().split(/\r?\n/u).at(-1) ?? "";
      const view = await this.view(input.repository, url);
      return { pullRequest: view, action: "created" };
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }

  async view(repository: string, selector: string): Promise<PullRequestView> {
    const result = await this.run(
      [
        "pr",
        "view",
        selector,
        "--repo",
        repository,
        "--json",
        "number,url,state,headRefOid,baseRefName,mergeable,statusCheckRollup,mergedAt,mergeCommit",
      ],
      120_000,
    );
    if (result.exitCode !== 0) {
      throw new MaintainerError(
        "GH_PR_NOT_FOUND",
        "Pull Request 不存在或不可读",
        { stderr: result.stderr.slice(0, 2_000) },
        404,
      );
    }
    try {
      const parsed = JSON.parse(result.stdout) as unknown;
      if (!isObject(parsed)) throw new Error("not object");
      return parsed as unknown as PullRequestView;
    } catch {
      throw new MaintainerError("GH_JSON_INVALID", "gh 返回了无效 PR JSON");
    }
  }

  checksGreen(pullRequest: PullRequestView): boolean {
    if (pullRequest.state !== "OPEN") return pullRequest.state === "MERGED";
    return pullRequest.statusCheckRollup.every((item) => {
      if (!isObject(item)) return false;
      const conclusion = String(item.conclusion ?? "").toUpperCase();
      const state = String(item.state ?? "").toUpperCase();
      return conclusion === "SUCCESS" || conclusion === "NEUTRAL" || conclusion === "SKIPPED" || state === "SUCCESS";
    });
  }

  async merge(input: { repository: string; number: number; expectedHeadSha: string }): Promise<CommandResult> {
    const pullRequest = await this.view(input.repository, String(input.number));
    if (pullRequest.state === "MERGED") {
      return {
        executable: "gh",
        args: [],
        cwd: process.cwd(),
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
        durationMs: 0,
        exitCode: 0,
        signal: null,
        timedOut: false,
        aborted: false,
        stdout: pullRequest.url,
        stderr: "",
        stdoutHash: sha256(pullRequest.url),
        stderrHash: sha256(""),
        outputTruncated: false,
      };
    }
    if (pullRequest.headRefOid !== input.expectedHeadSha) {
      throw new MaintainerError(
        "PR_HEAD_MISMATCH",
        "Merge 前 head SHA 不一致",
        {
          expected: input.expectedHeadSha,
          actual: pullRequest.headRefOid,
        },
        409,
      );
    }
    if (!this.checksGreen(pullRequest)) {
      throw new MaintainerError(
        "PR_CHECKS_NOT_GREEN",
        "Pull Request checks 未全部通过",
        {
          statuses: asJsonValue(pullRequest.statusCheckRollup),
        },
        409,
      );
    }
    return await this.run(
      [
        "pr",
        "merge",
        String(input.number),
        "--repo",
        input.repository,
        "--merge",
        "--match-head-commit",
        input.expectedHeadSha,
      ],
      300_000,
    );
  }
}

export function repositoryFromRemote(url: string): string | null {
  const ssh = /^git@github\.com:([^/]+\/[^/]+?)(?:\.git)?$/u.exec(url);
  if (ssh) return ssh[1] ?? null;
  try {
    const parsed = new URL(url);
    if (parsed.hostname.toLowerCase() !== "github.com") return null;
    return parsed.pathname.replace(/^\/|\/$/gu, "").replace(/\.git$/u, "") || null;
  } catch {
    return null;
  }
}
