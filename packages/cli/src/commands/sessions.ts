import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ApiError } from "../client.ts";
import type { AppContext } from "../context.ts";
import { requireClient, setExit } from "../context.ts";
import { EXIT } from "../exit.ts";
import { fetchAllArtifacts } from "./list.ts";
import { getAdapter, type SessionFact } from "../sessions/index.ts";
import { createVersionResolver } from "../sessions/installed-version.ts";
import {
  createLocalSkillResolver,
  isLocalSkillName,
  toLocalSkillFact,
  type LocalSkillFact,
  type LocalSkillResolution,
} from "../sessions/local-skills.ts";
import { buildSessionRecords, type SessionRecord } from "../sessions/records.ts";
import type { SessionSummary } from "../sessions/summary.ts";

const BATCH = 1000;
const LOCAL_BATCH = 500;
const RECORD_BATCH = 200;

export type SessionsImportFlags = {
  harness?: string;
  root?: string;
  since?: string;
  dryRun?: boolean;
  /** session-fact-model: send no model in any fact. */
  noModel?: boolean;
  /** skill-value-evidence: also collect local (unregistered) skills as local_facts. */
  includeLocal?: boolean;
  /** session-records: also collect one record per session and send it. */
  includeSessions?: boolean;
};

/** Native journals for Claude Code and Qwen; OpenCode uses explicit exports. */
function defaultRoot(harness: string): string | null {
  const env = process.env.SKILLFORGE_SESSIONS_ROOT;
  if (env && env.trim()) return path.resolve(env.trim());
  if (harness === "qwen") return path.join(os.homedir(), ".qwen", "projects");
  return harness === "claude-code" ? path.join(os.homedir(), ".claude", "projects") : null;
}

function resolveRoot(flags: SessionsImportFlags, harness: string): string | null {
  if (flags.root) return path.resolve(flags.root);
  return defaultRoot(harness);
}

const NO_ROOT: Record<string, string> = {
  opencode:
    "OpenCode sessions are read from exports: run `opencode export <session-id> > <dir>/<session-id>.json` for the sessions to count, then pass --root <dir>",
};

type Uploaded = {
  accepted: number;
  duplicates: number;
  unknown: number;
  rejected: number;
};

type ShadowCounters = {
  accepted: number;
  duplicates: number;
  matched: number;
  rejected: number;
};

type RecordUploaded = {
  accepted: number;
  updated: number;
  rejected: number;
};

type UploadResult = Uploaded & { shadow?: ShadowCounters; records?: RecordUploaded };

type Collected = {
  sessions: number;
  invocations: number;
  skipped_lines: number;
  skipped_unknown: number;
  facts: SessionFact[];
  local_facts?: LocalSkillFact[];
  records?: SessionRecord[];
};

function emptyUploaded(): Uploaded {
  return { accepted: 0, duplicates: 0, unknown: 0, rejected: 0 };
}

function emptyShadow(): ShadowCounters {
  return { accepted: 0, duplicates: 0, matched: 0, rejected: 0 };
}

function emptyRecordUploaded(): RecordUploaded {
  return { accepted: 0, updated: 0, rejected: 0 };
}

function addUploaded(a: Uploaded, b: Uploaded): Uploaded {
  return {
    accepted: a.accepted + b.accepted,
    duplicates: a.duplicates + b.duplicates,
    unknown: a.unknown + b.unknown,
    rejected: a.rejected + b.rejected,
  };
}

function addShadow(a: ShadowCounters, b: ShadowCounters): ShadowCounters {
  return {
    accepted: a.accepted + b.accepted,
    duplicates: a.duplicates + b.duplicates,
    matched: a.matched + b.matched,
    rejected: a.rejected + b.rejected,
  };
}

function addRecordUploaded(a: RecordUploaded, b: RecordUploaded): RecordUploaded {
  return {
    accepted: a.accepted + b.accepted,
    updated: a.updated + b.updated,
    rejected: a.rejected + b.rejected,
  };
}

function requireSessionsClient(
  ctx: AppContext,
): { client: ReturnType<typeof requireClient>["client"]; token: string | undefined } | null {
  try {
    const r = requireClient(ctx);
    return { client: r.client, token: r.token };
  } catch (e) {
    if (e instanceof ApiError) {
      ctx.out.error(e.message);
      setExit(e.exitCode);
      return null;
    }
    throw e;
  }
}

