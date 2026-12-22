import { spawn } from "node:child_process";
import { MaintainerError } from "../errors.js";
import { filteredEnvironment, safeOutput } from "../security/output.js";
import { sha256 } from "../utils.js";

export interface CommandResult {
  executable: string;
  args: string[];
  cwd: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  aborted: boolean;
  stdout: string;
  stderr: string;
  stdoutHash: string;
  stderrHash: string;
  outputTruncated: boolean;
}

export interface CommandOptions {
  cwd: string;
  timeoutMs: number;
  outputLimitBytes: number;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
}

function appendCapped(current: Buffer[], size: { value: number }, chunk: Buffer, limit: number): boolean {
  if (size.value >= limit) return true;
  const remaining = limit - size.value;
  const next = chunk.subarray(0, remaining);
  current.push(next);
  size.value += next.length;
  return chunk.length > remaining;
}

export async function runCommand(executable: string, args: string[], options: CommandOptions): Promise<CommandResult> {
  if (!executable.trim() || executable.includes("\0") || args.some((arg) => arg.includes("\0"))) {
    throw new MaintainerError("COMMAND_INVALID", "命令或参数包含非法字符", {}, 403);
  }
  const startedAt = new Date();
  const stdoutChunks: Buffer[] = [];
  const stderrChunks: Buffer[] = [];
  const stdoutSize = { value: 0 };
  const stderrSize = { value: 0 };
  let truncated = false;
  let timedOut = false;
  let aborted = false;
  const child = spawn(executable, args, {
    cwd: options.cwd,
    env: options.env ?? filteredEnvironment(),
    shell: false,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk: Buffer) => {
    if (appendCapped(stdoutChunks, stdoutSize, chunk, options.outputLimitBytes)) truncated = true;
  });
  child.stderr.on("data", (chunk: Buffer) => {
    if (appendCapped(stderrChunks, stderrSize, chunk, options.outputLimitBytes)) truncated = true;
  });
  const abort = () => {
    aborted = true;
    child.kill("SIGTERM");
    setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
    }, 2_000).unref();
  };
  options.signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(
    () => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => {
        if (child.exitCode === null) child.kill("SIGKILL");
      }, 2_000).unref();
    },
    Math.max(1, options.timeoutMs),
  );
  const result = await new Promise<{ exitCode: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (exitCode, signal) => resolve({ exitCode, signal }));
  }).finally(() => {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abort);
  });
  if (options.signal?.aborted) aborted = true;
  const endedAt = new Date();
  const stdout = safeOutput(Buffer.concat(stdoutChunks).toString("utf8"), options.outputLimitBytes);
  const stderr = safeOutput(Buffer.concat(stderrChunks).toString("utf8"), options.outputLimitBytes);
  return {
    executable,
    args,
    cwd: options.cwd,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt.toISOString(),
    durationMs: endedAt.getTime() - startedAt.getTime(),
    exitCode: result.exitCode,
    signal: result.signal,
    timedOut,
    aborted,
    stdout,
    stderr,
    stdoutHash: sha256(stdout),
    stderrHash: sha256(stderr),
    outputTruncated: truncated,
  };
}

export function commandSummary(result: CommandResult): string {
  return [result.executable, ...result.args.map((arg) => (/\s/u.test(arg) ? JSON.stringify(arg) : arg))].join(" ");
}
