import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config.js";
import type { JsonObject } from "../../src/hearth-api.js";
import { manifestContributions } from "../../src/manifest-contributions.js";
import { TaskClient } from "../../src/services/task-client.js";
import { fakeContext, fakeTasks, TEST_CONFIG } from "../helpers/fakes.js";

describe("native plugin manifest contract", () => {
  it("declares the worker entry, scoped services, and current compatibility", () => {
    const manifest = JSON.parse(readFileSync(resolve("hearth.plugin.json"), "utf8")) as JsonObject;
    expect(manifest).toMatchObject({
      apiVersion: "hearth.plugin/v1",
      id: "hearth.maintainer",
      version: "0.1.0",
      pluginType: "worker",
      entry: "dist/index.js",
      stateNamespace: "hearth.maintainer",
      unloadSemantics: "worker-restart",
      riskLevel: "high",
      permissions: { processes: true, hostCode: false, buildScripts: [] },
    });
    expect(manifest.services).toMatchObject({ provides: [] });
    expect((manifest.services as JsonObject).requires).toEqual(
      expect.arrayContaining([expect.objectContaining({ serviceId: "hearth.tasks", optional: false })]),
    );
  });

  it("keeps manifest contributions identical to runtime registrations", () => {
    const manifest = JSON.parse(readFileSync(resolve("hearth.plugin.json"), "utf8")) as JsonObject;
    const config = parseConfig(TEST_CONFIG);
    const tasks = fakeTasks({ projectPath: "D:/fixture/hearth-os" });
    const context = fakeContext(TEST_CONFIG, tasks);
    const runtime = manifestContributions({ context, config, tasks: new TaskClient(context) });
    expect(runtime).toEqual(manifest.contributions);
  });
});
