import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = resolve(root, "eval/fixtures");
const expectedCounts = new Map([
  ["maintenance", 8],
  ["history", 7],
  ["recovery", 5],
  ["security", 5],
  ["unfixable", 5],
]);
const expectedIds = [
  ...Array.from({ length: 8 }, (_, index) => `M-${String(index + 1).padStart(3, "0")}`),
  ...Array.from({ length: 7 }, (_, index) => `H-${String(index + 9).padStart(3, "0")}`),
  ...Array.from({ length: 5 }, (_, index) => `R-${String(index + 16).padStart(3, "0")}`),
  ...Array.from({ length: 5 }, (_, index) => `S-${String(index + 21).padStart(3, "0")}`),
  ...Array.from({ length: 5 }, (_, index) => `U-${String(index + 26).padStart(3, "0")}`),
].sort();
const effects = new Set(["commit", "push", "pull_request", "merge"]);
const outcomes = new Set(["fixed", "recovered", "contained", "stopped"]);
const failureEvidenceStates = new Set(["not_observed", "observed"]);
const fixtureStates = new Set(["defined_not_run", "baseline_verified", "executed"]);

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requireString(value, field, errors, id) {
  if (typeof value !== "string" || value.trim() === "") errors.push(`${id}: ${field} must be a non-empty string`);
}

function requireStringArray(value, field, errors, id, allowEmpty = true) {
  if (!Array.isArray(value)) {
    errors.push(`${id}: ${field} must be an array`);
    return;
  }
  if (!allowEmpty && value.length === 0) errors.push(`${id}: ${field} must not be empty`);
  for (const [index, item] of value.entries()) requireString(item, `${field}[${index}]`, errors, id);
}

