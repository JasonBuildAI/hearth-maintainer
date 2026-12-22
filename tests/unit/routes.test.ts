import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config.js";
import { createRoutes, taskIdFromPath } from "../../src/routes/index.js";
import { TaskClient } from "../../src/services/task-client.js";
import { fakeContext, fakeTasks, TEST_CONFIG, taskDetail } from "../helpers/fakes.js";

function routeById(routes: ReturnType<typeof createRoutes>, id: string) {
  const route = routes.find((candidate) => candidate.id === id);
  if (!route) throw new Error(`Route not found: ${id}`);
  return route;
}

function runtime() {
  const tasks = fakeTasks({ projectPath: "D:/fixture/hearth-os", detail: taskDetail({ id: "CUSTOM-123" }) });
  const context = fakeContext(TEST_CONFIG, tasks);
  return { context, tasks: new TaskClient(context), config: parseConfig(TEST_CONFIG) };
}

describe("public plugin routes", () => {
  it("parses only single safe task IDs from concrete route paths", () => {
    expect(taskIdFromPath("/tasks/CUSTOM-123")).toBe("CUSTOM-123");
    expect(taskIdFromPath("/tasks/a.b_c:1/follow-up", "/follow-up")).toBe("a.b_c:1");
    for (const value of ["/tasks/", "/tasks/a/b", "/tasks/%2e%2e", "/tasks/../x", "/tasks/a b"]) {
      expect(() => taskIdFromPath(value)).toThrow(/任务路径参数无效/u);
    }
  });

  it("registers the planned route set and reads a dynamic task detail", async () => {
    const routes = createRoutes(runtime());
    expect(routes.map((route) => `${route.method} ${route.path}`)).toEqual([
      "GET /health",
      "GET /projects",
      "GET /executors",
      "POST /tasks",
      "GET /tasks",
      "GET /tasks/:id",
      "POST /tasks/:id/follow-up",
      "POST /tasks/:id/cancel",
      "GET /status",
      "POST /reconcile",
    ]);
    const detail = routeById(routes, "task-detail");
    const result = await detail.handler({
      method: "GET",
      path: "/tasks/CUSTOM-123",
      query: {},
      headers: {},
      body: null,
      signal: new AbortController().signal,
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ task: { id: "CUSTOM-123" }, summary: { taskId: "CUSTOM-123" } });
  });

  it("returns stable API errors for invalid dynamic IDs", async () => {
    const detail = routeById(createRoutes(runtime()), "task-detail");
    const result = await detail.handler({
      method: "GET",
      path: "/tasks/a/b",
      query: {},
      headers: {},
      body: null,
      signal: new AbortController().signal,
    });
    expect(result).toMatchObject({ status: 400, body: { error: "TASK_ID_INVALID" } });
  });
});
