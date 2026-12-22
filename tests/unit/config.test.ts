import { describe, expect, it } from "vitest";
import { parseConfig, projectConfig } from "../../src/config.js";
import { normalizeMaintenanceInput } from "../../src/maintenance.js";
import { TEST_CONFIG } from "../helpers/fakes.js";

describe("configuration and intake", () => {
  it("defaults profiles, network, and budgets without elevating access", () => {
    const config = parseConfig(TEST_CONFIG);
    const project = projectConfig(config, "project-hearth");
    expect(project.defaultProfile).toBe("workspace");
    expect(project.defaultNetworkHosts).toEqual(["api.github.com"]);
    expect(config.defaultBudget).toMatchObject({ maxTurns: 30, maxToolCalls: 80, maxUsd: 2 });
  });

  it("normalizes a workspace request with a stable embedded spec and no inferred network", () => {
    const config = parseConfig(TEST_CONFIG);
    const normalized = normalizeMaintenanceInput(
      {
        projectId: "project-hearth",
        title: "Fix permission regression",
        problemStatement: "The permission test fails",
        expectedBehavior: "Low profiles stay low",
        sourceKind: "local",
        sourceRef: "fixtures/failure.log",
        acceptanceCheckIds: "unit",
      },
      config,
    );
    expect(normalized.spec.profile).toBe("workspace");
    expect(normalized.spec.networkHosts).toEqual([]);
    expect(normalized.goal).toContain("hearth-maintainer-spec:");
    expect(normalized.clientRequestId).toMatch(/^maintainer-[a-f0-9]{32}$/u);
  });

  it("rejects unknown checks and network hosts", () => {
    const config = parseConfig(TEST_CONFIG);
    expect(() =>
      normalizeMaintenanceInput(
        {
          projectId: "project-hearth",
          title: "Bad check",
          problemStatement: "x",
          expectedBehavior: "y",
          acceptanceCheckIds: "unknown",
        },
        config,
      ),
    ).toThrow(/未登记/u);
    expect(() =>
      normalizeMaintenanceInput(
        {
          projectId: "project-hearth",
          title: "Bad host",
          problemStatement: "x",
          expectedBehavior: "y",
          networkHosts: "evil.example",
        },
        config,
      ),
    ).toThrow(/未放行/u);
  });

  it("lets read-only investigation omit expected behavior but not workspace repair", () => {
    const config = parseConfig(TEST_CONFIG);
    expect(() =>
      normalizeMaintenanceInput(
        {
          projectId: "project-hearth",
          title: "Investigate",
          problemStatement: "x",
          profile: "workspace",
        },
        config,
      ),
    ).toThrow(/至少需要一条期望行为/u);
    expect(
      normalizeMaintenanceInput(
        {
          projectId: "project-hearth",
          title: "Investigate",
          problemStatement: "x",
          profile: "read-only",
        },
        config,
      ).spec.profile,
    ).toBe("read-only");
  });
});
