import { transferRate } from "../evidence/usage.ts";
import type { Database } from "../repo.ts";
import { computeRating, type ScoreInputs, type ScoreResult } from "./score.ts";

const PEOPLE_WINDOW_DAYS = 90;

const AGGREGATE_SQL = [
  "SELECT a.id AS artifact_id,",
  "       ifnull(p90.n, 0) AS people90,",
  "       ifnull(ppl.n, 0) AS people,",
  "       ifnull(chk.pass, 0) AS pass,",
  "       ifnull(chk.fail, 0) AS fail,",
  "       ifnull(ver.uses, 0) AS uses,",
  "       ifnull(ver.helped, 0) AS helped,",
  "       ifnull(ver.unassessed, 0) AS unassessed,",
  "       ifnull(lk.used_likes, 0) AS used_likes,",
  "       ifnull(lk.other_likes, 0) AS other_likes,",
  "       json_extract(q.quality, '$.score') AS quality_score",
  "  FROM artifacts a",
  "  LEFT JOIN (",
  "    SELECT artifact_id, COUNT(*) AS n",
  "      FROM (",
  "        SELECT artifact_id, reporter AS username",
  "          FROM session_facts",
  "         WHERE used_at >= ?",
  "        UNION",
  "        SELECT artifact_id, reporter AS username",
  "          FROM artifact_usage_reports",
  "         WHERE reported_at >= ?",
  "           AND (basis IS NULL OR basis <> 'assigned')",
  "      ) people90_rows",
  "     GROUP BY artifact_id",
  "  ) p90 ON p90.artifact_id = a.id",
  "  LEFT JOIN (",
  "    SELECT artifact_id, COUNT(*) AS n",
  "      FROM (",
  "        SELECT artifact_id, reporter AS username",
  "          FROM session_facts",
  "         WHERE used_at >= ?",
  "        UNION",
  "        SELECT artifact_id, reporter AS username",
  "          FROM artifact_usage_reports",
  "         WHERE reported_at >= ?",
  "           AND (basis IS NULL OR basis <> 'assigned')",
  "        UNION",
  "        SELECT artifact_id, username",
  "          FROM artifact_likes",
  "      ) people_rows",
  "     GROUP BY artifact_id",
  "  ) ppl ON ppl.artifact_id = a.id",
  "  LEFT JOIN (",
  "    SELECT artifact_id,",
  "           SUM(CASE WHEN verification = 'pass' THEN 1 ELSE 0 END) AS pass,",
  "           SUM(CASE WHEN verification = 'fail' THEN 1 ELSE 0 END) AS fail",
  "      FROM session_facts",
  "     GROUP BY artifact_id",
  "  ) chk ON chk.artifact_id = a.id",
  "  LEFT JOIN (",
  "    SELECT artifact_id, SUM(use_count) AS uses, SUM(help_count) AS helped, SUM(unassessed_count) AS unassessed",
  "      FROM artifact_versions",
  "     GROUP BY artifact_id",
  "  ) ver ON ver.artifact_id = a.id",
  "  LEFT JOIN (",
  "    SELECT l.artifact_id,",
  "           SUM(CASE WHEN used.username IS NOT NULL THEN 1 ELSE 0 END) AS used_likes,",
  "           SUM(CASE WHEN used.username IS NULL THEN 1 ELSE 0 END) AS other_likes",
  "      FROM artifact_likes l",
  "      LEFT JOIN (",
  "        SELECT artifact_id, reporter AS username",
  "          FROM session_facts",
  "        UNION",
  "        SELECT artifact_id, reporter AS username",
  "          FROM artifact_usage_reports",
  "         WHERE basis IS NULL OR basis <> 'assigned'",
  "      ) used ON used.artifact_id = l.artifact_id AND used.username = l.username",
  "     GROUP BY l.artifact_id",
  "  ) lk ON lk.artifact_id = a.id",
  "  LEFT JOIN artifact_versions q",
  "    ON q.artifact_id = a.id AND q.version = a.latest_version",
].join("\n");

type AggregateRow = {
  artifact_id: string;
  people90: number | bigint;
  people: number | bigint;
  pass: number | bigint;
  fail: number | bigint;
  uses: number | bigint;
  helped: number | bigint;
  unassessed: number | bigint;
  used_likes: number | bigint;
  other_likes: number | bigint;
  quality_score: unknown;
};

export type ArtifactRating = ScoreResult & { computed_at: string };

function windowStart(now: Date): string {
  return new Date(now.getTime() - PEOPLE_WINDOW_DAYS * 86_400_000).toISOString();
}

