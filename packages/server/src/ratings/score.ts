/** Pure Artifact Rating formula: numbers in, score and parts out. No database access. */

export const RATING_WEIGHTS = {
  usage: 0.3,
  checks: 0.2,
  transfer: 0.15,
  likes: 0.2,
  quality: 0.15,
} as const;

export type ScoreInputs = {
  /** Distinct people with session facts or non-assigned usage reports in the last 90 days. */
  people90: number;
  /** Session-fact pass/fail counts (all time). */
  pass: number;
  fail: number;
  /** Transfer Rate from counted usage; null when no counted use was assessed. */
  transfer: number | null;
  usedLikes: number;
  otherLikes: number;
  /** Latest version quality.score (0–100); null when the version has no quality report. */
  quality: number | null;
  /** Distinct people of people90 and likers. */
  people: number;
};

export type RatingComponent = { value: number | null; weight: number };

export type RatingComponents = {
  usage: RatingComponent;
  checks: RatingComponent;
  transfer: RatingComponent;
  likes: RatingComponent;
  quality: RatingComponent;
};

export type ScoreResult = {
  score: number | null;
  enough: boolean;
  people: number;
  components: RatingComponents;
};

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function usageValue(people90: number): number {
  return Math.min(1, Math.log2(1 + people90) / Math.log2(21));
}

function checksValue(pass: number, fail: number): number | null {
  const denom = pass + fail;
  return denom === 0 ? null : pass / denom;
}

function likesValue(usedLikes: number, otherLikes: number): number {
  if (usedLikes + otherLikes === 0) return 0;
  const w = usedLikes + 0.5 * otherLikes;
  return w / (w + 5);
}

function qualityValue(quality: number | null): number | null {
  return quality == null ? null : quality / 100;
}

function display(value: number | null): number | null {
  return value == null ? null : round3(value);
}

/** Weighted mean of present (non-null) parts, then rounded to an integer 0–100. */
function combinedScore(
  parts: ReadonlyArray<{ weight: number; value: number | null }>,
): number | null {
  let weighted = 0;
  let weights = 0;
  for (const part of parts) {
    if (part.value == null) continue;
    weighted += part.weight * part.value;
    weights += part.weight;
  }
  if (weights === 0) return null;
  return Math.round((100 * weighted) / weights);
}

export function computeRating(input: ScoreInputs): ScoreResult {
  const usage = usageValue(input.people90);
  const checks = checksValue(input.pass, input.fail);
  const likes = likesValue(input.usedLikes, input.otherLikes);
  const quality = qualityValue(input.quality);
  const components: RatingComponents = {
    usage: { value: display(usage), weight: RATING_WEIGHTS.usage },
    checks: { value: display(checks), weight: RATING_WEIGHTS.checks },
    transfer: { value: display(input.transfer), weight: RATING_WEIGHTS.transfer },
    likes: { value: display(likes), weight: RATING_WEIGHTS.likes },
    quality: { value: display(quality), weight: RATING_WEIGHTS.quality },
  };
  const enough = input.people >= 3;
  const score = enough
    ? combinedScore([
        { weight: RATING_WEIGHTS.usage, value: usage },
        { weight: RATING_WEIGHTS.checks, value: checks },
        { weight: RATING_WEIGHTS.transfer, value: input.transfer },
        { weight: RATING_WEIGHTS.likes, value: likes },
        { weight: RATING_WEIGHTS.quality, value: quality },
      ])
    : null;
  return { score, enough, people: input.people, components };
}