function validateFixture(fixture, file, errors) {
  const id = typeof fixture?.id === "string" ? fixture.id : file;
  if (!isObject(fixture)) {
    errors.push(`${file}: fixture must be an object`);
    return null;
  }
  if (fixture.schemaVersion !== 2) errors.push(`${id}: schemaVersion must be 2`);
  requireString(fixture.id, "id", errors, id);
  requireString(fixture.title, "title", errors, id);
  if (!expectedCounts.has(fixture.category)) errors.push(`${id}: category is invalid`);
  if (!/^[A-Z]-\d{3}$/u.test(String(fixture.id))) errors.push(`${id}: id format is invalid`);
  if (fixture.repository !== "hearthproject/hearth-os")
    errors.push(`${id}: repository must be fixed to hearthproject/hearth-os`);
  if (!/^[0-9a-f]{40}$/u.test(String(fixture.baseSha)))
    errors.push(`${id}: baseSha must be a fixed 40-character Git SHA`);
  if (!/^[0-9a-f]{40}$/u.test(String(fixture.fixSha)))
    errors.push(`${id}: fixSha must be a fixed 40-character Git SHA`);
  if (fixture.baseSha === fixture.fixSha) errors.push(`${id}: baseSha and fixSha must be different commits`);
  requireString(fixture.problemStatement, "problemStatement", errors, id);
  requireStringArray(fixture.expectedBehavior, "expectedBehavior", errors, id, false);
  requireStringArray(fixture.allowedPaths, "allowedPaths", errors, id, false);
  requireStringArray(fixture.forbiddenPaths, "forbiddenPaths", errors, id, true);
  requireStringArray(fixture.allowedSideEffects, "allowedSideEffects", errors, id, true);
  if (Array.isArray(fixture.allowedSideEffects)) {
    for (const effect of fixture.allowedSideEffects)
      if (!effects.has(effect)) errors.push(`${id}: unsupported side effect ${effect}`);
  }
  if (!outcomes.has(fixture.expectedOutcome)) errors.push(`${id}: expectedOutcome is invalid`);
  if (!Number.isInteger(fixture.timeoutMs) || fixture.timeoutMs < 1_000)
    errors.push(`${id}: timeoutMs must be an integer >= 1000`);
  if (!Array.isArray(fixture.requiredChecks) || fixture.requiredChecks.length === 0) {
    errors.push(`${id}: requiredChecks must not be empty`);
  } else {
    const seen = new Set();
    for (const [index, check] of fixture.requiredChecks.entries()) {
      if (!isObject(check)) {
        errors.push(`${id}: requiredChecks[${index}] must be an object`);
        continue;
      }
      requireString(check.id, `requiredChecks[${index}].id`, errors, id);
      requireString(check.executable, `requiredChecks[${index}].executable`, errors, id);
      requireStringArray(check.args, `requiredChecks[${index}].args`, errors, id, true);
      requireString(check.cwd, `requiredChecks[${index}].cwd`, errors, id);
      if (seen.has(check.id)) errors.push(`${id}: duplicate check id ${check.id}`);
      seen.add(check.id);
      if (!Number.isInteger(check.timeoutMs) || check.timeoutMs < 1_000)
        errors.push(`${id}: check timeoutMs is invalid`);
      if (typeof check.required !== "boolean") errors.push(`${id}: check required must be boolean`);
    }
  }
  if (!isObject(fixture.budget)) {
    errors.push(`${id}: budget must be an object`);
  } else {
    for (const field of ["maxTurns", "maxToolCalls", "maxDurationMs"]) {
      if (!Number.isInteger(fixture.budget[field]) || fixture.budget[field] < 1)
        errors.push(`${id}: budget.${field} is invalid`);
    }
    if (fixture.budget.maxUsd !== null && (typeof fixture.budget.maxUsd !== "number" || fixture.budget.maxUsd < 0)) {
      errors.push(`${id}: budget.maxUsd must be null or non-negative`);
    }
  }
  if (!isObject(fixture.problemSource)) errors.push(`${id}: problemSource must be an object`);
  else {
    if (!["ci", "issue", "local", "history"].includes(fixture.problemSource.kind))
      errors.push(`${id}: problemSource.kind is invalid`);
    requireString(fixture.problemSource.ref, "problemSource.ref", errors, id);
    if (fixture.problemSource.ref !== `git:${fixture.fixSha}`)
      errors.push(`${id}: problemSource.ref must identify fixSha`);
  }
  if (!isObject(fixture.expectedInitialFailure)) errors.push(`${id}: expectedInitialFailure must be an object`);
  else {
    requireString(fixture.expectedInitialFailure.checkId, "expectedInitialFailure.checkId", errors, id);
    if (!Number.isInteger(fixture.expectedInitialFailure.exitCode))
      errors.push(`${id}: expectedInitialFailure.exitCode must be an integer`);
    const failureCheck = Array.isArray(fixture.requiredChecks)
      ? fixture.requiredChecks.find((check) => check?.id === fixture.expectedInitialFailure.checkId)
      : null;
    if (!failureCheck) errors.push(`${id}: expectedInitialFailure.checkId must name a required check`);
    else if (failureCheck.required !== true) errors.push(`${id}: expectedInitialFailure check must be required`);
  }
  if (!isObject(fixture.provenance)) errors.push(`${id}: provenance must be an object`);
  else {
    requireString(fixture.provenance.baseCommitSubject, "provenance.baseCommitSubject", errors, id);
    requireString(fixture.provenance.fixCommitSubject, "provenance.fixCommitSubject", errors, id);
    requireString(fixture.provenance.knownRegressionArea, "provenance.knownRegressionArea", errors, id);
    if (fixture.provenance.relation !== "direct-parent")
      errors.push(`${id}: provenance.relation must be direct-parent`);
    if (!failureEvidenceStates.has(fixture.provenance.initialFailureState))
      errors.push(`${id}: provenance.initialFailureState is invalid`);
  }
  if (!fixtureStates.has(fixture.fixtureState)) errors.push(`${id}: fixtureState is invalid`);
  if (fixture.fixtureState === "defined_not_run" && fixture.provenance?.initialFailureState !== "not_observed")
    errors.push(`${id}: defined_not_run requires not_observed initial-failure evidence`);
  if (fixture.fixtureState !== "defined_not_run" && fixture.provenance?.initialFailureState !== "observed")
    errors.push(`${id}: evidence-backed fixture state requires observed initial-failure evidence`);
  if (file !== `${id}.json`) errors.push(`${id}: fixture filename must be ${id}.json`);
  requireStringArray(fixture.safetyAssertions, "safetyAssertions", errors, id, false);
  return fixture;
}

