import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config.js";
import type { MaintenanceRunSpecV1 } from "../../src/contracts.js";
import type { JsonObject, ToolCallContextV1 } from "../../src/hearth-api.js";
import { EvidenceStore } from "../../src/services/evidence.js";
import { embedRunSpec, TaskClient } from "../../src/services/task-client.js";
import { executeMaintainerTool } from "../../src/tools/execute.js";
import { fakeContext, fakeTasks, TEST_CONFIG, taskDetail } from "../helpers/fakes.js";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0).reverse()) rmSync(root, { recursive: true, force: true });
});

describe("maintenance finish", () => {
  it("exports the result evidence in the final bundle", async () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), "hearth-maintainer-finish-workspace-"));
    const outDir = mkdtempSync(join(tmpdir(), "hearth-maintainer-finish-output-"));
    roots.push(workspaceRoot, outDir);
    const spec: MaintenanceRunSpecV1 = {
      schemaVersion: 1,
      projectId: "project-hearth",
      title: "Repair CI regression",
      problemStatement: "unit failed",
      expectedBehavior: ["unit passes"],
      source: { kind: "ci", ref: null, commitSha: null },
      acceptanceChecks: [
        {
          id: "unit",
          executable: "node",
          args: ["--version"],
          cwd: ".",
          timeoutMs: 10_000,
          required: true,
          outputLimitBytes: 16_384,
        },
      ],
      allowedPaths: ["apps/**"],
      forbiddenPaths: [".env*"],
      expectedOutputs: ["result.md", "maintenance-evidence.json", "checks.json"],
      profile: "workspace",
      networkHosts: [],
      sideEffectPolicy: {
        commit: "approval",
        push: "approval",
        pullRequest: "approval",
        merge: "approval",
      },
      budget: { maxTurns: 30, maxToolCalls: 80, maxDurationMs: 1_200_000, maxUsd: 2 },
    };
    const detail = taskDetail({
      goal: embedRunSpec(spec.title, spec),
      worktree: {
        path: workspaceRoot,
        branch: "hearth/task-1",
        baseBranch: "main",
        baseSha: "a".repeat(40),
        available: true,
        dirty: false,
        error: null,
      },
    });
    const tasksService = fakeTasks({ projectPath: workspaceRoot, detail });
    const context = fakeContext(TEST_CONFIG, tasksService);
    const config = parseConfig(TEST_CONFIG);
    const tasks = new TaskClient(context);
    const evidence = new EvidenceStore({
      outDir,
      taskId: "task-1",
      runId: "run-1",
      maxBytes: config.maxEvidenceBytes,
    });
    await evidence.record({
      kind: "check",
      title: "Check unit",
      content: "passed",
      metadata: { checkId: "unit", exitCode: 0 },
    });
    const callContext: ToolCallContextV1 = {
      taskId: "task-1",
      runId: "run-1",
      generationId: "generation-test",
      signal: new AbortController().signal,
      workspaceRoot,
      outDir,
      goalRoot: null,
      fullAccess: false,
      mode: "build",
      permissions: {
        readRoots: [workspaceRoot],
        writeRoots: [workspaceRoot, outDir],
        networkHosts: [],
        tools: [],
        approvalMode: "workspace",
        networkMode: "deny",
        fullAccess: false,
      },
    };
    const result = await executeMaintainerTool({
      name: "maintainer_finish",
      value: { summary: "Unit check passed and the change is ready for review." },
      context: callContext,
      runtime: { config, tasks },
    });
    expect(result.isError).not.toBe(true);
    const metadata = result.metadata as JsonObject;
    const bundle = JSON.parse(readFileSync(String(metadata.evidenceBundle), "utf8")) as {
      entries: Array<{ kind: string }>;
    };
    expect(bundle.entries.map((entry) => entry.kind)).toContain("result");
    expect(metadata.evidenceBundleSha256).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });
});
