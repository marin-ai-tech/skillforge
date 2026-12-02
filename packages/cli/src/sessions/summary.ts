import type { SessionFact } from "./adapter.ts";
import { sessionKey } from "./walk.ts";

export type SkillBasis = "invoked" | "preloaded";

export type SessionSkillRef = {
  name: string;
  basis: SkillBasis;
};

/**
 * Per-session summary collected by an adapter. Internal: never printed or sent as is.
 * Records that leave the machine are built field by field from this (see records.ts).
 */
export type SessionSummary = {
  session_key: string;
  started_at: string | null;
  duration_s: number;
  turns: number;
  /** Models of the main agent's answers, in the order they were seen. */
  models: string[];
  skills: SessionSkillRef[];
  outcome: "pass" | "fail" | "none";
  failed_checks: number;
  /** Internal: project folder for the local resolver only. */
  project?: string;
};

export type SessionDraft = {
  firstMs: number;
  lastMs: number;
  turns: number;
  models: string[];
  outcome: "pass" | "fail" | "none";
  failed_checks: number;
};

export function createDraft(): SessionDraft {
  return {
    firstMs: Number.POSITIVE_INFINITY,
    lastMs: Number.NEGATIVE_INFINITY,
    turns: 0,
    models: [],
    outcome: "none",
    failed_checks: 0,
  };
}

export function draftOf(drafts: Map<string, SessionDraft>, sid: string): SessionDraft {
  let d = drafts.get(sid);
  if (!d) {
    d = createDraft();
    drafts.set(sid, d);
  }
  return d;
}

export function observeTime(draft: SessionDraft, ts: string | null | undefined): void {
  if (!ts) return;
  const ms = Date.parse(ts);
  if (!Number.isFinite(ms)) return;
  if (ms < draft.firstMs) draft.firstMs = ms;
  if (ms > draft.lastMs) draft.lastMs = ms;
}

export function observeTurn(draft: SessionDraft): void {
  draft.turns++;
}

export function observeModel(draft: SessionDraft, model: string | null | undefined): void {
  if (!model) return;
  draft.models.push(model);
}

export function observeVerify(draft: SessionDraft, success: boolean): void {
  draft.outcome = success ? "pass" : "fail";
  if (!success) draft.failed_checks++;
}

/** The model of most main-agent answers; a tie keeps the first one seen. */
export function sessionModel(models: readonly string[]): string | null {
  if (models.length === 0) return null;
  const counts = new Map<string, number>();
  for (const m of models) counts.set(m, (counts.get(m) ?? 0) + 1);
  let best = models[0]!;
  let bestN = 0;
  for (const m of models) {
    const n = counts.get(m)!;
    if (n > bestN) {
      best = m;
      bestN = n;
    }
  }
  return best;
}

export function skillsFromFacts(facts: SessionFact[], sessionKeyValue: string): SessionSkillRef[] {
  const basis = new Map<string, SkillBasis>();
  const order: string[] = [];
  for (const f of facts) {
    if (f.session_key !== sessionKeyValue) continue;
    const invoked = f.basis !== "preloaded";
    if (!basis.has(f.skill)) {
      order.push(f.skill);
      basis.set(f.skill, invoked ? "invoked" : "preloaded");
    } else if (invoked) {
      basis.set(f.skill, "invoked");
    }
  }
  return order.map((name) => ({ name, basis: basis.get(name)! }));
}

export function finalizeSummary(
  rawSessionId: string,
  draft: SessionDraft,
  facts: SessionFact[],
  project: string | undefined,
): SessionSummary {
  const key = sessionKey(rawSessionId);
  const hasRange = Number.isFinite(draft.firstMs) && Number.isFinite(draft.lastMs);
  const duration_s = hasRange ? Math.max(0, Math.floor((draft.lastMs - draft.firstMs) / 1000)) : 0;
  const summary: SessionSummary = {
    session_key: key,
    started_at: Number.isFinite(draft.firstMs) ? new Date(draft.firstMs).toISOString() : null,
    duration_s,
    turns: draft.turns,
    models: draft.models,
    skills: skillsFromFacts(facts, key),
    outcome: draft.outcome,
    failed_checks: draft.failed_checks,
  };
  if (project) summary.project = project;
  return summary;
}

export function summarizeSessions(
  sessionIds: Iterable<string>,
  drafts: Map<string, SessionDraft>,
  facts: SessionFact[],
  projects: Map<string, string>,
): SessionSummary[] {
  const out: SessionSummary[] = [];
  for (const sid of sessionIds) {
    out.push(finalizeSummary(sid, drafts.get(sid) ?? createDraft(), facts, projects.get(sid)));
  }
  return out;
}

function contentHasUserText(message: unknown): boolean {
  if (!message || typeof message !== "object") return false;
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content.length > 0;
  if (!Array.isArray(content)) return false;
  for (const block of content) {
    if (typeof block === "string") {
      if (block.length > 0) return true;
      continue;
    }
    if (!block || typeof block !== "object") continue;
    if ((block as { type?: unknown }).type === "tool_result") continue;
    const text = (block as { text?: unknown }).text;
    if (typeof text === "string" && text.length > 0) return true;
  }
  return false;
}

/** Claude Code: a human turn is a user line with text, not a tool result, not meta, not a sidechain. */
export function isClaudeHumanTurn(rec: Record<string, unknown>): boolean {
  if (rec.type !== "user" || rec.isMeta === true || rec.isSidechain === true) return false;
  return contentHasUserText(rec.message);
}

/** Main-agent assistant line (not a sidechain) that names a real model. */
export function isClaudeMainAnswer(rec: Record<string, unknown>, model: string | null): boolean {
  return rec.type === "assistant" && rec.isSidechain !== true && model !== null;
}

export function observeClaudeLine(
  drafts: Map<string, SessionDraft>,
  rec: Record<string, unknown>,
  sid: string,
  ts: string | null,
  model: string | null,
): SessionDraft {
  const d = draftOf(drafts, sid);
  observeTime(d, ts);
  if (isClaudeHumanTurn(rec)) observeTurn(d);
  if (isClaudeMainAnswer(rec, model)) observeModel(d, model);
  return d;
}
