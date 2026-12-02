import type { Database } from "../repo.ts";

/**
 * session-fact-installed-version (#213): which version a session fact stands on, and why. The CLI reads the installs
 * on the person's machine and sends the one version they name, or null; an older client sends nothing.
 * - `installed`: the sent version exists for the skill (not purged), and the fact stands on it;
 * - `unknown`: null, or a version the skill lacks; the `version` column keeps the version by time, for compatibility;
 * - `time`: no field; the version by time, as before.
 */
/** The CHECK list of `session_facts.version_basis` (0062); test/check-lists.test.ts compares them. */
export const VERSION_BASES = ["installed", "unknown", "time"] as const;
export type VersionBasis = (typeof VERSION_BASES)[number];

export type VersionField =
  { kind: "absent" } | { kind: "given"; version: string | null } | { kind: "invalid" };

export const MAX_FACT_VERSION_LEN = 64;

/** The `version` field of a fact as sent: absent, a string of at most 64 characters, null, or invalid. */
export function parseVersionField(o: Record<string, unknown>): VersionField {
  if (!("version" in o) || o.version === undefined) return { kind: "absent" };
  if (o.version === null) return { kind: "given", version: null };
  if (
    typeof o.version === "string" &&
    o.version !== "" &&
    o.version.length <= MAX_FACT_VERSION_LEN
  ) {
    return { kind: "given", version: o.version };
  }
  return { kind: "invalid" };
}

function hasVersion(db: Database, artifactId: string, version: string): boolean {
  return (
    db
      .prepare(
        "SELECT 1 FROM artifact_versions WHERE artifact_id = ? AND version = ? AND purged_at IS NULL",
      )
      .get(artifactId, version) !== undefined
  );
}

/** The stored version and its basis; `byTime` is the version by publication time (the former rule). */
export function factVersion(
  db: Database,
  artifactId: string,
  field: VersionField,
  byTime: string,
): { version: string; basis: VersionBasis } {
  if (field.kind !== "given") return { version: byTime, basis: "time" };
  if (field.version !== null && hasVersion(db, artifactId, field.version)) {
    return { version: field.version, basis: "installed" };
  }
  return { version: byTime, basis: "unknown" };
}

/**
 * A repeat of a fact stored by time with a `version` field gives it the basis and version the field means; a fact
 * already `installed` or `unknown` is never rewritten.
 */
export function fixTimeFact(
  db: Database,
  fact: { id: number; artifactId: string },
  field: VersionField,
  byTime: string | null,
): void {
  if (field.kind !== "given" || byTime === null) return;
  const next = factVersion(db, fact.artifactId, field, byTime);
  db.prepare(
    "UPDATE session_facts SET version = ?, version_basis = ? WHERE id = ? AND version_basis = 'time'",
  ).run(next.version, next.basis, fact.id);
}

export type VersionRow = {
  version: string;
  sessions_count: number;
  installed_sessions_count: number;
  time_sessions_count: number;
};

/** Sessions by version from facts `installed` and `time`, and the sessions where the version is only unknown. */
export function versionMetrics(
  db: Database,
  artifactId: string,
): { versions: VersionRow[]; version_unknown_sessions_count: number } {
  const rows = db
    .prepare(
      `SELECT version, COUNT(DISTINCT session_key) AS n,
         COUNT(DISTINCT CASE WHEN version_basis = 'installed' THEN session_key END) AS installed,
         COUNT(DISTINCT CASE WHEN version_basis = 'time' THEN session_key END) AS by_time
       FROM session_facts WHERE artifact_id = ? AND version_basis <> 'unknown'
       GROUP BY version ORDER BY version ASC`,
    )
    .all(artifactId) as Array<{
    version: string;
    n: number | bigint;
    installed: number | bigint;
    by_time: number | bigint;
  }>;
  const unknown = db
    .prepare(
      `SELECT COUNT(*) AS n FROM (SELECT session_key FROM session_facts WHERE artifact_id = ?
         GROUP BY session_key HAVING SUM(version_basis <> 'unknown') = 0)`,
    )
    .get(artifactId) as { n: number | bigint };
  return {
    versions: rows.map((r) => ({
      version: r.version,
      sessions_count: Number(r.n),
      installed_sessions_count: Number(r.installed),
      time_sessions_count: Number(r.by_time),
    })),
    version_unknown_sessions_count: Number(unknown.n),
  };
}
