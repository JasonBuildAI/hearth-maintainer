import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { EvidenceEntryV1 } from "../contracts.js";
import { MaintainerError } from "../errors.js";
import { assertWithin } from "../security/path-safety.js";
import { redactSecrets } from "../security/redaction.js";
import { nowIso, sha256, stableJson } from "../utils.js";

export interface EvidenceStoreOptions {
  outDir: string;
  taskId: string;
  runId: string | null;
  maxBytes: number;
}

export class EvidenceStore {
  private readonly root: string;
  private readonly index: string;

  constructor(private readonly options: EvidenceStoreOptions) {
    if (!options.taskId.trim()) throw new MaintainerError("TASK_CONTEXT_REQUIRED", "写证据需要 taskId");
    this.root = join(options.outDir, "maintainer-evidence");
    mkdirSync(this.root, { recursive: true });
    this.index = join(this.root, "index.json");
  }

  async record(input: {
    kind: EvidenceEntryV1["kind"];
    title: string;
    content: string;
    summary?: string;
    metadata?: Record<string, unknown>;
  }): Promise<EvidenceEntryV1> {
    const redacted = redactSecrets(input.content);
    const size = Buffer.byteLength(redacted, "utf8");
    if (size > this.options.maxBytes) {
      throw new MaintainerError("EVIDENCE_TOO_LARGE", "证据超过配置上限", { size, max: this.options.maxBytes }, 413);
    }
    const digest = sha256(redacted);
    const id = digest.slice(7, 23);
    const artifactPath = join(this.root, `${input.kind}-${id}.json`);
    assertWithin(this.root, artifactPath, "EVIDENCE_PATH_ESCAPE");
    const hasExisting = existsSync(artifactPath);
    const entry: EvidenceEntryV1 = {
      schemaVersion: 1,
      id,
      taskId: this.options.taskId,
      runId: this.options.runId,
      kind: input.kind,
      title: input.title.slice(0, 300),
      createdAt: nowIso(),
      sha256: digest,
      artifactPath,
      summary: redactSecrets(input.summary ?? input.content).slice(0, 1_000),
      metadata: JSON.parse(redactSecrets(stableJson(input.metadata ?? {}))) as EvidenceEntryV1["metadata"],
    };
    if (!hasExisting) {
      atomicWrite(artifactPath, `${JSON.stringify({ entry, content: redacted }, null, 2)}\n`);
    }
    const entries = this.readIndex();
    if (!entries.some((candidate) => candidate.sha256 === digest && candidate.artifactPath === artifactPath)) {
      entries.push(entry);
      atomicWrite(
        this.index,
        `${JSON.stringify({ schemaVersion: 1, taskId: this.options.taskId, updatedAt: nowIso(), entries }, null, 2)}\n`,
      );
    }
    return entry;
  }

  list(): EvidenceEntryV1[] {
    return this.readIndex();
  }

  exportBundle(): { path: string; sha256: string; entries: EvidenceEntryV1[] } {
    const entries = this.readIndex();
    const bundle = {
      schemaVersion: 1,
      taskId: this.options.taskId,
      generatedAt: nowIso(),
      entries,
      artifactHashes: entries.map((entry) => ({ path: entry.artifactPath, sha256: entry.sha256 })),
    };
    const serialized = `${JSON.stringify(bundle, null, 2)}\n`;
    const path = join(this.options.outDir, "maintenance-evidence.json");
    atomicWrite(path, serialized);
    return { path, sha256: sha256(serialized), entries };
  }

  private readIndex(): EvidenceEntryV1[] {
    if (!existsSync(this.index)) return [];
    try {
      const value = JSON.parse(readFileSync(this.index, "utf8")) as { entries?: unknown };
      return Array.isArray(value.entries) ? (value.entries as EvidenceEntryV1[]) : [];
    } catch {
      return [];
    }
  }
}

export function evidenceDigest(content: string): string {
  return `sha256:${createHash("sha256").update(redactSecrets(content)).digest("hex")}`;
}

function atomicWrite(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(temporary, content, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}
