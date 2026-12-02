import type { Database } from "../repo.ts";
import { canView, type Viewer } from "../visibility/index.ts";
import { parseModel } from "./model.ts";
import {
  MAX_SESSION_FACTS_BATCH,
  MAX_SESSION_FACTS_PER_DAY,
  acceptOrdinaryFactsInTx,
  countTodaysSessionInserts,
  utcDayStart,
  validateFactShape,
  type AcceptCounters,
  type SessionFactInput,
  type TodayInserts,
  type Verification,
} from "./facts.ts";

export type ShadowCounters = {
  accepted: number;
  duplicates: number;
  matched: number;
  rejected: number;
};

export function emptyShadowCounters(): ShadowCounters {
  return { accepted: 0, duplicates: 0, matched: 0, rejected: 0 };
}

const SHADOW_NAME_RE = /^[a-z0-9][a-z0-9:_-]{0,127}$/;
const FINGERPRINT_RE = /^[0-9a-f]{64}$/;

export type LocalFactInput = {
  name: string;
  fingerprint: string | null;
  session_key: string;
  used_at: string;
  verification: Verification;
  basis: string;
  model: string | null;
};

export function parseLocalFact(raw: unknown): LocalFactInput | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.name !== "string") return null;
  if (o.fingerprint !== null && typeof o.fingerprint !== "string") return null;
  if (typeof o.session_key !== "string" || typeof o.used_at !== "string") return null;
  if (typeof o.verification !== "string") return null;
  return {
    name: o.name,
    fingerprint: o.fingerprint,
    session_key: o.session_key,
    used_at: o.used_at,
    verification: o.verification as Verification,
    basis: o.basis === undefined ? "invoked" : (o.basis as string),
    model: parseModel(o.model),
  };
}

export function validateLocalFact(
  fact: LocalFactInput,
  now: Date,
  retentionDays = 0,
): "ok" | "rejected" {
  if (!SHADOW_NAME_RE.test(fact.name)) return "rejected";
  if (fact.fingerprint !== null && !FINGERPRINT_RE.test(fact.fingerprint)) return "rejected";
  const shape: SessionFactInput = {
    skill: fact.name,
    session_key: fact.session_key,
    used_at: fact.used_at,
    verification: fact.verification,
    basis: fact.basis,
    model: fact.model,
    version: { kind: "absent" },
  };
  return validateFactShape(shape, now, retentionDays);
}

type MatchedSkill = {
  id: string;
  visibility: string;
  owner_team: string | null;
  owner: string;
  purged_at: string | null;
  version: string;
};

/** Newest non-purged version whose body fingerprint matches, of a skill the viewer can see. */
export function findMatchingSkillVersion(
  db: Database,
  fingerprint: string,
  viewer: Viewer,
): MatchedSkill | null {
  const rows = db
    .prepare(
      "SELECT a.id, a.visibility, a.owner_team, a.owner, a.purged_at, av.version " +
        "FROM artifact_versions av " +
        "JOIN artifacts a ON a.id = av.artifact_id " +
        "WHERE a.type = 'skill' " +
        "AND av.body_sha256 = ? " +
        "AND av.purged_at IS NULL " +
        "AND a.purged_at IS NULL " +
        "ORDER BY av.published_at DESC, av.version DESC",
    )
    .all(fingerprint) as MatchedSkill[];
  for (const row of rows) {
    if (canView(db, viewer, row)) return row;
  }
  return null;
}

type LocalOutcome = "accepted" | "duplicates" | "matched" | "rejected" | "rate_limited";

function insertMatchedFact(
  db: Database,
  input: {
    reporter: string;
    source: string;
    fact: LocalFactInput;
    match: MatchedSkill;
    createdAt: string;
    todayNew: TodayInserts;
  },
): "matched" | "duplicates" | "rate_limited" {
  const existing = db
    .prepare(
      "SELECT id FROM session_facts " +
        "WHERE reporter = ? AND artifact_id = ? AND session_key = ? AND used_at = ?",
    )
    .get(input.reporter, input.match.id, input.fact.session_key, input.fact.used_at) as
    { id: number } | undefined;
  if (existing) return "duplicates";
  if (input.todayNew.n >= MAX_SESSION_FACTS_PER_DAY) return "rate_limited";
  db.prepare(
    "INSERT INTO session_facts " +
      "(artifact_id, version, reporter, session_key, used_at, verification, source, created_at, basis, model, " +
      "version_basis) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'installed')",
  ).run(
    input.match.id,
    input.match.version,
    input.reporter,
    input.fact.session_key,
    input.fact.used_at,
    input.fact.verification,
    input.source,
    input.createdAt,
    input.fact.basis,
    input.fact.model,
  );
  input.todayNew.n++;
  return "matched";
}

