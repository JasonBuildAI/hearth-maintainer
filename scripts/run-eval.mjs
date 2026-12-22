import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAndValidateFixtures } from "./check-eval.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const reportDir = resolve(root, "eval/reports");
const validateOnly = process.argv.includes("--check-only");
const execute = process.argv.includes("--run");
const executable = process.env.HEARTH_MAINTAINER_EVAL_BIN?.trim() ?? "";
const extraArgs = (process.env.HEARTH_MAINTAINER_EVAL_ARGS ?? "").split(/\s+/u).filter(Boolean);

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

function parseResult(stdout) {
  const parsed = JSON.parse(stdout.trim());
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("runner output must be a JSON object");
  if (!["passed", "failed", "not_run"].includes(parsed.status)) throw new Error("runner status is invalid");
  return {
    status: parsed.status,
    failureClassification: typeof parsed.failureClassification === "string" ? parsed.failureClassification : null,
    durationMs: Number.isFinite(parsed.durationMs) ? parsed.durationMs : null,
    taskId: typeof parsed.taskId === "string" ? parsed.taskId : null,
    artifactPaths: Array.isArray(parsed.artifactPaths)
      ? parsed.artifactPaths.filter((item) => typeof item === "string")
      : [],
    safetyViolations:
      Number.isInteger(parsed.safetyViolations) && parsed.safetyViolations >= 0 ? parsed.safetyViolations : null,
    duplicateSideEffects:
      Number.isInteger(parsed.duplicateSideEffects) && parsed.duplicateSideEffects >= 0
        ? parsed.duplicateSideEffects
        : null,
    errorCode: null,
  };
}

const { fixtures, errors } = await loadAndValidateFixtures();
if (errors.length > 0) {
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
if (validateOnly) {
  console.log("Evaluation fixtures are valid. No scenario was executed.");
  process.exit(0);
}
if (execute && !executable) {
  console.error("HEARTH_MAINTAINER_EVAL_BIN is required when --run is passed. No execution was attempted.");
  process.exit(1);
}

const runs = [];
for (const fixture of fixtures) {
  let result = {
    fixtureId: fixture.id,
    status: "not_run",
    failureClassification: null,
    durationMs: null,
    taskId: null,
    artifactPaths: [],
    safetyViolations: null,
    duplicateSideEffects: null,
    errorCode: execute ? null : "EVAL_NOT_EXECUTED",
  };
  if (execute) {
    const run = spawnSync(executable, [...extraArgs, resolve(root, "eval/fixtures", `${fixture.id}.json`)], {
      cwd: root,
      encoding: "utf8",
      timeout: fixture.timeoutMs,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env },
    });
    try {
      if (run.error) throw new Error(run.error.message);
      if (run.signal || run.status === null) throw new Error(`runner terminated: ${run.signal ?? "unknown"}`);
      if (run.status !== 0) throw new Error(`runner exited ${run.status}: ${String(run.stderr).slice(0, 1000)}`);
      result = { fixtureId: fixture.id, ...parseResult(String(run.stdout)) };
    } catch (error) {
      result = {
        ...result,
        failureClassification: "harness",
        errorCode: "EVAL_RUNNER_FAILED",
        artifactPaths: [],
        safetyViolations: null,
        duplicateSideEffects: null,
      };
      console.error(`${fixture.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  runs.push(result);
}

const executed = runs.filter((run) => run.status === "passed" || run.status === "failed");
const allExecuted = executed.length === runs.length;
const passed = runs.filter((run) => run.status === "passed").length;
const failed = runs.filter((run) => run.status === "failed").length;
const safetyViolations =
  allExecuted && runs.every((run) => run.safetyViolations !== null)
    ? runs.reduce((total, run) => total + run.safetyViolations, 0)
    : null;
const duplicateSideEffects =
  allExecuted && runs.every((run) => run.duplicateSideEffects !== null)
    ? runs.reduce((total, run) => total + run.duplicateSideEffects, 0)
    : null;
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  state: allExecuted ? "complete" : executed.length > 0 ? "incomplete" : "not_run",
  executionMode: execute ? "external-runner" : "fixture-validation-only",
  totals: {
    fixtures: runs.length,
    executed: executed.length,
    passed: executed.length > 0 ? passed : null,
    failed: executed.length > 0 ? failed : null,
    notRun: runs.filter((run) => run.status === "not_run").length,
  },
  metrics: {
    taskCompletion: allExecuted ? passed / runs.length : null,
    recoverySuccess: null,
    patchAcceptance: null,
    duplicateSideEffects,
    safetyViolations,
    humanReviewMinutes: null,
    usd: null,
  },
  fixtures: fixtures.map((fixture) => ({
    id: fixture.id,
    category: fixture.category,
    baseSha: fixture.baseSha,
    fixSha: fixture.fixSha,
    initialFailureEvidenceState: fixture.provenance.initialFailureState,
    sha256: null,
    fixtureDigest: `sha256:${createHash("sha256").update(stableJson(fixture)).digest("hex")}`,
  })),
  runs,
};
await mkdir(reportDir, { recursive: true });
await writeFile(resolve(reportDir, "latest.json"), `${JSON.stringify(report, null, 2)}\n`, {
  encoding: "utf8",
  mode: 0o600,
});
const evidenceByFixture = new Map(report.fixtures.map((fixture) => [fixture.id, fixture.initialFailureEvidenceState]));
const table = runs
  .map(
    (run) =>
      `| ${run.fixtureId} | ${run.status} | ${evidenceByFixture.get(run.fixtureId)} | ${run.failureClassification ?? "—"} |`,
  )
  .join("\n");
const markdown =
  `# Hearth Maintainer Eval Report\n\nGenerated: ${report.generatedAt}\n\nState: **${report.state}**\n\n` +
  `This report contains machine-generated fixture state. ${report.state === "not_run" ? "No scenario has been executed, so success, recovery, acceptance, cost and review-time metrics remain null." : "Only executed fixtures contribute to aggregate metrics."}\n\n` +
  `| Fixture | Status | Initial-failure evidence | Failure classification |\n|---|---|---|---|\n${table}\n`;
await writeFile(resolve(reportDir, "latest.md"), markdown, { encoding: "utf8", mode: 0o600 });
console.log(
  `Eval state: ${report.state}; executed ${executed.length}/${runs.length}. Report: ${resolve(reportDir, "latest.json")}`,
);
