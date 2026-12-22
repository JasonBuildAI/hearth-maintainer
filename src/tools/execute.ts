import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MaintainerConfigV1, MaintainerToolName } from "../contracts.js";
import { errorBody, MaintainerError } from "../errors.js";
import type { JsonObject, ToolCallContextV1, ToolResultV1 } from "../hearth-api.js";
import { filteredEnvironment } from "../security/output.js";
import { runAllowedCheck } from "../services/check-runner.js";
import { commandSummary, runCommand } from "../services/command-runner.js";
import { EvidenceStore } from "../services/evidence.js";
import type { TaskClient } from "../services/task-client.js";
import { asJsonObject, asJsonValue, objectValue, stringValue } from "../utils.js";
import { taskAuthority } from "./authority.js";
import { commitChanges, mergePullRequest, openPullRequest, pushBranch, reconcileTool } from "./effects.js";
import { inspectRepo, latestCheck, readFailure, recordEvidence } from "./inspect.js";

export interface MaintainerToolRuntime {
  config: MaintainerConfigV1;
  tasks: TaskClient;
}

function success(value: unknown): ToolResultV1 {
  return {
    content: JSON.stringify(asJsonValue(value), null, 2),
    metadata: asJsonObject(value),
  };
}

function failure(error: unknown): ToolResultV1 {
  const body = errorBody(error);
  return {
    content: JSON.stringify(body, null, 2),
    isError: true,
    error: {
      code: body.code,
      ...(body.details ? { detail: asJsonObject(body.details) } : {}),
    },
    metadata: asJsonObject(body),
  };
}

export async function executeMaintainerTool(input: {
  name: MaintainerToolName;
  value: unknown;
  context: ToolCallContextV1;
  runtime: MaintainerToolRuntime;
}): Promise<ToolResultV1> {
  const { name, value, context, runtime } = input;
  try {
    switch (name) {
      case "maintainer_inspect_repo":
        return success(await inspectRepo(context, runtime.config, runtime.tasks));
      case "maintainer_read_failure":
        return success(await readFailure(context, runtime.config, runtime.tasks, value));
      case "maintainer_run_check":
        return success(await runCheck({ value, context, runtime }));
      case "maintainer_record_evidence":
        return success(await recordEvidence(context, runtime.config, runtime.tasks, value));
      case "maintainer_commit":
        return success(await commitChanges({ context, config: runtime.config, tasks: runtime.tasks, rawInput: value }));
      case "maintainer_push":
        return success(await pushBranch({ context, config: runtime.config, tasks: runtime.tasks }));
      case "maintainer_open_pr":
        return success(
          await openPullRequest({ context, config: runtime.config, tasks: runtime.tasks, rawInput: value }),
        );
      case "maintainer_merge_pr":
        return success(
          await mergePullRequest({ context, config: runtime.config, tasks: runtime.tasks, rawInput: value }),
        );
      case "maintainer_reconcile_effect":
        return success(await reconcileTool({ context, config: runtime.config, tasks: runtime.tasks, rawInput: value }));
      case "maintainer_finish":
        return success(await finishMaintenance({ value, context, runtime }));
    }
  } catch (error) {
    return failure(error);
  }
}

async function runCheck(input: {
  value: unknown;
  context: ToolCallContextV1;
  runtime: MaintainerToolRuntime;
}): Promise<JsonObject> {
  const args = objectValue(input.value);
  const checkId = stringValue(args.checkId, "checkId", 64);
  const authority = await taskAuthority({
    context: input.context,
    config: input.runtime.config,
    tasks: input.runtime.tasks,
  });
  const evidence = new EvidenceStore({
    outDir: input.context.outDir,
    taskId: authority.task.id,
    runId: input.context.runId,
    maxBytes: input.runtime.config.maxEvidenceBytes,
  });
  return await runAllowedCheck({
    checkId,
    config: input.runtime.config,
    projectId: authority.task.projectId,
    context: input.context,
    evidence,
    specChecks: authority.state.spec.acceptanceChecks,
  });
}

async function finishMaintenance(input: {
  value: unknown;
  context: ToolCallContextV1;
  runtime: MaintainerToolRuntime;
}): Promise<JsonObject> {
  const authority = await taskAuthority({
    context: input.context,
    config: input.runtime.config,
    tasks: input.runtime.tasks,
  });
  const evidence = new EvidenceStore({
    outDir: input.context.outDir,
    taskId: authority.task.id,
    runId: input.context.runId,
    maxBytes: input.runtime.config.maxEvidenceBytes,
  });
  const entries = evidence.list();
  const required = authority.state.spec.acceptanceChecks.filter((check) => check.required);
  const checks = required.map((check) => ({
    id: check.id,
    passed: latestCheck(entries, check.id)?.passed === true,
    command: [check.executable, ...check.args],
  }));
  const missing = checks.filter((check) => !check.passed).map((check) => check.id);
  if (missing.length > 0) {
    throw new MaintainerError("EVIDENCE_INCOMPLETE", "必需检查尚未产生通过证据", { pending: missing }, 409);
  }
  const args = objectValue(input.value);
  const summary = stringValue(args.summary, "summary", 20_000);
  const resultPath = join(input.context.outDir, "result.md");
  const checksPath = join(input.context.outDir, "checks.json");
  mkdirSync(input.context.outDir, { recursive: true });
  writeFileSync(resultPath, `${summary.trim()}\n`, { encoding: "utf8", mode: 0o600 });
  writeFileSync(
    checksPath,
    `${JSON.stringify({ taskId: authority.task.id, checks, entries: entries.map((entry) => entry.id) }, null, 2)}\n`,
    {
      encoding: "utf8",
      mode: 0o600,
    },
  );
  await evidence.record({
    kind: "result",
    title: "Maintenance result",
    content: summary,
    summary: summary.slice(0, 500),
    metadata: {
      resultPath,
      checksPath,
      checks,
    },
  });
  const bundle = evidence.exportBundle();
  return {
    taskId: authority.task.id,
    resultPath,
    checksPath,
    evidenceBundle: bundle.path,
    evidenceBundleSha256: bundle.sha256,
    requiredChecks: checks,
  };
}

export async function runtimeHealth(): Promise<JsonObject> {
  const [git, node] = await Promise.all([
    runCommand("git", ["--version"], {
      cwd: process.cwd(),
      timeoutMs: 15_000,
      outputLimitBytes: 64 * 1024,
      env: filteredEnvironment(),
    }),
    Promise.resolve({ stdout: process.version }),
  ]);
  return {
    node: node.stdout,
    git: git.exitCode === 0 ? commandSummary(git) : null,
    platform: process.platform,
    arch: process.arch,
  };
}
