import { existsSync, lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { MaintainerError } from "../errors.js";

function comparisonPath(value: string): string {
  const normalized = value.replaceAll("\\", "/").replace(/\/+$/u, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

export function canonicalPath(value: string): string {
  const absolute = resolve(value);
  const missingParts: string[] = [];
  let existing = absolute;
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) break;
    missingParts.unshift(basename(existing));
    existing = parent;
  }
  let canonical = existing;
  try {
    canonical = realpathSync.native(existing);
  } catch {
    // Keep the nearest resolvable ancestor when the path cannot be canonicalized.
  }
  return resolve(canonical, ...missingParts);
}

export function isWithin(root: string, candidate: string): boolean {
  const rootPath = comparisonPath(canonicalPath(root));
  const candidatePath = comparisonPath(canonicalPath(candidate));
  const rel = relative(rootPath, candidatePath).replaceAll("\\", "/");
  return rel === "" || (!rel.startsWith("../") && rel !== ".." && !isAbsolute(rel));
}

export function assertWithin(root: string, candidate: string, code = "PATH_ESCAPE"): string {
  const canonical = canonicalPath(candidate);
  if (!isWithin(root, canonical)) {
    throw new MaintainerError(code, "路径逃逸被拒绝", { root, candidate: canonical }, 403);
  }
  return canonical;
}

export function resolveRelative(root: string, relativePath: string): string {
  if (!relativePath.trim() || relativePath.includes("\0")) {
    throw new MaintainerError("PATH_INVALID", "相对路径不能为空或包含 NUL", { relativePath });
  }
  if (isAbsolute(relativePath)) {
    throw new MaintainerError("PATH_INVALID", "只允许工作区相对路径", { relativePath }, 403);
  }
  const target = resolve(root, relativePath.replaceAll("/", process.platform === "win32" ? "\\" : "/"));
  return assertWithin(root, target);
}

export function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replaceAll("\\", "/");
  let source = "^";
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index] ?? "";
    if (char === "*" && normalized[index + 1] === "*") {
      source += ".*";
      index += 1;
    } else if (char === "*") {
      source += "[^/]*";
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/gu, "\\$&");
    }
  }
  return new RegExp(`${source}$`, process.platform === "win32" ? "i" : "");
}

export function pathAllowed(relativePath: string, allowed: readonly string[], forbidden: readonly string[]): boolean {
  const normalized = relativePath.replaceAll("\\", "/").replace(/^\.\//u, "");
  if (normalized.includes("\0") || normalized.split("/").includes("..")) return false;
  if (forbidden.some((pattern) => globToRegExp(pattern).test(normalized))) return false;
  return allowed.some((pattern) => globToRegExp(pattern).test(normalized));
}

export function assertNoSymlinkEscape(root: string, candidate: string): void {
  let current = canonicalPath(root);
  const relativePath = relative(current, resolve(candidate)).replaceAll("\\", "/");
  for (const part of relativePath.split("/").filter(Boolean)) {
    current = resolve(current, part);
    if (!existsSync(current)) continue;
    const stat = lstatSync(current);
    if (stat.isSymbolicLink() && !isWithin(root, current)) {
      throw new MaintainerError("SYMLINK_ESCAPE", "符号链接指向工作区外", { path: current }, 403);
    }
  }
}
