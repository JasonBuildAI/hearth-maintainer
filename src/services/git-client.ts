import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { MaintainerError } from "../errors.js";
import { assertNoSymlinkEscape, assertWithin, pathAllowed } from "../security/path-safety.js";
import { isSensitivePath } from "../security/redaction.js";
import { sha256 } from "../utils.js";
import { type CommandResult, runCommand } from "./command-runner.js";

export interface RepoInspection {
  workspaceRoot: string;
  gitRoot: string;
  branch: string;
  headSha: string;
  baseBranch: string | null;
  baseSha: string | null;
  dirty: boolean;
  changedPaths: string[];
  remotes: Array<{ name: string; url: string }>;
  patchDigest: string;
  inspectedAt: string;
}

export interface GitIdentity {
  workspaceRoot: string;
  branch: string;
  headSha: string;
}

export class GitClient {
  constructor(
    readonly workspaceRoot: string,
    readonly signal?: AbortSignal,
  ) {
    if (!existsSync(workspaceRoot) || !statSync(workspaceRoot).isDirectory()) {
      throw new MaintainerError("WORKSPACE_MISSING", "任务 Worktree 不存在", { workspaceRoot }, 422);
    }
    this.workspaceRoot = assertWithin(workspaceRoot, realpathSync.native(workspaceRoot), "WORKSPACE_MISSING");
  }

  async run(args: string[], timeoutMs = 120_000): Promise<CommandResult> {
    return await runCommand("git", ["-C", this.workspaceRoot, ...args], {
      cwd: this.workspaceRoot,
      timeoutMs,
      outputLimitBytes: 2 * 1024 * 1024,
      ...(this.signal ? { signal: this.signal } : {}),
    });
  }

  async required(args: string[], code: string, timeoutMs = 120_000): Promise<string> {
    const result = await this.run(args, timeoutMs);
    if (result.exitCode !== 0 || result.timedOut || result.aborted) {
      throw new MaintainerError(
        code,
        `git ${args[0] ?? "command"} 失败`,
        {
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          stderr: result.stderr.slice(0, 2_000),
        },
        422,
      );
    }
    return result.stdout.trim();
  }

  async identity(): Promise<GitIdentity> {
    const inside = await this.required(["rev-parse", "--is-inside-work-tree"], "PROJECT_NOT_GIT");
    if (inside !== "true") throw new MaintainerError("PROJECT_NOT_GIT", "工作区不是 Git Worktree", {}, 422);
    const gitRoot = await this.required(["rev-parse", "--show-toplevel"], "PROJECT_NOT_GIT");
    const canonicalRoot = realpathSync.native(resolve(gitRoot));
    if (canonicalRoot.toLowerCase() !== this.workspaceRoot.toLowerCase()) {
      throw new MaintainerError(
        "WORKSPACE_IDENTITY_MISMATCH",
        "git root 与任务工作区不一致",
        {
          workspaceRoot: this.workspaceRoot,
          gitRoot: canonicalRoot,
        },
        409,
      );
    }
    const branch = await this.required(["branch", "--show-current"], "BRANCH_UNKNOWN");
    const headSha = await this.required(["rev-parse", "HEAD"], "HEAD_UNKNOWN");
    return { workspaceRoot: this.workspaceRoot, branch, headSha };
  }

  async inspect(input: {
    expectedBranch?: string | null;
    baseBranch?: string | null;
    allowedPaths: string[];
    forbiddenPaths: string[];
  }): Promise<RepoInspection> {
    const identity = await this.identity();
    if (input.expectedBranch && identity.branch !== input.expectedBranch) {
      throw new MaintainerError(
        "BRANCH_MISMATCH",
        "当前 branch 与任务 Worktree 记录不一致",
        {
          expected: input.expectedBranch,
          actual: identity.branch,
        },
        409,
      );
    }
    const changedPaths = await this.changedPaths();
    const forbidden = changedPaths.filter(
      (path) => isSensitivePath(path) || !pathAllowed(path, input.allowedPaths, input.forbiddenPaths),
    );
    if (forbidden.length > 0) {
      throw new MaintainerError(
        "PATH_NOT_ALLOWED",
        "工作区存在允许范围外的变更",
        { paths: forbidden.slice(0, 200) },
        403,
      );
    }
    const remotes = await this.remotes();
    const baseBranch = input.baseBranch || (await this.defaultBranch());
    const baseSha = baseBranch ? await this.tryRequired(["rev-parse", `origin/${baseBranch}`]) : null;
    return {
      workspaceRoot: this.workspaceRoot,
      gitRoot: this.workspaceRoot,
      branch: identity.branch,
      headSha: identity.headSha,
      baseBranch,
      baseSha,
      dirty: changedPaths.length > 0,
      changedPaths,
      remotes,
      patchDigest: await this.patchDigest(changedPaths),
      inspectedAt: new Date().toISOString(),
    };
  }