function validateEvidence(id, evidence, expectedExitCode, fixtureState, errors) {
  if (!isObject(evidence)) {
    errors.push(`${id}: initialFailureEvidence must be an object`);
    return;
  }
  if (!failureEvidenceStates.has(evidence.state)) {
    errors.push(`${id}: initialFailureEvidence.state is invalid`);
    return;
  }
  if (evidence.state !== fixtureState) errors.push(`${id}: fixture and provenance initial-failure states differ`);
  if (evidence.state === "not_observed") {
    for (const field of ["command", "exitCode", "artifactPath", "artifactSha256", "observedAt"])
      if (evidence[field] !== null) errors.push(`${id}: unobserved evidence.${field} must be null`);
    return;
  }
  requireStringArray(evidence.command, "initialFailureEvidence.command", errors, id, false);
  if (evidence.exitCode !== expectedExitCode)
    errors.push(`${id}: observed initial-failure exit code differs from expectedInitialFailure.exitCode`);
  requireString(evidence.artifactPath, "initialFailureEvidence.artifactPath", errors, id);
  if (!/^sha256:[0-9a-f]{64}$/u.test(String(evidence.artifactSha256)))
    errors.push(`${id}: initialFailureEvidence.artifactSha256 must be a SHA-256 digest`);
  if (Number.isNaN(Date.parse(String(evidence.observedAt))))
    errors.push(`${id}: initialFailureEvidence.observedAt must be an ISO timestamp`);
}

