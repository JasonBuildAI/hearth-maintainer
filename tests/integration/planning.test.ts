import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config.js";
import { MAINTAINER_TOOL_NAMES } from "../../src/contracts.js";
import { maintainerRunTools } from "../../src/run-tools/maintainer-tools.js";
import { TaskClient } from "../../src/services/task-client.js";
import { fakeContext, fakeTasks, TEST_CONFIG } from "../helpers/fakes.js";

describe("planning mode tool surface", () => {
  it("exposes only read tools while build exposes the full set", async () => {
    const tasks = fakeTasks({ projectPath: "D:/fixture/hearth-os" });
    const context = fakeContext(TEST_CONFIG, tasks);
    const factory = maintainerRunTools({ config: parseConfig(TEST_CONFIG), tasks: new TaskClient(context) });
    const base = {
      generationId: "generation-test",
      runId: "run-1",
      taskId: "task-1",
      task: {},
      outDir: "D:/out",
      goalId: null,
      executorId: "native",
      agentMode: "single" as const,
      mcpServerIds: [],
      signal: new AbortController().signal,
    };
    const planning = await factory.create({ ...base, mode: "plan" });
    const build = await factory.create({ ...base, mode: "build" });
    expect(planning.map((tool) => tool.descriptor.name)).toEqual([
      "maintainer_inspect_repo",
      "maintainer_read_failure",
    ]);
    expect(build.map((tool) => tool.descriptor.name)).toEqual([...MAINTAINER_TOOL_NAMES]);
    expect(
      planning.every((tool) => !["write", "process", "external-side-effect"].includes(tool.descriptor.effect)),
    ).toBe(true);
  });
});
