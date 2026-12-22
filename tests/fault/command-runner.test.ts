import { afterEach, describe, expect, it } from "vitest";
import { runCommand } from "../../src/services/command-runner.js";

const processes: AbortController[] = [];
afterEach(() => {
  for (const controller of processes.splice(0)) controller.abort();
});

describe("fault-injected command execution", () => {
  it("records a timeout and terminates a child that never exits", async () => {
    const result = await runCommand(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], {
      cwd: process.cwd(),
      timeoutMs: 100,
      outputLimitBytes: 1024,
    });
    expect(result.timedOut).toBe(true);
    expect(result.exitCode === 0).toBe(false);
    expect(result.durationMs).toBeLessThan(4_000);
  });

  it("propagates cancellation as aborted without losing structured output", async () => {
    const controller = new AbortController();
    processes.push(controller);
    const pending = runCommand(
      process.execPath,
      ["-e", "process.stdout.write('partial'); setTimeout(() => {}, 5000)"],
      {
        cwd: process.cwd(),
        timeoutMs: 10_000,
        outputLimitBytes: 1024,
        signal: controller.signal,
      },
    );
    setTimeout(() => controller.abort(), 500);
    const result = await pending;
    expect(result.aborted).toBe(true);
    expect(result.stdout).toBe("partial");
    expect(result.stdoutHash).toMatch(/^sha256:/u);
  });
});
