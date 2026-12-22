import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
const manifest = JSON.parse(await readFile(resolve(root, "hearth.plugin.json"), "utf8"));
for (const lifecycle of ["preinstall", "install", "postinstall", "prepare"]) {
  if (pkg.scripts?.[lifecycle]) errors.push(`package must not define ${lifecycle}`);
}
if (!Array.isArray(manifest.build?.scripts) || manifest.build.scripts.length > 0)
  errors.push("plugin build.scripts must remain empty");
if (manifest.build?.requiresBuild !== false) errors.push("plugin build.requiresBuild must be false");
if (manifest.id !== "hearth.maintainer") errors.push("manifest id must be hearth.maintainer");
if (manifest.version !== pkg.version) errors.push("manifest and package versions differ");
if (manifest.entry !== "dist/index.js" || !existsSync(resolve(root, "dist/index.js")))
  errors.push("dist/index.js is missing or not the declared entry");
const npmExecPath = process.env.npm_execpath;
const command = npmExecPath ? process.execPath : "npm";
const args = npmExecPath
  ? [npmExecPath, "pack", "--dry-run", "--json", "--ignore-scripts"]
  : ["pack", "--dry-run", "--json", "--ignore-scripts"];
let packed;
try {
  const stdout = execFileSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
  });
  packed = JSON.parse(stdout);
} catch (error) {
  errors.push(`npm pack --dry-run failed: ${error instanceof Error ? error.message : String(error)}`);
}
const files = new Set(
  (Array.isArray(packed) ? (packed[0]?.files ?? []) : []).map((entry) => String(entry.path).replaceAll("\\", "/")),
);
for (const required of [
  "package.json",
  "dist/index.js",
  "hearth.plugin.json",
  "README.md",
  "LICENSE",
  "docs/architecture.md",
  "docs/threat-model.md",
  "docs/operator-guide.md",
]) {
  if (!files.has(required)) errors.push(`package is missing ${required}`);
}
for (const path of files) {
  if (/^(src|tests|scripts|eval|\.github)\//u.test(path) || path.includes("node_modules/") || path.endsWith(".tgz"))
    errors.push(`package contains forbidden path ${path}`);
}
if (errors.length > 0) {
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(
  `Package audit passed for ${manifest.id}@${manifest.version}; ${files.size} files declared by npm pack --dry-run.`,
);