function collectSessionFacts(
  files: string[],
  adapter: {
    parse: (file: string) => {
      sessions: number;
      invocations: number;
      skipped_lines: number;
      facts: SessionFact[];
      summaries?: SessionSummary[];
    };
  },
  skillNames: Set<string>,
  sinceMs: number | null,
  /** session-fact-model: false with --no-model. */
  withModel: boolean,
  /** session-fact-installed-version: the installed version of a fact, or null. */
  installedVersion: (fact: SessionFact) => string | null,
  /** skill-value-evidence: when set, unknown registry names may become local_facts. */
  localResolver: ((project: string | undefined, name: string) => LocalSkillResolution) | null,
  includeSessions: boolean,
): Collected {
  let sessions = 0;
  let invocations = 0;
  let skipped_lines = 0;
  let skipped_unknown = 0;
  const facts: SessionFact[] = [];
  const local_facts: LocalSkillFact[] = [];
  const summaries: SessionSummary[] = [];

  for (const file of files) {
    const parsed = adapter.parse(file);
    sessions += parsed.sessions;
    invocations += parsed.invocations;
    skipped_lines += parsed.skipped_lines;
    if (parsed.summaries) summaries.push(...parsed.summaries);
    for (const f of parsed.facts) {
      if (sinceMs !== null) {
        const t = Date.parse(f.used_at);
        if (!Number.isFinite(t) || t < sinceMs) continue;
      }
      if (!skillNames.has(f.skill)) {
        skipped_unknown++;
        if (localResolver && isLocalSkillName(f.skill)) {
          local_facts.push(
            toLocalSkillFact(f, localResolver(f.project, f.skill).fingerprint, withModel),
          );
        }
        continue;
      }
      facts.push({
        skill: f.skill,
        session_key: f.session_key,
        used_at: f.used_at,
        verification: f.verification,
        ...(f.basis ? { basis: f.basis } : {}),
        ...(withModel && f.model ? { model: f.model } : {}),
        version: installedVersion(f),
      });
    }
  }
  return {
    sessions,
    invocations,
    skipped_lines,
    skipped_unknown,
    facts,
    ...(localResolver ? { local_facts } : {}),
    ...(includeSessions
      ? {
          records: buildSessionRecords(
            summaries,
            {
              skillNames,
              noModel: !withModel,
              includeLocal: Boolean(localResolver),
              localResolver,
            },
            sinceMs,
          ),
        }
      : {}),
  };
}

function printDryRun(ctx: AppContext, filesCount: number, collected: Collected): void {
  const uploaded = emptyUploaded();
  if (ctx.out.json) {
    ctx.out.printJson({
      files: filesCount,
      sessions: collected.sessions,
      invocations: collected.invocations,
      facts: collected.facts,
      ...(collected.local_facts ? { local_facts: collected.local_facts } : {}),
      ...(collected.records ? { records: collected.records } : {}),
      skipped_unknown: collected.skipped_unknown,
      skipped_lines: collected.skipped_lines,
      uploaded,
    });
  } else {
    const local =
      collected.local_facts !== undefined ? ` local_facts=${collected.local_facts.length}` : "";
    const records = collected.records !== undefined ? ` records=${collected.records.length}` : "";
    ctx.out.write(
      `files=${filesCount} sessions=${collected.sessions} invocations=${collected.invocations} facts=${collected.facts.length} skipped_unknown=${collected.skipped_unknown} skipped_lines=${collected.skipped_lines}${local}${records}`,
    );
  }
}

function asCount(value: unknown): number {
  return Number(value ?? 0);
}

function shadowFrom(data: unknown): ShadowCounters {
  const raw =
    data && typeof data === "object" && "shadow" in data
      ? (data as { shadow?: unknown }).shadow
      : undefined;
  const s = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    accepted: asCount(s.accepted),
    duplicates: asCount(s.duplicates),
    matched: asCount(s.matched),
    rejected: asCount(s.rejected),
  };
}

async function uploadSessionFacts(
  client: ReturnType<typeof requireClient>["client"],
  harness: string,
  facts: SessionFact[],
  localFacts?: LocalSkillFact[],
): Promise<UploadResult> {
  const includeLocal = localFacts !== undefined;
  const locals = localFacts ?? [];
  const total = includeLocal ? Math.max(facts.length, locals.length) : facts.length;
  if (total === 0) {
    return includeLocal ? { ...emptyUploaded(), shadow: emptyShadow() } : emptyUploaded();
  }

  let uploaded = emptyUploaded();
  let shadow = emptyShadow();
  const batchSize = includeLocal ? LOCAL_BATCH : BATCH;
  for (let i = 0; i < total; i += batchSize) {
    const body: { source: string; facts: SessionFact[]; local_facts?: LocalSkillFact[] } = {
      source: harness,
      facts: facts.slice(i, i + batchSize),
    };
    if (includeLocal) body.local_facts = locals.slice(i, i + batchSize);
    const res = await client.request("POST", "/api/v1/me/session-facts", { body });
    if (!res.ok) {
      throw client.errorFromResult(res);
    }
    const data = res.data as Uploaded;
    uploaded = addUploaded(uploaded, {
      accepted: asCount(data.accepted),
      duplicates: asCount(data.duplicates),
      unknown: asCount(data.unknown),
      rejected: asCount(data.rejected),
    });
    if (includeLocal) shadow = addShadow(shadow, shadowFrom(res.data));
  }
  return includeLocal ? { ...uploaded, shadow } : uploaded;
}

type RecordsUpload = { supported: true; counts: RecordUploaded } | { supported: false };

