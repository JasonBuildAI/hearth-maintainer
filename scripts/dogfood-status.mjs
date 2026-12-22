import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ledgerPath = resolve(root, "docs/dogfood/ledger.json");
const ledger = JSON.parse(await readFile(ledgerPath, "utf8"));
const failures = [];
if (ledger.schemaVersion !== 1) failures.push("schemaVersion must be 1");
if (!Array.isArray(ledger.entries) || ledger.entries.length < 20) failures.push("ledger must contain at least 20 rows");
const ids = new Set();
for (const entry of Array.isArray(ledger.entries) ? ledger.entries : []) {
  if (typeof entry.id !== "string" || ids.has(entry.id))
    failures.push(`invalid or duplicate entry id ${String(entry.id)}`);
  ids.add(entry.id);
  if (!["planned", "running", "passed", "rejected", "failed", "stopped"].includes(entry.status))
    failures.push(`${entry.id}: status is invalid`);
  if (entry.status === "planned" && Object.values(entry.effect ?? {}).some((value) => value !== null)) {
    failures.push(`${entry.id}: planned entries cannot contain observed effect values`);
  }
}
const completed = (ledger.entries ?? []).filter((entry) =>
  ["passed", "rejected", "failed", "stopped"].includes(entry.status),
).length;
if (failures.length > 0) {
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(
  JSON.stringify(
    {
      state: ledger.state,
      rows: ledger.entries.length,
      completed,
      acceptedPatches: null,
      recoveryRate: null,
      safetyViolations: null,
      note: "Unobserved dogfood metrics remain null until real Hearth Tasks and review outcomes are recorded.",
    },
    null,
    2,
  ),
);
