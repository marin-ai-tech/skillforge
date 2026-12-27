import semver from "semver";
import type { Database } from "../repo.ts";

export const MAX_USES_PER_REPORT = 100000;
export const MAX_USAGE_SOURCE = 64;
export const MAX_REPORT_ID = 128;
export const MAX_REPORTS_PER_DAY = 200;
export const MAX_OCCURRENCE_ID = 128;

/**
 * `uses` — every counted use; `unassessed_uses` — the part of them whose benefit was not measured
 * (usage-not-assessed). Transfer Rate is over the rest and `null` when nothing was assessed.
 */
export type UsageStats = {
  uses: number;
  helped: number;
  transfer_rate: number | null;
  unassessed_uses: number;
};

/** `loaded`: the skill was really applied; `assigned`: only assigned to a role, not counted. */
export const USAGE_BASES = ["loaded", "assigned"] as const;
export type UsageBasis = (typeof USAGE_BASES)[number];

export type UsageInput = {
  version: string | null;
  uses: number;
  /** `null`: the skill was applied, its benefit was not measured; 0: it did not help. */
  helped: number | null;
  source: string | null;
  report_id: string | null;
  basis: UsageBasis | null;
  /** usage-breakdown: the event that sent the report; a repeat from another event adds to `repeats`. */
  occurrence_id: string | null;
};

/** `usage_invalid` in words, for the REST answer and the MCP error. */
export const USAGE_INVALID_MESSAGE = `uses must be an integer from 0 to ${MAX_USES_PER_REPORT}; helped is required: an integer from 0 to uses, or null when the benefit was not measured; source at most ${MAX_USAGE_SOURCE} characters, report_id and occurrence_id at most ${MAX_REPORT_ID}; basis is ${USAGE_BASES.join(" or ")}`;

/** The denominator is the assessed uses: uses minus the unassessed ones. */
export function transferRate(assessedUses: number, helped: number): number | null {
  if (assessedUses <= 0) return null;
  return Math.round((helped / assessedUses) * 1000) / 1000;
}

export function usageStats(uses: number, helped: number, unassessedUses: number): UsageStats {
  return {
    uses,
    helped,
    transfer_rate: transferRate(uses - unassessedUses, helped),
    unassessed_uses: unassessedUses,
  };
}

function isCount(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_USES_PER_REPORT;
}

/** `null` means not assessed and must be written out; `undefined` (also a missing field) means invalid. */
function parseHelped(v: unknown, uses: number): number | null | undefined {
  if (v === null) return null;
  return isCount(v) && v <= uses ? v : undefined;
}

function optionalString(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || v.length === 0 || v.length > max) return undefined;
  return v;
}

/** `null` means the latest version; `undefined` means invalid. */
function parseUsageVersion(v: unknown): string | null | undefined {
  if (v === undefined || v === null || v === "latest") return null;
  return typeof v === "string" && semver.valid(v) !== null ? v : undefined;
}

/** `null` means the report does not say; `undefined` means invalid. */
function parseUsageBasis(v: unknown): UsageBasis | null | undefined {
  if (v === undefined || v === null) return null;
  return USAGE_BASES.includes(v as UsageBasis) ? (v as UsageBasis) : undefined;
}

/** Boundary parse of a usage report; `undefined` means `usage_invalid`. */
export function parseUsageInput(body: unknown): UsageInput | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) return undefined;
  const b = body as Record<string, unknown>;
  if (!isCount(b.uses)) return undefined;
  const helped = parseHelped(b.helped, b.uses);
  if (helped === undefined) return undefined;
  const version = parseUsageVersion(b.version);
  if (version === undefined) return undefined;
  const source = optionalString(b.source, MAX_USAGE_SOURCE);
  const reportId = optionalString(b.report_id, MAX_REPORT_ID);
  if (source === undefined || reportId === undefined) return undefined;
  const basis = parseUsageBasis(b.basis);
  const occurrenceId = optionalString(b.occurrence_id, MAX_OCCURRENCE_ID);
  if (basis === undefined || occurrenceId === undefined) return undefined;
  return {
    version,
    uses: b.uses,
    helped,
    source,
    report_id: reportId,
    basis,
    occurrence_id: occurrenceId,
  };
}

type VersionCounters = { use_count: number; help_count: number; unassessed_count: number };

/** The report as stored; for a repeated `report_id` — the first one, which stays. */
export type StoredReport = Pick<UsageInput, "uses" | "helped" | "basis">;

type RecordedUsage = VersionCounters & { version: string; report: StoredReport };

export type RecordUsageResult =
  | { kind: "not_found" }
  | { kind: "rate_limited" }
  | ({ kind: "created" | "duplicate" } & RecordedUsage);

export type UsageResponse = RecordedUsage & { transfer_rate: number | null };

export function usageResponse(r: RecordedUsage): UsageResponse {
  return {
    version: r.version,
    use_count: r.use_count,
    help_count: r.help_count,
    transfer_rate: transferRate(r.use_count - r.unassessed_count, r.help_count),
    unassessed_count: r.unassessed_count,
    report: r.report,
  };
}

