import { RUNTIMES, isRuntimeId, type RuntimeId } from "@skillforge/core";
import type { Database } from "../repo.ts";
import { canView, type Viewer } from "../visibility/index.ts";
import {
  FACT_BASES,
  MAX_SOURCE_LEN,
  SESSION_KEY_RE,
  VERIFICATIONS,
  parseSkillName,
  utcDayStart,
  type Verification,
} from "./facts.ts";
import { parseModel } from "./model.ts";
import { findMatchingSkillVersion } from "./shadow.ts";

export const MAX_SESSION_RECORDS_BATCH = 200;
export const MAX_SESSION_RECORDS_BODY = 512 * 1024;
export const MAX_SESSION_RECORDS_PER_DAY = 2000;

const MAX_SKILLS = 500;
const MAX_SKILLS_PER_REQUEST = 20_000;
const MAX_STARTED_AT_LEN = 30;
const STARTED_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const MAX_DURATION_S = 2_678_400;
const MAX_TURNS = 100_000;
const MAX_FAILED_CHECKS = 100_000;
const MAX_LOCAL_CONTEXT_TOKENS = 10_000_000;
const SHADOW_NAME_RE = /^[a-z0-9][a-z0-9:_-]{0,127}$/;
const FINGERPRINT_RE = /^[0-9a-f]{64}$/;

const RUNTIME_ORDER = new Map<string, number>(RUNTIMES.map((r, i) => [r.id, i]));
const RUNTIME_LABEL = new Map<string, string>(RUNTIMES.map((r) => [r.id, r.label]));

export type RecordBasis = "invoked" | "preloaded";

export type RecordSkillInput = {
  name: string;
  basis: RecordBasis;
};

export type RecordLocalSkillInput = {
  name: string;
  fingerprint: string;
  basis: RecordBasis;
};

export type SessionRecordInput = {
  session_key: string;
  started_at: string;
  duration_s: number;
  turns: number;
  model: string | null;
  skills: RecordSkillInput[];
  local_skills: RecordLocalSkillInput[];
  local_context_tokens: number;
  outcome: Verification;
  failed_checks: number;
};

export type RecordAcceptCounters = {
  accepted: number;
  updated: number;
  rejected: number;
};

export type RecordAcceptResult =
  | { kind: "ok"; counters: RecordAcceptCounters }
  | { kind: "rate_limited" }
  | { kind: "bad_request"; error: string };

export type SkillComparisonRow = {
  runtime: RuntimeId | null;
  label: string | null;
  model: string | null;
  with: {
    sessions: number;
    people: number;
    green_rate: number | null;
    context_tokens_avg: number | null;
  };
  without: { sessions: number; people: number; green_rate: number | null };
  enough: boolean;
};

export type SessionRecordsSummarySide = {
  sessions: number;
  green_rate: number | null;
};

export type SessionRecordsSummaryRow = {
  runtime: RuntimeId | null;
  label: string | null;
  model: string | null;
  with_skills: SessionRecordsSummarySide;
  without_skills: SessionRecordsSummarySide;
  enough: boolean;
};

export type SessionRecordsSummary = {
  records: number;
  rows: SessionRecordsSummaryRow[];
};

type StoredSkill = {
  artifact_id: string | null;
  name: string;
  fingerprint: string | null;
  basis: RecordBasis;
};

type TodayInserts = { n: number };

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function parseBasis(raw: unknown): RecordBasis | null {
  return typeof raw === "string" && FACT_BASES.has(raw) ? (raw as RecordBasis) : null;
}

function parseSkillEntry(raw: unknown): RecordSkillInput | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.name !== "string") return null;
  const basis = parseBasis(o.basis);
  if (!basis) return null;
  return { name: o.name, basis };
}

function parseLocalSkillEntry(raw: unknown): RecordLocalSkillInput | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.name !== "string" || typeof o.fingerprint !== "string") return null;
  const basis = parseBasis(o.basis);
  if (!basis) return null;
  return { name: o.name, fingerprint: o.fingerprint, basis };
}

