import { redactSecrets } from "./redaction.js";

export function capText(value: string, limit: number): string {
  if (Buffer.byteLength(value, "utf8") <= limit) return value;
  const buffer = Buffer.from(value, "utf8").subarray(0, Math.max(0, limit));
  return `${buffer.toString("utf8").replace(/\uFFFD$/u, "")}\n[OUTPUT TRUNCATED at ${limit} bytes]`;
}

export function safeOutput(value: string, limit: number): string {
  return capText(redactSecrets(value), limit);
}

export function filteredEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const allowedExact = new Set([
    "PATH",
    "Path",
    "PATHEXT",
    "SystemRoot",
    "SYSTEMROOT",
    "WINDIR",
    "COMSPEC",
    "TEMP",
    "TMP",
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "CI",
    "NO_COLOR",
    "FORCE_COLOR",
    "NODE_ENV",
  ]);
  const output: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (allowedExact.has(key) || key.startsWith("npm_") || key.startsWith("NPM_") || key.startsWith("HEARTH_"))
      output[key] = value;
  }
  output.GIT_TERMINAL_PROMPT = "0";
  output.GCM_INTERACTIVE = "Never";
  return output;
}