function insertShadowFact(
  db: Database,
  input: {
    reporter: string;
    source: string;
    fact: LocalFactInput;
    createdAt: string;
    todayNew: TodayInserts;
  },
): "accepted" | "duplicates" | "rate_limited" {
  const existing = db
    .prepare(
      "SELECT id FROM shadow_skill_facts " +
        "WHERE reporter = ? AND name = ? AND fingerprint IS ? AND session_key = ? AND used_at = ?",
    )
    .get(
      input.reporter,
      input.fact.name,
      input.fact.fingerprint,
      input.fact.session_key,
      input.fact.used_at,
    ) as { id: number } | undefined;
  if (existing) return "duplicates";
  if (input.todayNew.n >= MAX_SESSION_FACTS_PER_DAY) return "rate_limited";
  db.prepare(
    "INSERT INTO shadow_skill_facts " +
      "(reporter, name, fingerprint, session_key, used_at, verification, basis, model, source, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    input.reporter,
    input.fact.name,
    input.fact.fingerprint,
    input.fact.session_key,
    input.fact.used_at,
    input.fact.verification,
    input.fact.basis,
    input.fact.model,
    input.source,
    input.createdAt,
  );
  input.todayNew.n++;
  return "accepted";
}

function processOneLocalFact(
  db: Database,
  raw: unknown,
  input: {
    reporter: string;
    source: string;
    viewer: Viewer;
    now: Date;
    createdAt: string;
    todayNew: TodayInserts;
    retentionDays: number;
  },
): LocalOutcome {
  const parsed = parseLocalFact(raw);
  if (!parsed || validateLocalFact(parsed, input.now, input.retentionDays) === "rejected") {
    return "rejected";
  }
  if (parsed.fingerprint !== null) {
    const match = findMatchingSkillVersion(db, parsed.fingerprint, input.viewer);
    if (match) {
      return insertMatchedFact(db, { ...input, fact: parsed, match });
    }
  }
  return insertShadowFact(db, { ...input, fact: parsed });
}

/**
 * Accept ordinary facts and optional local (shadow) facts in one BEGIN IMMEDIATE transaction.
 * New inserts into both tables share MAX_SESSION_FACTS_PER_DAY. 'localFacts' absent or empty
 * leaves 'shadow' at zeros and does not change the ordinary counters.
 */
export function acceptFactsAndShadow(
  db: Database,
  input: {
    reporter: string;
    source: string;
    facts: unknown[];
    localFacts?: unknown[];
    now?: Date;
    viewer?: Viewer;
    retentionDays?: number;
  },
):
  | { kind: "ok"; counters: AcceptCounters; shadow: ShadowCounters }
  | { kind: "rate_limited" }
  | { kind: "bad_request"; error: string } {
  if (input.facts.length > MAX_SESSION_FACTS_BATCH) {
    return { kind: "bad_request", error: "batch_too_large" };
  }
  if (input.localFacts !== undefined && input.localFacts.length > MAX_SESSION_FACTS_BATCH) {
    return { kind: "bad_request", error: "batch_too_large" };
  }
  const now = input.now ?? new Date();
  const createdAt = now.toISOString();
  const shadow = emptyShadowCounters();
  const viewer = input.viewer ?? null;
  const retentionDays = input.retentionDays ?? 0;

  db.exec("BEGIN IMMEDIATE");
  try {
    const todayNew: TodayInserts = {
      n: countTodaysSessionInserts(db, input.reporter, utcDayStart(now)),
    };
    const factsResult = acceptOrdinaryFactsInTx(db, {
      reporter: input.reporter,
      source: input.source,
      facts: input.facts,
      now,
      createdAt,
      viewer,
      todayNew,
      retentionDays,
    });
    if (factsResult.kind !== "ok") {
      db.exec("ROLLBACK");
      return factsResult;
    }
    if (input.localFacts) {
      for (const raw of input.localFacts) {
        const outcome = processOneLocalFact(db, raw, {
          reporter: input.reporter,
          source: input.source,
          viewer,
          now,
          createdAt,
          todayNew,
          retentionDays,
        });
        if (outcome === "rate_limited") {
          db.exec("ROLLBACK");
          return { kind: "rate_limited" };
        }
        shadow[outcome]++;
      }
    }
    db.exec("COMMIT");
    return { kind: "ok", counters: factsResult.counters, shadow };
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw e;
  }
}

