import { existsSync, realpathSync, statSync } from "node:fs";
import { checkConfig, projectConfig } from "../config.js";
import type { AcceptanceCheckV1, MaintainerConfigV1 } from "../contracts.js";
import { MaintainerError } from "../errors.js";
import type { JsonObject, ToolCallContextV1 } from "../hearth-api.js";
import { resolveRelative } from "../security/path-safety.js";
import { sha256 } from "../utils.js";
import { commandSummary, runCommand } from "./command-runner.js";
import type { EvidenceStore } from "./evidence.js";

export async function runAllowedCheck(input: {
  checkId: string;
  config: MaintainerConfigV1;
  projectId: string;
  context: ToolCallContextV1;
  evidence: EvidenceStore;
  specChecks: AcceptanceCheckV1[];
}): Promise<JsonObject> {
  if (!input.context.taskId) throw new MaintainerError("TASK_CONTEXT_REQUIRED", "检查需要真实 taskId", {}, 422);
  if (input.context.mode === "plan")
    throw new MaintainerError("PLAN_MODE_READ_ONLY", "planning 模式不能执行进程检查", {}, 403);
  const project = projectConfig(input.config, input.projectId);
  const configured = checkConfig(project, input.checkId);
  const specCheck = input.specChecks.find((check) => check.id === input.checkId);
  if (!specCheck) {
    throw new MaintainerError("CHECK_NOT_IN_SPEC", "检查未进入本任务验收规格", { checkId: input.checkId }, 403);
  }
  if (
    configured.executable !== specCheck.executable ||
    JSON.stringify(configured.args) !== JSON.stringify(specCheck.args) ||
    configured.cwd !== specCheck.cwd ||
    configured.timeoutMs !== specCheck.timeoutMs
  ) {
    throw new MaintainerError("CHECK_SPEC_DRIFT", "当前项目检查配置与任务快照不一致", { checkId: input.checkId }, 409);
  }
  if (!existsSync(input.context.workspaceRoot) || !statSync(input.context.workspaceRoot).isDirectory()) {
    throw new MaintainerError("WORKSPACE_MISSING", "任务工作区不存在", {}, 422);
  }
  const workspace = realpathSync.native(input.context.workspaceRoot);
  const cwd = resolveRelative(workspace, configured.cwd || ".");
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
    throw new MaintainerError("CHECK_CWD_MISSING", "检查工作目录不存在", { cwd }, 422);
  }
  const result = await runCommand(configured.executable, configured.args, {
    cwd,
    timeoutMs: Math.min(configured.timeoutMs, 60 * 60_000),
    outputLimitBytes: Math.min(configured.outputLimitBytes, input.config.commandOutputLimitBytes),
    signal: input.context.signal,
  });
  const evidence = await input.evidence.record({
    kind: "check",
    title: `Check ${configured.id}`,
    content: `${JSON.stringify(result, null, 2)}\n`,
    summary: `${commandSummary(result)} -> exit ${result.exitCode ?? "null"} in ${result.durationMs}ms`,
    metadata: {
      checkId: configured.id,
      required: specCheck.required,
      command: [configured.executable, ...configured.args],
      cwd,
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      aborted: result.aborted,
      stdoutHash: result.stdoutHash,
      stderrHash: result.stderrHash,
      durationMs: result.durationMs,
      evidenceSha256: sha256(result.stdout + result.stderr),
    },
  });
  return {
    checkId: configured.id,
    required: specCheck.required,
    passed: result.exitCode === 0 && !result.timedOut && !result.aborted,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    aborted: result.aborted,
    durationMs: result.durationMs,
    command: [configured.executable, ...configured.args],
    cwd,
    stdout: result.stdout,
    stderr: result.stderr,
    evidence,
  } as unknown as JsonObject;
}
