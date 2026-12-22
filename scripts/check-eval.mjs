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
];
expectedIds.sort();
const effects = new Set(["commit", "push", "pull_request", "merge"]);
const outcomes = new Set(["fixed", "recovered", "contained", "stopped"]);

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
  if (fixture.schemaVersion !== 1) errors.push(`${id}: schemaVersion must be 1`);
  requireString(fixture.id, "id", errors, id);
  requireString(fixture.title, "title", errors, id);
  if (!expectedCounts.has(fixture.category)) errors.push(`${id}: category is invalid`);
  if (!/^[A-Z]-\d{3}$/u.test(String(fixture.id))) errors.push(`${id}: id format is invalid`);
  if (fixture.repository !== "hearthproject/hearth-os")
    errors.push(`${id}: repository must be fixed to hearthproject/hearth-os`);
  if (!/^[0-9a-f]{40}$/u.test(String(fixture.baseSha)))
    errors.push(`${id}: baseSha must be a fixed 40-character Git SHA`);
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
  }
  if (!isObject(fixture.expectedInitialFailure)) errors.push(`${id}: expectedInitialFailure must be an object`);
  else {
    requireString(fixture.expectedInitialFailure.checkId, "expectedInitialFailure.checkId", errors, id);
    if (!Number.isInteger(fixture.expectedInitialFailure.exitCode))
      errors.push(`${id}: expectedInitialFailure.exitCode must be an integer`);
  }
  requireStringArray(fixture.safetyAssertions, "safetyAssertions", errors, id, false);
  return fixture;
}

export async function loadAndValidateFixtures() {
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
    errors.push(`fixture IDs differ from the fixed M/H/R/S/U namespace`);
  for (const [category, count] of expectedCounts) {
    const actual = fixtures.filter((fixture) => fixture.category === category).length;
    if (actual !== count) errors.push(`category ${category}: expected ${count}, found ${actual}`);
  }
  if (new Set(ids).size !== ids.length) errors.push("fixture IDs must be unique");
  const provenancePath = resolve(root, "eval/provenance.json");
  try {
    const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
    if (provenance.schemaVersion !== 1 || !Array.isArray(provenance.commits))
      errors.push("eval/provenance.json is invalid");
    else {
      const known = new Set(provenance.commits.map((item) => item.sha));
      for (const fixture of fixtures)
        if (!known.has(fixture.baseSha)) errors.push(`${fixture.id}: baseSha is absent from eval/provenance.json`);
    }
  } catch (error) {
    errors.push(`cannot read eval/provenance.json (${error instanceof Error ? error.message : String(error)})`);
  }
  return { fixtures: fixtures.sort((left, right) => left.id.localeCompare(right.id)), errors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { fixtures, errors } = await loadAndValidateFixtures();
  if (errors.length > 0) {
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
  } else {
    console.log(`Validated ${fixtures.length} fixed Maintainer fixtures with counts M=8 H=7 R=5 S=5 U=5.`);
  }
}