function versionCounters(
  db: Database,
  artifactId: string,
  version: string,
): VersionCounters | null {
  const row = db
    .prepare(
      "SELECT use_count, help_count, unassessed_count FROM artifact_versions WHERE artifact_id = ? AND version = ?",
    )
    .get(artifactId, version) as Record<keyof VersionCounters, number | bigint> | undefined;
  if (!row) return null;
  return {
    use_count: Number(row.use_count),
    help_count: Number(row.help_count),
    unassessed_count: Number(row.unassessed_count),
  };
}

type PriorReport = {
  id: number | bigint;
  artifact_id: string;
  version: string;
  occurrence_id: string | null;
  uses: number | bigint;
  helped: number | bigint | null;
  basis: UsageBasis | null;
};

function storedReport(prior: PriorReport): StoredReport {
  return {
    uses: Number(prior.uses),
    helped: prior.helped === null ? null : Number(prior.helped),
    basis: prior.basis,
  };
}

/**
 * usage-breakdown: a report key the author already sent. From another event (`occurrence_id` given and not the last
 * one) it adds a repeat and remembers the event; a retry of the same event or a repeat without one changes nothing.
 * Returns whether the transaction wrote anything.
 */
function noteRepeat(db: Database, prior: PriorReport, occurrenceId: string | null): boolean {
  if (occurrenceId === null || occurrenceId === prior.occurrence_id) return false;
  db.prepare(
    "UPDATE artifact_usage_reports SET repeats = repeats + 1, occurrence_id = ? WHERE id = ?",
  ).run(occurrenceId, prior.id);
  return true;
}

/**
 * A report key the author already sent: ends the transaction (a commit when it noted a repeat) and answers with the
 * counters of the earlier report's version. The earlier report stays even when the repeat differs, also in whether the
 * benefit was assessed; the answer carries it. `null` — a new report key, the transaction stays open.
 */
function answerRepeat(
  db: Database,
  reporter: string,
  report: UsageInput,
): RecordUsageResult | null {
  if (report.report_id === null) return null;
  const prior = db
    .prepare(
      `SELECT id, artifact_id, version, occurrence_id, uses, basis,
              CASE WHEN assessed = 0 THEN NULL ELSE helped END AS helped
       FROM artifact_usage_reports WHERE reporter = ? AND report_id = ?`,
    )
    .get(reporter, report.report_id) as PriorReport | undefined;
  if (!prior) return null;
  const counters = versionCounters(db, prior.artifact_id, prior.version);
  db.exec(noteRepeat(db, prior, report.occurrence_id) ? "COMMIT" : "ROLLBACK");
  if (!counters) return { kind: "not_found" };
  return {
    kind: "duplicate",
    version: prior.version,
    ...counters,
    report: storedReport(prior),
  };
}

function utcDayStart(now: Date): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  ).toISOString();
}

/**
 * What a report adds to the version counters. An assigned report stays in the reports only: Transfer Rate and
 * lifecycle read these counters. An unassessed one is a use that Transfer Rate does not divide by.
 */
function countedOf(report: UsageInput): VersionCounters {
  if (report.basis === "assigned") return { use_count: 0, help_count: 0, unassessed_count: 0 };
  return {
    use_count: report.uses,
    help_count: report.helped ?? 0,
    unassessed_count: report.helped === null ? report.uses : 0,
  };
}

/**
 * Records one attributed usage report and bumps the version counters in the same
 * `BEGIN IMMEDIATE` transaction. The artifact and its `latest_version` are re-read inside it.
 */
