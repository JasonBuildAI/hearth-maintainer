import { createHash } from "node:crypto";
import { MaintainerError } from "./errors.js";
import type { JsonObject, JsonValue } from "./hearth-api.js";

export function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function objectValue(value: unknown): Record<string, unknown> {
  return isObject(value) ? value : {};
}

export function stringValue(value: unknown, name: string, max = 50_000): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new MaintainerError("INPUT_REQUIRED", `${name} 必须是非空字符串`, { field: name });
  }
  const normalized = value.trim();
  if (normalized.length > max) {
    throw new MaintainerError("INPUT_TOO_LARGE", `${name} 不能超过 ${max} 个字符`, { field: name, max });
  }
  return normalized;
}

export function optionalString(value: unknown, max = 50_000): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized ? normalized.slice(0, max) : null;
}

export function stringArray(value: unknown, maxItems = 100): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ].slice(0, maxItems);
}

export function numberValue(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.floor(number))) : fallback;
}

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (isObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function sha256(value: string | Buffer): string {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

export function hashJson(value: unknown): string {
  return sha256(stableJson(value));
}

export function shortHash(value: unknown, length = 16): string {
  return hashJson(value).slice("sha256:".length, "sha256:".length + length);
}

export function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function asJsonObject(value: unknown): JsonObject {
  return jsonClone(isObject(value) ? value : {}) as JsonObject;
}

export function asJsonValue(value: unknown): JsonValue {
  return jsonClone(value ?? null) as JsonValue;
}

export function parseJson<T>(value: string, code = "INVALID_JSON"): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new MaintainerError(code, "JSON 数据结构无效");
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error("cancelled"));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error("cancelled"));
    };
    signal?.addEventListener("abort", abort, { once: true });
    void Promise.resolve().then(() => {
      if (!signal?.aborted) return;
      clearTimeout(timer);
      abort();
    });
  });
}