function parseRegistrySkills(raw: unknown): RecordSkillInput[] | null {
  if (!Array.isArray(raw)) return null;
  const out: RecordSkillInput[] = [];
  for (const item of raw) {
    const parsed = parseSkillEntry(item);
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

function parseLocalSkills(raw: unknown): RecordLocalSkillInput[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const out: RecordLocalSkillInput[] = [];
  for (const item of raw) {
    const parsed = parseLocalSkillEntry(item);
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

/** Keep only the record fields; drop everything else. */
export function parseRecordFields(raw: unknown): SessionRecordInput | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.session_key !== "string" || typeof o.started_at !== "string") return null;
  if (typeof o.outcome !== "string") return null;
  const skills = parseRegistrySkills(o.skills);
  const local_skills = parseLocalSkills(o.local_skills);
  if (!skills || !local_skills) return null;
  if (!isIntInRange(o.duration_s, 0, MAX_DURATION_S)) return null;
  if (!isIntInRange(o.turns, 0, MAX_TURNS)) return null;
  if (!isIntInRange(o.failed_checks, 0, MAX_FAILED_CHECKS)) return null;
  const localTokens = o.local_context_tokens === undefined ? 0 : o.local_context_tokens;
  if (!isIntInRange(localTokens, 0, MAX_LOCAL_CONTEXT_TOKENS)) return null;
  return {
    session_key: o.session_key,
    started_at: o.started_at,
    duration_s: o.duration_s,
    turns: o.turns,
    model: parseModel(o.model),
    skills,
    local_skills,
    local_context_tokens: localTokens,
    outcome: o.outcome as Verification,
    failed_checks: o.failed_checks,
  };
}

function parseStartedAt(startedAt: string): Date | null {
  if (startedAt.length > MAX_STARTED_AT_LEN || !STARTED_AT_RE.test(startedAt)) return null;
  const at = new Date(startedAt);
  return Number.isFinite(at.getTime()) ? at : null;
}

function startedAtOk(startedAt: string, now: Date, retentionDays: number): boolean {
  const at = parseStartedAt(startedAt);
  if (!at) return false;
  const t = at.getTime();
  if (t > now.getTime() + 86_400_000) return false;
  if (retentionDays !== 0 && t < now.getTime() - retentionDays * 86_400_000) return false;
  return true;
}

function skillsShapeOk(rec: SessionRecordInput): boolean {
  if (rec.skills.length + rec.local_skills.length > MAX_SKILLS) return false;
  for (const s of rec.skills) {
    if (!parseSkillName(s.name)) return false;
  }
  for (const s of rec.local_skills) {
    if (!SHADOW_NAME_RE.test(s.name) || !FINGERPRINT_RE.test(s.fingerprint)) return false;
  }
  return true;
}

export function validateRecordShape(
  rec: SessionRecordInput,
  now: Date,
  retentionDays = 0,
): "ok" | "rejected" {
  if (!SESSION_KEY_RE.test(rec.session_key)) return "rejected";
  if (!VERIFICATIONS.has(rec.outcome)) return "rejected";
  if (!startedAtOk(rec.started_at, now, retentionDays)) return "rejected";
  if (!skillsShapeOk(rec)) return "rejected";
  return "ok";
}

export function parseRecordsBody(
  body: unknown,
): { ok: true; source: string; records: unknown[] } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "invalid_body" };
  }
  const b = body as Record<string, unknown>;
  if (typeof b.source !== "string" || b.source.length === 0 || b.source.length > MAX_SOURCE_LEN) {
    return { ok: false, error: "invalid_source" };
  }
  if (!Array.isArray(b.records)) return { ok: false, error: "invalid_records" };
  if (b.records.length > MAX_SESSION_RECORDS_BATCH) {
    return { ok: false, error: "batch_too_large" };
  }
  return { ok: true, source: b.source, records: b.records };
}

export function countTodaysRecordInserts(db: Database, reporter: string, dayStart: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM session_records WHERE reporter = ? AND created_at >= ?")
    .get(reporter, dayStart) as { n: number | bigint };
  return Number(row.n);
}

type VisibleSkill = {
  id: string;
  name: string;
  visibility: string;
  owner_team: string | null;
  owner: string;
};

type IntakeCaches = {
  visibleByName: Map<string, VisibleSkill | null>;
  matchByFingerprint: Map<string, ReturnType<typeof findMatchingSkillVersion>>;
  nameByArtifactId: Map<string, string>;
  tokensByArtifactDay: Map<string, number>;
};