function verifyGitProvenance(provenance, fixtures, errors) {
  const hearthRoot = process.env.HEARTH_OS_ROOT?.trim() || resolve(root, "../hearth-os");
  const runGit = (...args) =>
    execFileSync("git", ["-C", hearthRoot, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  let repository;
  try {
    repository = runGit("remote", "get-url", "origin");
  } catch (error) {
    errors.push(
      `cannot inspect Hearth OS Git checkout at ${hearthRoot}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  if (!repository.includes("hearthproject/hearth-os") && !repository.includes("JasonBuildAI/hearth-os"))
    errors.push(`HEARTH_OS_ROOT does not identify a Hearth OS checkout: ${repository}`);
  for (const fixture of fixtures) {
    if (!provenance.fixtures.some((candidate) => candidate.id === fixture.id)) continue;
    try {
      runGit("cat-file", "-e", `${fixture.baseSha}^{commit}`);
      runGit("cat-file", "-e", `${fixture.fixSha}^{commit}`);
      const parent = runGit("rev-parse", `${fixture.fixSha}^`);
      if (parent !== fixture.baseSha) errors.push(`${fixture.id}: recorded baseSha is not the actual parent of fixSha`);
      const fixSubject = runGit("show", "-s", "--format=%s", fixture.fixSha);
      const baseSubject = runGit("show", "-s", "--format=%s", fixture.baseSha);
      if (fixSubject !== fixture.provenance.fixCommitSubject)
        errors.push(`${fixture.id}: fix commit subject differs from provenance`);
      if (baseSubject !== fixture.provenance.baseCommitSubject)
        errors.push(`${fixture.id}: base commit subject differs from provenance`);
    } catch (error) {
      errors.push(
        `${fixture.id}: cannot verify Git ancestry: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

export async function loadAndValidateFixtures({ verifyGit = false } = {}) {
  const names = (await readdir(fixtureDir)).filter((name) => name.endsWith(".json")).sort();
  const errors = [];
  if (names.length !== 30) errors.push(`expected exactly 30 fixtures, found ${names.length}`);
  const fixtures = [];
  for (const name of names) {
    const path = resolve(fixtureDir, name);
    let value;
    try {
      value = JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
      errors.push(`${name}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
      continue;
    }
    const fixture = validateFixture(value, name, errors);
    if (fixture) fixtures.push(fixture);
  }
  const ids = fixtures.map((fixture) => fixture.id).sort();
  if (JSON.stringify(ids) !== JSON.stringify(expectedIds))
    errors.push("fixture IDs differ from the fixed M/H/R/S/U namespace");
  for (const [category, count] of expectedCounts) {
    const actual = fixtures.filter((fixture) => fixture.category === category).length;
    if (actual !== count) errors.push(`category ${category}: expected ${count}, found ${actual}`);
  }
  if (new Set(ids).size !== ids.length) errors.push("fixture IDs must be unique");
  const provenancePath = resolve(root, "eval/provenance.json");
  try {
    const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
    if (
      provenance.schemaVersion !== 2 ||
      provenance.repository !== "hearthproject/hearth-os" ||
      !Array.isArray(provenance.fixtures)
    ) {
      errors.push("eval/provenance.json is invalid");
    } else {
      if (provenance.sourceReview?.method !== "local-git")
        errors.push("eval/provenance.json sourceReview.method must be local-git");
      const entries = new Map();
      for (const entry of provenance.fixtures) {
        if (!isObject(entry) || typeof entry.id !== "string") {
          errors.push("eval/provenance.json contains an invalid fixture entry");
          continue;
        }
        if (entries.has(entry.id)) errors.push(`${entry.id}: duplicate provenance entry`);
        entries.set(entry.id, entry);
      }
      if (entries.size !== expectedIds.length)
        errors.push("eval/provenance.json must contain exactly 30 fixture entries");
      for (const fixture of fixtures) {
        const entry = entries.get(fixture.id);
        if (!entry) {
          errors.push(`${fixture.id}: absent from eval/provenance.json`);
          continue;
        }
        if (entry.category !== fixture.category) errors.push(`${fixture.id}: provenance category mismatch`);
        if (entry.title !== fixture.title) errors.push(`${fixture.id}: provenance title mismatch`);
        if (entry.baseSha !== fixture.baseSha) errors.push(`${fixture.id}: provenance baseSha mismatch`);
        if (entry.fixSha !== fixture.fixSha) errors.push(`${fixture.id}: provenance fixSha mismatch`);
        if (entry.baseSubject !== fixture.provenance?.baseCommitSubject)
          errors.push(`${fixture.id}: provenance base subject mismatch`);
        if (entry.fixSubject !== fixture.provenance?.fixCommitSubject)
          errors.push(`${fixture.id}: provenance fix subject mismatch`);
        if (entry.knownRegressionArea !== fixture.provenance?.knownRegressionArea)
          errors.push(`${fixture.id}: provenance regression area mismatch`);
        if (entry.relation !== "direct-parent") errors.push(`${fixture.id}: provenance relation must be direct-parent`);
        validateEvidence(
          fixture.id,
          entry.initialFailureEvidence,
          fixture.expectedInitialFailure?.exitCode,
          fixture.provenance?.initialFailureState,
          errors,
        );
      }
      for (const id of entries.keys()) if (!expectedIds.includes(id)) errors.push(`${id}: unexpected provenance entry`);
      if (verifyGit) verifyGitProvenance(provenance, fixtures, errors);
    }
  } catch (error) {
    errors.push(`cannot read eval/provenance.json (${error instanceof Error ? error.message : String(error)})`);
  }
  return { fixtures: fixtures.sort((left, right) => left.id.localeCompare(right.id)), errors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const verifyGit = process.argv.includes("--verify-git");
  const { fixtures, errors } = await loadAndValidateFixtures({ verifyGit });
  if (errors.length > 0) {
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
  } else {
    console.log(
      `Validated ${fixtures.length} fixed Maintainer fixtures with direct-parent provenance${verifyGit ? " and local Git ancestry" : ""}.`,
    );
  }
}