  async changedPaths(): Promise<string[]> {
    const tracked = await this.required(["diff", "--name-only", "-z", "--no-ext-diff", "HEAD"], "GIT_DIFF_FAILED");
    const untracked = await this.required(["ls-files", "-z", "--others", "--exclude-standard"], "GIT_STATUS_FAILED");
    return [
      ...new Set(
        [...tracked.split("\0"), ...untracked.split("\0")].filter(Boolean).map((path) => path.replaceAll("\\", "/")),
      ),
    ].sort();
  }

  async remotes(): Promise<Array<{ name: string; url: string }>> {
    const output = await this.required(["remote", "-v"], "GIT_REMOTE_FAILED");
    const seen = new Set<string>();
    return output.split(/\r?\n/u).flatMap((line) => {
      const match = /^(\S+)\s+(\S+)\s+\((fetch|push)\)$/u.exec(line.trim());
      if (match?.[3] !== "fetch" || seen.has(match[1] ?? "")) return [];
      const name = match[1] ?? "";
      seen.add(name);
      return [{ name, url: match[2] ?? "" }];
    });
  }

  async defaultBranch(): Promise<string | null> {
    const symbolic = await this.tryRequired(["symbolic-ref", "refs/remotes/origin/HEAD"]);
    if (symbolic) return symbolic.replace("refs/remotes/origin/", "");
    const remote = await this.tryRequired(["remote", "show", "origin"]);
    const match = remote ? /HEAD branch:\s*(\S+)/u.exec(remote) : null;
    return match?.[1] ?? null;
  }

  async patchDigest(paths: string[]): Promise<string> {
    const diff = await this.run(["diff", "--binary", "--no-ext-diff", "HEAD"], 300_000);
    if (diff.exitCode !== 0) throw new MaintainerError("GIT_DIFF_FAILED", "无法计算补丁摘要", { stderr: diff.stderr });
    const chunks = [`diff\0${diff.stdout}`];
    for (const path of paths) {
      const absolute = resolve(this.workspaceRoot, path);
      const safe = assertWithin(this.workspaceRoot, absolute);
      if (!existsSync(safe) || lstatSync(safe).isDirectory()) continue;
      const stats = statSync(safe);
      if (stats.size > 2 * 1024 * 1024) {
        chunks.push(`file\0${path}\0large:${stats.size}`);
        continue;
      }
      chunks.push(`file\0${path}\0${readFileSync(safe).toString("base64")}`);
    }
    return sha256(chunks.join("\n"));
  }

  async stage(paths: string[]): Promise<void> {
    if (paths.length === 0) throw new MaintainerError("PATCH_EMPTY", "没有可提交的变更");
    for (const path of paths) {
      if (isAbsolute(path)) throw new MaintainerError("PATH_INVALID", "暂存路径必须是相对路径", { path }, 403);
      const absolute = assertWithin(this.workspaceRoot, resolve(this.workspaceRoot, path));
      assertNoSymlinkEscape(this.workspaceRoot, absolute);
      if (isSensitivePath(path))
        throw new MaintainerError("SENSITIVE_FILE_REJECTED", "敏感文件不能进入提交", { path }, 403);
    }
    await this.required(["add", "--", ...paths], "GIT_ADD_FAILED");
  }

  async commit(message: string, trailers: string[]): Promise<string> {
    const fullMessage = trailers.length > 0 ? `${message.trim()}\n\n${trailers.join("\n")}` : message.trim();
    await this.required(["commit", "--no-verify", "-m", fullMessage], "GIT_COMMIT_FAILED", 300_000);
    return await this.required(["rev-parse", "HEAD"], "HEAD_UNKNOWN");
  }

  async findCommitByTrailer(key: string): Promise<string | null> {
    const result = await this.run(["log", `--grep=Hearth-Idempotency-Key: ${key}`, "--format=%H", "-1"], 120_000);
    return result.exitCode === 0 ? result.stdout.trim() || null : null;
  }

  async remoteBranchSha(remote: string, branch: string): Promise<string | null> {
    const result = await this.run(["ls-remote", "--heads", remote, `refs/heads/${branch}`], 120_000);
    if (result.exitCode !== 0) {
      throw new MaintainerError(
        "GIT_REMOTE_READ_FAILED",
        "无法读取远端 branch",
        { stderr: result.stderr.slice(0, 2_000) },
        422,
      );
    }
    const line = result.stdout.trim().split(/\r?\n/u)[0] ?? "";
    return line ? (line.split(/\s+/u)[0] ?? null) : null;
  }

  async push(remote: string, branch: string): Promise<CommandResult> {
    return await this.run(["push", "--porcelain", remote, `HEAD:refs/heads/${branch}`], 300_000);
  }

  async isAncestor(ancestor: string, descendant: string): Promise<boolean> {
    const result = await this.run(["merge-base", "--is-ancestor", ancestor, descendant]);
    return result.exitCode === 0;
  }

  private async tryRequired(args: string[]): Promise<string | null> {
    const result = await this.run(args);
    return result.exitCode === 0 ? result.stdout.trim() || null : null;
  }
}