export function deleteShadowFacts(db: Database, reporter: string, source?: string): number {
  if (source !== undefined && source !== "") {
    const r = db
      .prepare("DELETE FROM shadow_skill_facts WHERE reporter = ? AND source = ?")
      .run(reporter, source);
    return Number(r.changes);
  }
  const r = db.prepare("DELETE FROM shadow_skill_facts WHERE reporter = ?").run(reporter);
  return Number(r.changes);
}

export type AdminShadowSkill = {
  name: string;
  fingerprint: string | null;
  people: number;
  agents: number;
  sessions: number;
  pass_rate: number | null;
};

type AdminShadowRow = {
  name: string;
  fingerprint: string | null;
  people: number | bigint;
  agents: number | bigint;
  sessions: number | bigint;
  pass: number | bigint;
  fail: number | bigint;
};

export type AdminShadowSkillsSummary = {
  items: AdminShadowSkill[];
  single_person_skills: number;
};

function toAdminShadowSkill(r: AdminShadowRow): AdminShadowSkill {
  const pass = Number(r.pass);
  const fail = Number(r.fail);
  const denom = pass + fail;
  return {
    name: r.name,
    fingerprint: r.fingerprint,
    people: Number(r.people),
    agents: Number(r.agents),
    sessions: Number(r.sessions),
    pass_rate: denom === 0 ? null : Math.round((pass / denom) * 1000) / 1000,
  };
}

export function listAdminShadowSkills(db: Database): AdminShadowSkillsSummary {
  const rows = db
    .prepare(
      "SELECT name, fingerprint, " +
        "COUNT(DISTINCT reporter) AS people, " +
        "COUNT(DISTINCT source) AS agents, " +
        "COUNT(DISTINCT session_key) AS sessions, " +
        "SUM(CASE WHEN verification = 'pass' THEN 1 ELSE 0 END) AS pass, " +
        "SUM(CASE WHEN verification = 'fail' THEN 1 ELSE 0 END) AS fail " +
        "FROM shadow_skill_facts " +
        "GROUP BY name, fingerprint " +
        "HAVING COUNT(DISTINCT reporter) >= 2 " +
        "ORDER BY sessions DESC, name ASC",
    )
    .all() as AdminShadowRow[];
  const single = db
    .prepare(
      "SELECT COUNT(*) AS n FROM (" +
        "SELECT 1 FROM shadow_skill_facts " +
        "GROUP BY name, fingerprint " +
        "HAVING COUNT(DISTINCT reporter) = 1)",
    )
    .get() as { n: number | bigint };
  return {
    items: rows.map(toAdminShadowSkill),
    single_person_skills: Number(single.n),
  };
}

export type MyShadowSkill = {
  name: string;
  fingerprint: string | null;
  sessions: number;
  last_used_at: string;
};

export function listMyShadowSkills(db: Database, reporter: string): MyShadowSkill[] {
  const rows = db
    .prepare(
      "SELECT name, fingerprint, " +
        "COUNT(DISTINCT session_key) AS sessions, " +
        "MAX(used_at) AS last_used_at " +
        "FROM shadow_skill_facts " +
        "WHERE reporter = ? " +
        "GROUP BY name, fingerprint " +
        "ORDER BY last_used_at DESC, name ASC",
    )
    .all(reporter) as Array<{
    name: string;
    fingerprint: string | null;
    sessions: number | bigint;
    last_used_at: string;
  }>;
  return rows.map((r) => ({
    name: r.name,
    fingerprint: r.fingerprint,
    sessions: Number(r.sessions),
    last_used_at: r.last_used_at,
  }));
}

/** Delete session_facts and shadow_skill_facts whose used_at is older than now minus days, and session records by started_at. 0 keeps all. */
export function pruneSessionData(db: Database, days: number, now = new Date()): void {
  if (days === 0) return;
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();
  db.prepare("DELETE FROM session_facts WHERE used_at < ?").run(cutoff);
  db.prepare("DELETE FROM shadow_skill_facts WHERE used_at < ?").run(cutoff);
  pruneOldSessionRecords(db, cutoff);
}

function foreignKeysOn(db: Database): boolean {
  const row = db.prepare("PRAGMA foreign_keys").get() as Record<string, unknown> | undefined;
  if (!row) return false;
  const value = row.foreign_keys ?? Object.values(row)[0];
  return Number(value) === 1;
}

function pruneOldSessionRecords(db: Database, cutoffIso: string): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM session_records WHERE started_at < ?").run(cutoffIso);
    if (!foreignKeysOn(db)) {
      db.prepare(
        "DELETE FROM session_record_skills WHERE record_id NOT IN (SELECT id FROM session_records)",
      ).run();
    }
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw e;
  }
}