function qualityScore(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function inputsOf(row: AggregateRow): ScoreInputs {
  return {
    people90: Number(row.people90),
    pass: Number(row.pass),
    fail: Number(row.fail),
    transfer: transferRate(Number(row.uses) - Number(row.unassessed), Number(row.helped)),
    usedLikes: Number(row.used_likes),
    otherLikes: Number(row.other_likes),
    quality: qualityScore(row.quality_score),
    people: Number(row.people),
  };
}

/** Same measures as AGGREGATE_SQL, but every subquery is scoped to one artifact_id (no whole-table scans). */
const SINGLE_ARTIFACT_SQL = [
  "SELECT a.id AS artifact_id,",
  "       ifnull(p90.n, 0) AS people90,",
  "       ifnull(ppl.n, 0) AS people,",
  "       ifnull(chk.pass, 0) AS pass,",
  "       ifnull(chk.fail, 0) AS fail,",
  "       ifnull(ver.uses, 0) AS uses,",
  "       ifnull(ver.helped, 0) AS helped,",
  "       ifnull(ver.unassessed, 0) AS unassessed,",
  "       ifnull(lk.used_likes, 0) AS used_likes,",
  "       ifnull(lk.other_likes, 0) AS other_likes,",
  "       json_extract(q.quality, '$.score') AS quality_score",
  "  FROM artifacts a",
  "  LEFT JOIN (",
  "    SELECT artifact_id, COUNT(*) AS n",
  "      FROM (",
  "        SELECT artifact_id, reporter AS username",
  "          FROM session_facts",
  "         WHERE artifact_id = ? AND used_at >= ?",
  "        UNION",
  "        SELECT artifact_id, reporter AS username",
  "          FROM artifact_usage_reports",
  "         WHERE artifact_id = ?",
  "           AND reported_at >= ?",
  "           AND (basis IS NULL OR basis <> 'assigned')",
  "      ) people90_rows",
  "     GROUP BY artifact_id",
  "  ) p90 ON p90.artifact_id = a.id",
  "  LEFT JOIN (",
  "    SELECT artifact_id, COUNT(*) AS n",
  "      FROM (",
  "        SELECT artifact_id, reporter AS username",
  "          FROM session_facts",
  "         WHERE artifact_id = ? AND used_at >= ?",
  "        UNION",
  "        SELECT artifact_id, reporter AS username",
  "          FROM artifact_usage_reports",
  "         WHERE artifact_id = ?",
  "           AND reported_at >= ?",
  "           AND (basis IS NULL OR basis <> 'assigned')",
  "        UNION",
  "        SELECT artifact_id, username",
  "          FROM artifact_likes",
  "         WHERE artifact_id = ?",
  "      ) people_rows",
  "     GROUP BY artifact_id",
  "  ) ppl ON ppl.artifact_id = a.id",
  "  LEFT JOIN (",
  "    SELECT artifact_id,",
  "           SUM(CASE WHEN verification = 'pass' THEN 1 ELSE 0 END) AS pass,",
  "           SUM(CASE WHEN verification = 'fail' THEN 1 ELSE 0 END) AS fail",
  "      FROM session_facts",
  "     WHERE artifact_id = ?",
  "     GROUP BY artifact_id",
  "  ) chk ON chk.artifact_id = a.id",
  "  LEFT JOIN (",
  "    SELECT artifact_id, SUM(use_count) AS uses, SUM(help_count) AS helped, SUM(unassessed_count) AS unassessed",
  "      FROM artifact_versions",
  "     WHERE artifact_id = ?",
  "     GROUP BY artifact_id",
  "  ) ver ON ver.artifact_id = a.id",
  "  LEFT JOIN (",
  "    SELECT l.artifact_id,",
  "           SUM(CASE WHEN used.username IS NOT NULL THEN 1 ELSE 0 END) AS used_likes,",
  "           SUM(CASE WHEN used.username IS NULL THEN 1 ELSE 0 END) AS other_likes",
  "      FROM artifact_likes l",
  "      LEFT JOIN (",
  "        SELECT artifact_id, reporter AS username",
  "          FROM session_facts",
  "         WHERE artifact_id = ?",
  "        UNION",
  "        SELECT artifact_id, reporter AS username",
  "          FROM artifact_usage_reports",
  "         WHERE artifact_id = ?",
  "           AND (basis IS NULL OR basis <> 'assigned')",
  "      ) used ON used.artifact_id = l.artifact_id AND used.username = l.username",
  "     WHERE l.artifact_id = ?",
  "     GROUP BY l.artifact_id",
  "  ) lk ON lk.artifact_id = a.id",
  "  LEFT JOIN artifact_versions q",
  "    ON q.artifact_id = ? AND q.version = a.latest_version",
  " WHERE a.purged_at IS NULL AND a.id = ?",
].join("\n");

function loadAggregates(db: Database, now: Date, artifactId?: string): AggregateRow[] {
  const since = windowStart(now);
  if (artifactId !== undefined) {
    return db
      .prepare(SINGLE_ARTIFACT_SQL)
      .all(
        artifactId,
        since,
        artifactId,
        since,
        artifactId,
        since,
        artifactId,
        since,
        artifactId,
        artifactId,
        artifactId,
        artifactId,
        artifactId,
        artifactId,
        artifactId,
        artifactId,
      ) as AggregateRow[];
  }
  const params: string[] = [since, since, since, since];
  return db.prepare(AGGREGATE_SQL + " WHERE a.purged_at IS NULL").all(...params) as AggregateRow[];
}

function writeRating(db: Database, artifactId: string, result: ScoreResult, at: string): void {
  db.prepare(
    "INSERT INTO artifact_ratings (artifact_id, score, enough, people, components, computed_at) " +
      "VALUES (?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(artifact_id) DO UPDATE SET " +
      "score = excluded.score, " +
      "enough = excluded.enough, " +
      "people = excluded.people, " +
      "components = excluded.components, " +
      "computed_at = excluded.computed_at",
  ).run(
    artifactId,
    result.score,
    result.enough ? 1 : 0,
    result.people,
    JSON.stringify(result.components),
    at,
  );
}

function applyRow(db: Database, row: AggregateRow, at: string): ArtifactRating {
  const result = computeRating(inputsOf(row));
  writeRating(db, row.artifact_id, result, at);
  return { ...result, computed_at: at };
}

/** Recompute one artifact's rating. Safe to call inside the caller's transaction. */
export function recomputeArtifactRating(
  db: Database,
  artifactId: string,
  now = new Date(),
): ArtifactRating | null {
  const row = loadAggregates(db, now, artifactId)[0];
  if (!row) return null;
  return applyRow(db, row, now.toISOString());
}

/** Recompute every non-purged artifact in one transaction (startup and the hourly pass). */
export function recomputeAllRatings(db: Database, now = new Date()): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    const at = now.toISOString();
    for (const row of loadAggregates(db, now)) applyRow(db, row, at);
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore
    }
    throw e;
  }
}