function emptyIntakeCaches(): IntakeCaches {
  return {
    visibleByName: new Map(),
    matchByFingerprint: new Map(),
    nameByArtifactId: new Map(),
    tokensByArtifactDay: new Map(),
  };
}

function countRequestSkills(records: unknown[]): number {
  let n = 0;
  for (const raw of records) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const o = raw as Record<string, unknown>;
    if (Array.isArray(o.skills)) n += o.skills.length;
    if (Array.isArray(o.local_skills)) n += o.local_skills.length;
  }
  return n;
}

function cachedVisibleSkill(
  db: Database,
  name: string,
  viewer: Viewer,
  cache: IntakeCaches,
): VisibleSkill | null {
  if (cache.visibleByName.has(name)) return cache.visibleByName.get(name) ?? null;
  const artifact = lookupRegistrySkill(db, name, viewer);
  cache.visibleByName.set(name, artifact);
  return artifact;
}

function cachedMatch(
  db: Database,
  fingerprint: string,
  viewer: Viewer,
  cache: IntakeCaches,
): ReturnType<typeof findMatchingSkillVersion> {
  if (cache.matchByFingerprint.has(fingerprint)) {
    return cache.matchByFingerprint.get(fingerprint) ?? null;
  }
  const match = findMatchingSkillVersion(db, fingerprint, viewer);
  cache.matchByFingerprint.set(fingerprint, match);
  return match;
}

function cachedArtifactName(db: Database, id: string, cache: IntakeCaches): string {
  const hit = cache.nameByArtifactId.get(id);
  if (hit !== undefined) return hit;
  const name = artifactName(db, id);
  cache.nameByArtifactId.set(id, name);
  return name;
}

function cachedContextTokens(
  db: Database,
  artifactId: string,
  startedAt: string,
  cache: IntakeCaches,
): number {
  const key = `${artifactId}|${startedAt.slice(0, 10)}`;
  const hit = cache.tokensByArtifactDay.get(key);
  if (hit !== undefined) return hit;
  const version = resolveVersionAt(db, artifactId, startedAt);
  const tokens = version ? contextTokensOfQuality(versionQuality(db, artifactId, version)) : 0;
  cache.tokensByArtifactDay.set(key, tokens);
  return tokens;
}

function lookupRegistrySkill(db: Database, name: string, viewer: Viewer): VisibleSkill | null {
  const artifact = db
    .prepare(
      "SELECT id, name, visibility, owner_team, owner FROM artifacts WHERE type = 'skill' AND name = ? AND purged_at IS NULL",
    )
    .get(name) as VisibleSkill | undefined;
  if (!artifact || !canView(db, viewer, artifact)) return null;
  return artifact;
}

function preferInvoked(current: RecordBasis, incoming: RecordBasis): RecordBasis {
  return current === "invoked" || incoming === "invoked" ? "invoked" : "preloaded";
}

function artifactName(db: Database, id: string): string {
  const row = db.prepare("SELECT name FROM artifacts WHERE id = ?").get(id) as
    { name: string } | undefined;
  return row?.name ?? id;
}

function addRegistrySkill(
  byArtifact: Map<string, StoredSkill>,
  artifactId: string,
  name: string,
  basis: RecordBasis,
): void {
  const existing = byArtifact.get(artifactId);
  if (!existing) {
    byArtifact.set(artifactId, { artifact_id: artifactId, name, fingerprint: null, basis });
    return;
  }
  existing.basis = preferInvoked(existing.basis, basis);
}

function resolveStoredSkills(
  db: Database,
  rec: SessionRecordInput,
  viewer: Viewer,
  cache: IntakeCaches,
): StoredSkill[] {
  const byArtifact = new Map<string, StoredSkill>();
  const shadows: StoredSkill[] = [];
  for (const s of rec.skills) {
    const name = parseSkillName(s.name);
    if (!name) continue;
    const artifact = cachedVisibleSkill(db, name, viewer, cache);
    if (artifact) addRegistrySkill(byArtifact, artifact.id, artifact.name, s.basis);
  }
  for (const s of rec.local_skills) {
    const match = cachedMatch(db, s.fingerprint, viewer, cache);
    if (match) {
      addRegistrySkill(byArtifact, match.id, cachedArtifactName(db, match.id, cache), s.basis);
    } else {
      shadows.push({
        artifact_id: null,
        name: s.name,
        fingerprint: s.fingerprint,
        basis: s.basis,
      });
    }
  }
  return [...byArtifact.values(), ...shadows];
}