export function recordUsage(
  db: Database,
  input: {
    type: string;
    name: string;
    reporter: string;
    source: string;
    report: UsageInput;
    /** Extra visibility rule for the re-read artifact (MCP). */
    visible?: (row: {
      id: string;
      status: string;
      tags: string;
      labels: string;
      visibility: string;
      owner_team: string | null;
      owner: string;
    }) => boolean;
  },
): RecordUsageResult {
  const now = new Date();
  const at = now.toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .prepare(
        "SELECT id, status, tags, labels, visibility, owner_team, owner, latest_version FROM artifacts WHERE type = ? AND name = ?",
      )
      .get(input.type, input.name) as
      | {
          id: string;
          status: string;
          tags: string;
          labels: string;
          visibility: string;
          owner_team: string | null;
          owner: string;
          latest_version: string | null;
        }
      | undefined;
    if (!row || (input.visible && !input.visible(row))) {
      db.exec("ROLLBACK");
      return { kind: "not_found" };
    }

    const { report } = input;
    const repeated = answerRepeat(db, input.reporter, report);
    if (repeated) return repeated;

    const version = report.version ?? row.latest_version;
    const counters = version ? versionCounters(db, row.id, version) : null;
    if (!version || !counters) {
      db.exec("ROLLBACK");
      return { kind: "not_found" };
    }

    const today = db
      .prepare(
        `SELECT COUNT(*) AS n FROM artifact_usage_reports
         WHERE reporter = ? AND artifact_id = ? AND reported_at >= ?`,
      )
      .get(input.reporter, row.id, utcDayStart(now)) as { n: number | bigint };
    if (Number(today.n) >= MAX_REPORTS_PER_DAY) {
      db.exec("ROLLBACK");
      return { kind: "rate_limited" };
    }

    db.prepare(
      `INSERT INTO artifact_usage_reports
         (artifact_id, version, reporter, uses, helped, source, report_id, reported_at, basis, occurrence_id, assessed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id,
      version,
      input.reporter,
      report.uses,
      report.helped ?? 0,
      input.source,
      report.report_id,
      at,
      report.basis,
      report.occurrence_id,
      report.helped === null ? 0 : 1,
    );
    const counted = countedOf(report);
    db.prepare(
      `UPDATE artifact_versions SET use_count = use_count + ?, help_count = help_count + ?,
              unassessed_count = unassessed_count + ?
       WHERE artifact_id = ? AND version = ?`,
    ).run(counted.use_count, counted.help_count, counted.unassessed_count, row.id, version);
    db.exec("COMMIT");
    return {
      kind: "created",
      version,
      use_count: counters.use_count + counted.use_count,
      help_count: counters.help_count + counted.help_count,
      unassessed_count: counters.unassessed_count + counted.unassessed_count,
      report: { uses: report.uses, helped: report.helped, basis: report.basis },
    };
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw e;
  }
}

export type UsageBySource = {
  source: string;
  basis: UsageBasis | null;
  reports: number;
  reporters: number;
  repeats: number;
} & UsageStats;

/** usage-breakdown: reports with basis `assigned` — not counted in `total` or Transfer Rate. */
export type AssignedUsage = {
  reports: number;
  uses: number;
  helped: number;
  repeats: number;
  unassessed_uses: number;
};

export type UsageSummary = {
  versions: Array<{ version: string } & UsageStats>;
  /** Counted uses: the version counters; assigned reports never enter them. */
  total: UsageStats;
  assigned: AssignedUsage;
  /** Counted and assigned uses together — one unit (reports), never added to sessions. */
  all_uses: number;
  by_source: UsageBySource[];
};

/**
 * Reports per source and basis over all versions: an agent's
 * self-reports stay apart from data of sessions or people. An `assigned` row has no rate: nothing was applied.
 * Counters written without reports (import) are not in here, so the sum may be lower than `total`.
 */
function usageBySource(db: Database, artifactId: string): UsageBySource[] {
  const rows = db
    .prepare(
      `SELECT source, basis, COUNT(*) AS reports, COUNT(DISTINCT reporter) AS reporters,
              SUM(uses) AS uses, SUM(helped) AS helped, SUM(repeats) AS repeats,
              SUM(CASE WHEN assessed = 0 THEN uses ELSE 0 END) AS unassessed
       FROM artifact_usage_reports WHERE artifact_id = ?
       GROUP BY source, basis ORDER BY SUM(uses) DESC, source ASC, basis ASC`,
    )
    .all(artifactId) as Array<
    Record<
      "reports" | "reporters" | "uses" | "helped" | "repeats" | "unassessed",
      number | bigint
    > & {
      source: string;
      basis: UsageBasis | null;
    }
  >;
  return rows.map((r) => {
    const stats = usageStats(Number(r.uses), Number(r.helped), Number(r.unassessed));
    return {
      source: r.source,
      basis: r.basis,
      reports: Number(r.reports),
      reporters: Number(r.reporters),
      repeats: Number(r.repeats),
      ...stats,
      transfer_rate: r.basis === "assigned" ? null : stats.transfer_rate,
    };
  });
}

function assignedOf(bySource: readonly UsageBySource[]): AssignedUsage {
  const a: AssignedUsage = { reports: 0, uses: 0, helped: 0, repeats: 0, unassessed_uses: 0 };
  for (const r of bySource) {
    if (r.basis !== "assigned") continue;
    a.reports += r.reports;
    a.uses += r.uses;
    a.helped += r.helped;
    a.repeats += r.repeats;
    a.unassessed_uses += r.unassessed_uses;
  }
  return a;
}

export function usageSummary(db: Database, artifactId: string): UsageSummary {
  const rows = db
    .prepare(
      "SELECT version, use_count, help_count, unassessed_count FROM artifact_versions WHERE artifact_id = ?",
    )
    .all(artifactId) as Array<{ version: string } & Record<keyof VersionCounters, number | bigint>>;
  let uses = 0;
  let helped = 0;
  let unassessed = 0;
  const versions = rows
    .map((r) => {
      const u = Number(r.use_count);
      const h = Number(r.help_count);
      const n = Number(r.unassessed_count);
      uses += u;
      helped += h;
      unassessed += n;
      return { version: r.version, ...usageStats(u, h, n) };
    })
    .sort((a, b) => semver.rcompare(a.version, b.version));
  const bySource = usageBySource(db, artifactId);
  const assigned = assignedOf(bySource);
  return {
    versions,
    total: usageStats(uses, helped, unassessed),
    assigned,
    all_uses: uses + assigned.uses,
    by_source: bySource,
  };
}
