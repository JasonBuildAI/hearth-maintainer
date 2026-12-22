import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseConfig } from "../../src/config.js";
import type { JsonObject } from "../../src/hearth-api.js";
import { bindConfiguredProject, createMaintenanceTask } from "../../src/maintenance.js";
import { fakeTasks, TEST_CONFIG, taskSummary } from "../helpers/fakes.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0).reverse()) rmSync(root, { recursive: true, force: true });
});

function root(): string {
  const value = mkdtempSync(join(tmpdir(), "hearth-maintainer-task-"));
  roots.push(value);
  const project = join(value, "project");
  mkdirSync(project);
  return project;
}

function configFor(projectPath: string): JsonObject {
  return structuredClone({
    ...TEST_CONFIG,
    projects: [{ ...(TEST_CONFIG.projects as JsonObject[])[0], repoRoot: projectPath }],
  });
}

describe("project-bound maintenance task creation", () => {
  it("resolves the Hearth project and creates a workspace request with the embedded spec", async () => {
    const projectPath = root();
    const create = vi.fn(async (input: unknown) => {
      const value = input as JsonObject;
      expect(value).toMatchObject({
        projectId: "project-hearth",
        requestedProfile: "workspace",
        capabilityMode: "maintainer.build",
        networkHosts: [],
      });
      expect(String(value.goal)).toContain("hearth-maintainer-spec:");
      return { task: taskSummary(), replayed: false, scheduled: true };
    });
    const tasks = fakeTasks({ projectPath, create });
    const created = await createMaintenanceTask({
      tasks,
      config: parseConfig(configFor(projectPath)),
      form: {
        projectId: "project-hearth",
        title: "Repair CI regression",
        problemStatement: "unit failed",
        expectedBehavior: "unit passes",
        acceptanceCheckIds: "unit",
      },
    });
    expect(created.task.id).toBe("task-1");
    expect(created.spec.networkHosts).toEqual([]);
    expect(create).toHaveBeenCalledOnce();
  });

  it("rejects unavailable, non-Git, missing, and path-mismatched Hearth projects", async () => {
    const projectPath = root();
    const config = parseConfig(configFor(projectPath));
    await expect(
      bindConfiguredProject({
        tasks: fakeTasks({ projectPath, projectAvailable: false }),
        config,
        projectId: "project-hearth",
      }),
    ).rejects.toMatchObject({ code: "PROJECT_UNAVAILABLE" });
    await expect(
      bindConfiguredProject({
        tasks: fakeTasks({ projectPath, projectKind: "folder" }),
        config,
        projectId: "project-hearth",
      }),
    ).rejects.toMatchObject({ code: "PROJECT_NOT_GIT" });
    await expect(
      bindConfiguredProject({
        tasks: fakeTasks({ projectPath: join(projectPath, "other") }),
        config,
        projectId: "project-hearth",
      }),
    ).rejects.toMatchObject({ code: "PROJECT_PATH_MISMATCH" });
  });
});
