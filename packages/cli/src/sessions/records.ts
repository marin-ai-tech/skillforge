import { isLocalSkillName, type LocalSkillResolution } from "./local-skills.ts";
import { sessionModel, type SessionSkillRef, type SessionSummary } from "./summary.ts";

export type SessionRecordSkill = { name: string; basis: SessionSkillRef["basis"] };

export type SessionRecordLocalSkill = {
  name: string;
  fingerprint: string | null;
  basis: SessionSkillRef["basis"];
};

/** Fields that may leave the machine: never text, path, cwd, command, or the raw session id. */
export type SessionRecord = {
  session_key: string;
  started_at: string;
  duration_s: number;
  turns: number;
  model: string | null;
  skills: SessionRecordSkill[];
  outcome: SessionSummary["outcome"];
  failed_checks: number;
  local_skills?: SessionRecordLocalSkill[];
  local_context_tokens?: number;
};

export type RecordBuildOpts = {
  skillNames: Set<string>;
  noModel: boolean;
  includeLocal: boolean;
  localResolver: ((project: string | undefined, name: string) => LocalSkillResolution) | null;
};

function splitSkills(
  skills: SessionSkillRef[],
  project: string | undefined,
  opts: RecordBuildOpts,
): {
  skills: SessionRecordSkill[];
  local_skills: SessionRecordLocalSkill[];
  local_context_tokens: number;
} {
  const registry: SessionRecordSkill[] = [];
  const local_skills: SessionRecordLocalSkill[] = [];
  let local_context_tokens = 0;
  for (const s of skills) {
    if (opts.skillNames.has(s.name)) {
      registry.push({ name: s.name, basis: s.basis });
      continue;
    }
    if (!opts.includeLocal || !opts.localResolver || !isLocalSkillName(s.name)) continue;
    const info = opts.localResolver(project, s.name);
    local_skills.push({ name: s.name, fingerprint: info.fingerprint, basis: s.basis });
    local_context_tokens += info.contextTokens;
  }
  return { skills: registry, local_skills, local_context_tokens };
}

/** Build one outgoing record field by field; never spread a summary that holds the project path. */
export function toSessionRecord(
  summary: SessionSummary,
  opts: RecordBuildOpts,
): SessionRecord | null {
  if (!summary.started_at) return null;
  const split = splitSkills(summary.skills, summary.project, opts);
  const rec: SessionRecord = {
    session_key: summary.session_key,
    started_at: summary.started_at,
    duration_s: summary.duration_s,
    turns: summary.turns,
    model: opts.noModel ? null : sessionModel(summary.models),
    skills: split.skills,
    outcome: summary.outcome,
    failed_checks: summary.failed_checks,
  };
  if (opts.includeLocal) {
    rec.local_skills = split.local_skills;
    rec.local_context_tokens = split.local_context_tokens;
  }
  return rec;
}

export function buildSessionRecords(
  summaries: SessionSummary[],
  opts: RecordBuildOpts,
  sinceMs: number | null,
): SessionRecord[] {
  const out: SessionRecord[] = [];
  for (const s of summaries) {
    if (sinceMs !== null) {
      const t = s.started_at ? Date.parse(s.started_at) : Number.NaN;
      if (!Number.isFinite(t) || t < sinceMs) continue;
    }
    const rec = toSessionRecord(s, opts);
    if (rec) out.push(rec);
  }
  return out;
}