function resolveVersionAt(db: Database, artifactId: string, startedAt: string): string | null {
  const rows = db
    .prepare(
      "SELECT version, published_at FROM artifact_versions WHERE artifact_id = ? AND purged_at IS NULL ORDER BY published_at ASC",
    )
    .all(artifactId) as Array<{ version: string; published_at: string }>;
  if (rows.length === 0) return null;
  const at = Date.parse(startedAt);
  let best: { version: string; published_at: string } | null = null;
  let bestAt = -Infinity;
  for (const r of rows) {
    const published = Date.parse(r.published_at);
    if (!Number.isFinite(published) || !Number.isFinite(at) || published > at) continue;
    if (!best || published >= bestAt) {
      best = r;
      bestAt = published;
    }
  }
  return best ? best.version : rows[0]!.version;
}

function contextTokensOfQuality(quality: string | null): number {
  if (!quality) return 0;
  try {
    const ctx = (JSON.parse(quality) as { context?: { every_turn: number; on_use: number } })
      .context;
    return ctx ? ctx.every_turn + ctx.on_use : 0;
  } catch {
    return 0;
  }
}

function versionQuality(db: Database, artifactId: string, version: string): string | null {
  const row = db
    .prepare(
      "SELECT quality FROM artifact_versions WHERE artifact_id = ? AND version = ? AND purged_at IS NULL",
    )
    .get(artifactId, version) as { quality: string | null } | undefined;
  return row?.quality ?? null;
}

function contextTokensFor(
  db: Database,
  skills: readonly StoredSkill[],
  startedAt: string,
  localTokens: number,
  cache: IntakeCaches,
): number {
  let sum = localTokens;
  const seen = new Set<string>();
  for (const s of skills) {
    if (!s.artifact_id || seen.has(s.artifact_id)) continue;
    seen.add(s.artifact_id);
    sum += cachedContextTokens(db, s.artifact_id, startedAt, cache);
  }
  return sum;
}

function insertSkills(db: Database, recordId: number, skills: readonly StoredSkill[]): void {
  const stmt = db.prepare(
    "INSERT INTO session_record_skills (record_id, artifact_id, name, fingerprint, basis) VALUES (?, ?, ?, ?, ?)",
  );
  for (const s of skills) {
    stmt.run(recordId, s.artifact_id, s.name, s.fingerprint, s.basis);
  }
}

function replaceSkills(db: Database, recordId: number, skills: readonly StoredSkill[]): void {
  db.prepare("DELETE FROM session_record_skills WHERE record_id = ?").run(recordId);
  insertSkills(db, recordId, skills);
}