async function uploadSessionRecords(
  client: ReturnType<typeof requireClient>["client"],
  harness: string,
  records: SessionRecord[],
): Promise<RecordsUpload> {
  if (records.length === 0) return { supported: true, counts: emptyRecordUploaded() };
  let counts = emptyRecordUploaded();
  for (let i = 0; i < records.length; i += RECORD_BATCH) {
    const res = await client.request("POST", "/api/v1/me/session-records", {
      body: { source: harness, records: records.slice(i, i + RECORD_BATCH) },
    });
    if (res.status === 404) return { supported: false };
    if (!res.ok) throw client.errorFromResult(res);
    const data = (res.data && typeof res.data === "object" ? res.data : {}) as Record<
      string,
      unknown
    >;
    counts = addRecordUploaded(counts, {
      accepted: asCount(data.accepted),
      updated: asCount(data.updated),
      rejected: asCount(data.rejected),
    });
  }
  return { supported: true, counts };
}

function printUploadSummary(
  ctx: AppContext,
  filesCount: number,
  collected: Collected,
  uploaded: UploadResult,
): void {
  const summary = {
    files: filesCount,
    sessions: collected.sessions,
    invocations: collected.invocations,
    facts: collected.facts.length,
    skipped_unknown: collected.skipped_unknown,
    skipped_lines: collected.skipped_lines,
    uploaded,
    ...(collected.local_facts ? { local_facts: collected.local_facts } : {}),
    ...(collected.records ? { records: collected.records.length } : {}),
  };
  if (ctx.out.json) {
    ctx.out.printJson(summary);
  } else {
    const local =
      collected.local_facts !== undefined ? ` local_facts=${collected.local_facts.length}` : "";
    const shadow =
      uploaded.shadow !== undefined
        ? ` shadow accepted=${uploaded.shadow.accepted} matched=${uploaded.shadow.matched}`
        : "";
    const records = collected.records !== undefined ? ` records=${collected.records.length}` : "";
    ctx.out.write(
      `files=${summary.files} sessions=${summary.sessions} facts=${summary.facts} uploaded accepted=${uploaded.accepted} duplicates=${uploaded.duplicates}${local}${shadow}${records}`,
    );
  }
}

function resolveImportRoot(
  ctx: AppContext,
  flags: SessionsImportFlags,
  harness: string,
): string | null {
  const root = resolveRoot(flags, harness);
  if (root === null) {
    ctx.out.error(NO_ROOT[harness] ?? `--root is required for ${harness}`);
    setExit(EXIT.INVALID_INPUT);
    return null;
  }
  if (!fs.existsSync(root)) {
    ctx.out.error(`sessions root not found: ${root}`);
    setExit(EXIT.NOT_FOUND);
    return null;
  }
  return root;
}

async function loadSkillNames(
  ctx: AppContext,
  client: ReturnType<typeof requireClient>["client"],
): Promise<Set<string> | null> {
  try {
    const arts = await fetchAllArtifacts(client, { type: "skill" });
    return new Set(arts.map((a) => a.name));
  } catch (e) {
    if (e instanceof ApiError) {
      ctx.out.error(e.message);
      setExit(e.exitCode);
      return null;
    }
    throw e;
  }
}

async function sendCollected(
  ctx: AppContext,
  client: ReturnType<typeof requireClient>["client"],
  harness: string,
  filesCount: number,
  collected: Collected,
): Promise<void> {
  let uploaded = await uploadSessionFacts(client, harness, collected.facts, collected.local_facts);
  if (collected.records) {
    const recs = await uploadSessionRecords(client, harness, collected.records);
    if (!recs.supported) {
      ctx.out.error("server does not accept session records");
      uploaded = { ...uploaded, records: emptyRecordUploaded() };
    } else {
      uploaded = { ...uploaded, records: recs.counts };
    }
  }
  printUploadSummary(ctx, filesCount, collected, uploaded);
}

export async function runSessionsImport(
  ctx: AppContext,
  flags: SessionsImportFlags,
): Promise<void> {
  const harness = flags.harness ?? "claude-code";
  const adapter = getAdapter(harness);
  if (!adapter) {
    ctx.out.error(`unknown harness: ${harness}`);
    setExit(EXIT.INVALID_INPUT);
    return;
  }

  const root = resolveImportRoot(ctx, flags, harness);
  if (root === null) return;

  const resolved = requireSessionsClient(ctx);
  if (!resolved) return;
  const { client } = resolved;

  const sinceMs =
    flags.since && Number.isFinite(Date.parse(flags.since)) ? Date.parse(flags.since) : null;

  const skillNames = await loadSkillNames(ctx, client);
  if (!skillNames) return;

  const files = adapter.findFiles(root);
  const resolveVersion = createVersionResolver(harness);
  const localResolver = flags.includeLocal ? createLocalSkillResolver(harness) : null;
  const collected = collectSessionFacts(
    files,
    adapter,
    skillNames,
    sinceMs,
    !flags.noModel,
    (f) => resolveVersion(f.project, f.skill, f.used_at),
    localResolver,
    Boolean(flags.includeSessions),
  );

  if (flags.dryRun) {
    printDryRun(ctx, files.length, collected);
    setExit(EXIT.OK);
    return;
  }

  await sendCollected(ctx, client, harness, files.length, collected);
  setExit(EXIT.OK);
}
