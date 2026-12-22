import { describe, expect, it } from "vitest";
import { MAINTAINER_TOOL_NAMES } from "../../src/contracts.js";
import { TOOL_DESCRIPTORS } from "../../src/tools/descriptors.js";

describe("maintainer tool contract", () => {
  it("registers every declared tool once with run scope and a bound timeout", () => {
    const names = Object.values(TOOL_DESCRIPTORS).map((descriptor) => descriptor.name);
    expect(names).toEqual([...MAINTAINER_TOOL_NAMES]);
    expect(new Set(names).size).toBe(names.length);
    for (const descriptor of Object.values(TOOL_DESCRIPTORS)) {
      expect(descriptor.requiresRunScope).toBe(true);
      expect(descriptor.timeoutMs).toBeGreaterThan(0);
      expect(descriptor.parameters).toMatchObject({ type: "object" });
    }
  });

  it("requires approval for every external effect", () => {
    for (const name of ["maintainer_commit", "maintainer_push", "maintainer_open_pr", "maintainer_merge_pr"] as const) {
      expect(TOOL_DESCRIPTORS[name]).toMatchObject({ effect: "external-side-effect", approval: "always" });
    }
  });
});