function insertRecord(
  db: Database,
  input: {
    reporter: string;
    source: string;
    rec: SessionRecordInput;
    skills: readonly StoredSkill[];
    contextTokens: number;
    createdAt: string;
  },
): void {
  const info = db
    .prepare(
      `INSERT INTO session_records (
         reporter, source, session_key, started_at, duration_s, turns, model, outcome,
         failed_checks, context_tokens, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.reporter,
      input.source,
      input.rec.session_key,
      input.rec.started_at,
      input.rec.duration_s,
      input.rec.turns,
      input.rec.model,
      input.rec.outcome,
      input.rec.failed_checks,
      input.contextTokens,
      input.createdAt,
    );
  insertSkills(db, Number(info.lastInsertRowid), input.skills);
}

function updateRecord(
  db: Database,
  id: number,
  rec: SessionRecordInput,
  skills: readonly StoredSkill[],
  contextTokens: number,
): void {
  db.prepare(
    `UPDATE session_records SET started_at = ?, duration_s = ?, turns = ?, model = ?, outcome = ?,
       failed_checks = ?, context_tokens = ? WHERE id = ?`,
  ).run(
    rec.started_at,
    rec.duration_s,
    rec.turns,
    rec.model,
    rec.outcome,
    rec.failed_checks,
    contextTokens,
    id,
  );
  replaceSkills(db, id, skills);
}

function findExisting(
  db: Database,
  reporter: string,
  source: string,
  sessionKey: string,
): number | null {
  const row = db
    .prepare("SELECT id FROM session_records WHERE reporter = ? AND source = ? AND session_key = ?")
    .get(reporter, source, sessionKey) as { id: number } | undefined;
  return row ? Number(row.id) : null;
}

type RecordOutcome = "accepted" | "updated" | "rejected" | "rate_limited";

function processOneRecord(
  db: Database,
  raw: unknown,
  input: {
    reporter: string;
    source: string;
    now: Date;
    createdAt: string;
    viewer: Viewer;
    todayNew: TodayInserts;
    retentionDays: number;
    cache: IntakeCaches;
  },
): RecordOutcome {
  const parsed = parseRecordFields(raw);
  if (!parsed || validateRecordShape(parsed, input.now, input.retentionDays) === "rejected") {
    return "rejected";
  }
  parsed.started_at = new Date(parsed.started_at).toISOString();
  const skills = resolveStoredSkills(db, parsed, input.viewer, input.cache);
  const tokens = contextTokensFor(
    db,
    skills,
    parsed.started_at,
    parsed.local_context_tokens,
    input.cache,
  );
  const existing = findExisting(db, input.reporter, input.source, parsed.session_key);
  if (existing !== null) {
    updateRecord(db, existing, parsed, skills, tokens);
    return "updated";
  }
  if (input.todayNew.n >= MAX_SESSION_RECORDS_PER_DAY) return "rate_limited";
  insertRecord(db, {
    reporter: input.reporter,
    source: input.source,
    rec: parsed,
    skills,
    contextTokens: tokens,
    createdAt: input.createdAt,
  });
  input.todayNew.n++;
  return "accepted";
}

export function acceptSessionRecords(
  db: Database,
  input: {
    reporter: string;
    source: string;
    records: unknown[];
    now?: Date;
    viewer: Viewer;
    retentionDays?: number;
  },
): RecordAcceptResult {
  if (input.records.length > MAX_SESSION_RECORDS_BATCH) {
    return { kind: "bad_request", error: "batch_too_large" };
  }
  if (countRequestSkills(input.records) > MAX_SKILLS_PER_REQUEST) {
    return { kind: "bad_request", error: "too_many_skills" };
  }
  const now = input.now ?? new Date();
  const createdAt = now.toISOString();
  const retentionDays = input.retentionDays ?? 0;
  const cache = emptyIntakeCaches();

  db.exec("BEGIN IMMEDIATE");
  try {
    const todayNew: TodayInserts = {
      n: countTodaysRecordInserts(db, input.reporter, utcDayStart(now)),
    };
    const counters: RecordAcceptCounters = { accepted: 0, updated: 0, rejected: 0 };
    for (const raw of input.records) {
      const outcome = processOneRecord(db, raw, {
        reporter: input.reporter,
        source: input.source,
        now,
        createdAt,
        viewer: input.viewer,
        todayNew,
        retentionDays,
        cache,
      });
      if (outcome === "rate_limited") {
        db.exec("ROLLBACK");
        return { kind: "rate_limited" };
      }
      counters[outcome]++;
    }
    db.exec("COMMIT");
    return { kind: "ok", counters };
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw e;
  }
}

function recordIdsOf(db: Database, reporter: string, source?: string): number[] {
  const rows =
    source !== undefined && source !== ""
      ? (db
          .prepare("SELECT id FROM session_records WHERE reporter = ? AND source = ?")
          .all(reporter, source) as Array<{ id: number }>)
      : (db.prepare("SELECT id FROM session_records WHERE reporter = ?").all(reporter) as Array<{
          id: number;
        }>);
  return rows.map((r) => Number(r.id));
}

function deleteSkillsOf(db: Database, ids: readonly number[]): void {
  const del = db.prepare("DELETE FROM session_record_skills WHERE record_id = ?");
  for (const id of ids) del.run(id);
}

function foreignKeysOn(db: Database): boolean {
  const row = db.prepare("PRAGMA foreign_keys").get() as Record<string, unknown> | undefined;
  if (!row) return false;
  const value = row.foreign_keys ?? Object.values(row)[0];
  return Number(value) === 1;
}

function rollbackQuietly(db: Database): void {
  try {
    db.exec("ROLLBACK");
  } catch {
    /* ignore */
  }
}

export function deleteSessionRecords(db: Database, reporter: string, source?: string): number {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!foreignKeysOn(db)) deleteSkillsOf(db, recordIdsOf(db, reporter, source));
    const result =
      source !== undefined && source !== ""
        ? db
            .prepare("DELETE FROM session_records WHERE reporter = ? AND source = ?")
            .run(reporter, source)
        : db.prepare("DELETE FROM session_records WHERE reporter = ?").run(reporter);
    db.exec("COMMIT");
    return Number(result.changes);
  } catch (e) {
    rollbackQuietly(db);
    throw e;
  }
}

function greenRate(pass: number, fail: number): number | null {
  const denom = pass + fail;
  return denom === 0 ? null : Math.round((pass / denom) * 1000) / 1000;
}

function runtimeOf(source: string): RuntimeId | null {
  return isRuntimeId(source) ? source : null;
}

function labelOf(runtime: RuntimeId | null): string | null {
  return runtime === null ? null : (RUNTIME_LABEL.get(runtime) ?? null);
}

function sharedRecordModels(db: Database): Set<string> {
  const rows = db
    .prepare(
      `SELECT model FROM session_records WHERE model IS NOT NULL
       GROUP BY model HAVING COUNT(DISTINCT reporter) >= 2`,
    )
    .all() as Array<{ model: string }>;
  return new Set(rows.map((r) => r.model));
}

type RateAcc = {
  sessions: number;
  people: Set<string>;
  pass: number;
  fail: number;
  contextSum: number;
};

function emptyRate(): RateAcc {
  return { sessions: 0, people: new Set(), pass: 0, fail: 0, contextSum: 0 };
}

function comparisonWithSide(acc: RateAcc, enough: boolean) {
  return {
    sessions: acc.sessions,
    people: acc.people.size,
    green_rate: enough ? greenRate(acc.pass, acc.fail) : null,
    context_tokens_avg:
      enough && acc.sessions > 0 ? Math.round((acc.contextSum / acc.sessions) * 1000) / 1000 : null,
  };
}

function comparisonWithoutSide(acc: RateAcc, enough: boolean) {
  return {
    sessions: acc.sessions,
    people: acc.people.size,
    green_rate: enough ? greenRate(acc.pass, acc.fail) : null,
  };
}

type PairKey = string;

function pairKey(runtime: RuntimeId | null, model: string | null): PairKey {
  return `${runtime ?? ""}|${model ?? ""}`;
}

function parsePairKey(key: PairKey): { runtime: RuntimeId | null; model: string | null } {
  const i = key.indexOf("|");
  const rt = key.slice(0, i);
  const model = key.slice(i + 1);
  return {
    runtime: rt === "" ? null : (rt as RuntimeId),
    model: model === "" ? null : model,
  };
}

function comparePairRows(
  a: { runtime: RuntimeId | null; model: string | null; sessions: number },
  b: { runtime: RuntimeId | null; model: string | null; sessions: number },
  runtimeRank: Map<string, number>,
): number {
  const ra = runtimeRank.get(a.runtime ?? "") ?? 0;
  const rb = runtimeRank.get(b.runtime ?? "") ?? 0;
  if (ra !== rb) return ra - rb;
  if ((a.model === null) !== (b.model === null)) return a.model === null ? 1 : -1;
  return b.sessions - a.sessions;
}

function runtimeRankFrom(
  rows: Array<{ runtime: RuntimeId | null; sessions: number }>,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const r of rows) {
    const key = r.runtime ?? "";
    totals.set(key, (totals.get(key) ?? 0) + r.sessions);
  }
  const keys = [...totals.keys()].sort((a, b) => {
    if (a === "") return 1;
    if (b === "") return -1;
    const sa = totals.get(a) ?? 0;
    const sb = totals.get(b) ?? 0;
    if (sa !== sb) return sb - sa;
    return (RUNTIME_ORDER.get(a) ?? 0) - (RUNTIME_ORDER.get(b) ?? 0);
  });
  return new Map(keys.map((k, i) => [k, i]));
}

function num(value: unknown): number {
  return Number(value ?? 0);
}

type PairTotalsRow = {
  source: string;
  model: string | null;
  sessions: unknown;
  pass: unknown;
  fail: unknown;
  context_sum: unknown;
  with_sessions: unknown;
  with_pass: unknown;
  with_fail: unknown;
  with_context_sum: unknown;
};

type PairPeopleRow = {
  source: string;
  model: string | null;
  reporter: string;
  has_with: unknown;
  has_without: unknown;
};

function foldedPairKey(source: string, model: string | null, shown: Set<string>): PairKey {
  const folded = model !== null && shown.has(model) ? model : null;
  return pairKey(runtimeOf(source), folded);
}

function loadComparisonTotals(db: Database, artifactId: string): PairTotalsRow[] {
  return db
    .prepare(
      `SELECT source, model,
              COUNT(*) AS sessions,
              SUM(CASE WHEN outcome = 'pass' THEN 1 ELSE 0 END) AS pass,
              SUM(CASE WHEN outcome = 'fail' THEN 1 ELSE 0 END) AS fail,
              SUM(context_tokens) AS context_sum,
              SUM(CASE WHEN has_skill THEN 1 ELSE 0 END) AS with_sessions,
              SUM(CASE WHEN has_skill AND outcome = 'pass' THEN 1 ELSE 0 END) AS with_pass,
              SUM(CASE WHEN has_skill AND outcome = 'fail' THEN 1 ELSE 0 END) AS with_fail,
              SUM(CASE WHEN has_skill THEN context_tokens ELSE 0 END) AS with_context_sum
       FROM (
         SELECT r.source AS source, r.model AS model, r.outcome AS outcome,
                r.context_tokens AS context_tokens,
                CASE WHEN EXISTS (
                  SELECT 1 FROM session_record_skills s
                  WHERE s.record_id = r.id AND s.artifact_id = ?
                ) THEN 1 ELSE 0 END AS has_skill
         FROM session_records r
       ) t
       GROUP BY source, model`,
    )
    .all(artifactId) as PairTotalsRow[];
}

function loadComparisonPeople(db: Database, artifactId: string): PairPeopleRow[] {
  return db
    .prepare(
      `SELECT r.source AS source, r.model AS model, r.reporter AS reporter,
              MAX(CASE WHEN EXISTS (
                SELECT 1 FROM session_record_skills s
                WHERE s.record_id = r.id AND s.artifact_id = ?
              ) THEN 1 ELSE 0 END) AS has_with,
              MAX(CASE WHEN NOT EXISTS (
                SELECT 1 FROM session_record_skills s
                WHERE s.record_id = r.id AND s.artifact_id = ?
              ) THEN 1 ELSE 0 END) AS has_without
       FROM session_records r
       GROUP BY r.source, r.model, r.reporter`,
    )
    .all(artifactId, artifactId) as PairPeopleRow[];
}

function groupOfComparison(
  groups: Map<PairKey, { with: RateAcc; without: RateAcc }>,
  source: string,
  model: string | null,
  shown: Set<string>,
): { with: RateAcc; without: RateAcc } {
  const key = foldedPairKey(source, model, shown);
  let group = groups.get(key);
  if (!group) {
    group = { with: emptyRate(), without: emptyRate() };
    groups.set(key, group);
  }
  return group;
}

function addNumericSide(
  acc: RateAcc,
  sessions: number,
  pass: number,
  fail: number,
  context: number,
): void {
  acc.sessions += sessions;
  acc.pass += pass;
  acc.fail += fail;
  acc.contextSum += context;
}

export function skillSessionComparison(db: Database, artifactId: string): SkillComparisonRow[] {
  const shown = sharedRecordModels(db);
  const groups = new Map<PairKey, { with: RateAcc; without: RateAcc }>();
  for (const row of loadComparisonTotals(db, artifactId)) {
    const group = groupOfComparison(groups, row.source, row.model, shown);
    const withSessions = num(row.with_sessions);
    addNumericSide(
      group.with,
      withSessions,
      num(row.with_pass),
      num(row.with_fail),
      num(row.with_context_sum),
    );
    addNumericSide(
      group.without,
      num(row.sessions) - withSessions,
      num(row.pass) - num(row.with_pass),
      num(row.fail) - num(row.with_fail),
      0,
    );
  }
  for (const row of loadComparisonPeople(db, artifactId)) {
    const group = groupOfComparison(groups, row.source, row.model, shown);
    if (num(row.has_with) > 0) group.with.people.add(row.reporter);
    if (num(row.has_without) > 0) group.without.people.add(row.reporter);
  }
  const built: SkillComparisonRow[] = [];
  for (const [key, group] of groups) {
    if (group.with.sessions === 0) continue;
    const { runtime, model } = parsePairKey(key);
    const enough =
      group.with.sessions >= 20 &&
      group.with.people.size >= 3 &&
      group.without.sessions >= 20 &&
      group.without.people.size >= 3;
    built.push({
      runtime,
      label: labelOf(runtime),
      model,
      with: comparisonWithSide(group.with, enough),
      without: comparisonWithoutSide(group.without, enough),
      enough,
    });
  }
  const rank = runtimeRankFrom(
    built.map((row) => ({
      runtime: row.runtime,
      sessions: row.with.sessions + row.without.sessions,
    })),
  );
  return built.sort((a, b) =>
    comparePairRows(
      { runtime: a.runtime, model: a.model, sessions: a.with.sessions + a.without.sessions },
      { runtime: b.runtime, model: b.model, sessions: b.with.sessions + b.without.sessions },
      rank,
    ),
  );
}

type SummaryAggRow = {
  source: string;
  model: string | null;
  has_skills: unknown;
  sessions: unknown;
  pass: unknown;
  fail: unknown;
};

function loadUserSummaryAggs(db: Database, reporter: string): SummaryAggRow[] {
  return db
    .prepare(
      `SELECT source, model, has_skills,
              COUNT(*) AS sessions,
              SUM(CASE WHEN outcome = 'pass' THEN 1 ELSE 0 END) AS pass,
              SUM(CASE WHEN outcome = 'fail' THEN 1 ELSE 0 END) AS fail
       FROM (
         SELECT source, model, outcome,
                CASE WHEN EXISTS (
                  SELECT 1 FROM session_record_skills s WHERE s.record_id = r.id
                ) THEN 1 ELSE 0 END AS has_skills
         FROM session_records r
         WHERE reporter = ?
       ) t
       GROUP BY source, model, has_skills`,
    )
    .all(reporter) as SummaryAggRow[];
}

export function userSessionRecordsSummary(db: Database, reporter: string): SessionRecordsSummary {
  const totalRow = db
    .prepare("SELECT COUNT(*) AS n FROM session_records WHERE reporter = ?")
    .get(reporter) as { n: unknown };
  type Group = { with: RateAcc; without: RateAcc };
  const groups = new Map<PairKey, Group>();
  for (const row of loadUserSummaryAggs(db, reporter)) {
    const key = pairKey(runtimeOf(row.source), row.model);
    let group = groups.get(key);
    if (!group) {
      group = { with: emptyRate(), without: emptyRate() };
      groups.set(key, group);
    }
    const side = num(row.has_skills) > 0 ? group.with : group.without;
    addNumericSide(side, num(row.sessions), num(row.pass), num(row.fail), 0);
  }
  const rows: SessionRecordsSummaryRow[] = [];
  for (const [key, group] of groups) {
    const { runtime, model } = parsePairKey(key);
    const enough = group.with.sessions >= 20 && group.without.sessions >= 20;
    rows.push({
      runtime,
      label: labelOf(runtime),
      model,
      with_skills: {
        sessions: group.with.sessions,
        green_rate: enough ? greenRate(group.with.pass, group.with.fail) : null,
      },
      without_skills: {
        sessions: group.without.sessions,
        green_rate: enough ? greenRate(group.without.pass, group.without.fail) : null,
      },
      enough,
    });
  }
  const rank = runtimeRankFrom(
    rows.map((row) => ({
      runtime: row.runtime,
      sessions: row.with_skills.sessions + row.without_skills.sessions,
    })),
  );
  rows.sort((a, b) =>
    comparePairRows(
      {
        runtime: a.runtime,
        model: a.model,
        sessions: a.with_skills.sessions + a.without_skills.sessions,
      },
      {
        runtime: b.runtime,
        model: b.model,
        sessions: b.with_skills.sessions + b.without_skills.sessions,
      },
      rank,
    ),
  );
  return { records: num(totalRow.n), rows };
}