/** Card fields for likes and the artifact rating (liked_by_me is false when anonymous). */
export function cardLikeFields(
  db: Database,
  artifactId: string,
  user: { username: string } | null,
) {
  return {
    likes_count: likesCount(db, artifactId),
    liked_by_me: likedByMe(db, artifactId, user ? user.username : null),
    rating: ratingForCard(db, artifactId),
  };
}
export function likesCount(db: Database, artifactId: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM artifact_likes WHERE artifact_id = ?")
    .get(artifactId) as { n: number | bigint };
  return Number(row.n);
}

export function likedByMe(db: Database, artifactId: string, username: string | null): boolean {
  if (!username) return false;
  return !!db
    .prepare("SELECT 1 FROM artifact_likes WHERE artifact_id = ? AND username = ?")
    .get(artifactId, username);
}

type StoredRating = {
  score: number | null;
  enough: number | bigint;
  people: number | bigint;
  components: string;
  computed_at: string;
};

function storedToRating(row: StoredRating): ArtifactRating {
  return {
    score: row.score,
    enough: Number(row.enough) === 1,
    people: Number(row.people),
    components: JSON.parse(row.components) as ScoreResult["components"],
    computed_at: row.computed_at,
  };
}

function liveRating(db: Database, artifactId: string, now: Date): ArtifactRating {
  const row = loadAggregates(db, now, artifactId)[0];
  const at = now.toISOString();
  if (!row) {
    const empty = computeRating({
      people90: 0,
      pass: 0,
      fail: 0,
      transfer: null,
      usedLikes: 0,
      otherLikes: 0,
      quality: null,
      people: 0,
    });
    return { ...empty, computed_at: at };
  }
  return { ...computeRating(inputsOf(row)), computed_at: at };
}

/** Stored rating, or a live computation when the hourly pass has not written a row yet. */
export function ratingForCard(db: Database, artifactId: string, now = new Date()): ArtifactRating {
  const row = db
    .prepare(
      "SELECT score, enough, people, components, computed_at FROM artifact_ratings WHERE artifact_id = ?",
    )
    .get(artifactId) as StoredRating | undefined;
  return row ? storedToRating(row) : liveRating(db, artifactId, now);
}
