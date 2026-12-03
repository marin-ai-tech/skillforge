export const CHANGELOG_SOURCES = ["author", "auto", "model", "pending"] as const;
export type ChangelogSource = (typeof CHANGELOG_SOURCES)[number];

export const NOTES_MIN = 10;
export const NOTES_MAX = 2000;

export type NotesMode = "human" | "auto";

export type NotesOptions = {
  notes?: NotesMode;
  autoText?: string;
  /** Dry run: never refuse for notes; the caller still gets the rule. */
  dryRun?: boolean;
};

export type ResolvedNotes = {
  changelog: string | null;
  changelog_source: ChangelogSource | null;
};

export type NotesRefusal = {
  ok: false;
  error: "release_notes_required" | "release_notes_invalid";
  message: string;
};

export const RELEASE_NOTES_INVALID_MESSAGE = `Release notes must be ${NOTES_MIN}–${NOTES_MAX} characters after trimming.`;

export const RELEASE_NOTES_REQUIRED_MESSAGE =
  "Describe what changed in this version and why, in 1–5 lines. Pass the text with --changelog (or the changelog field).";

/** Whether a next version needs author notes, or the model will write them. */
export function releaseNotesRule(
  firstVersion: boolean,
  modelActive: boolean,
): { required: boolean; by_model: boolean } {
  if (firstVersion) return { required: false, by_model: false };
  return { required: !modelActive, by_model: modelActive };
}

export function trimNotes(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const text = raw.trim();
  return text === "" ? null : text;
}

export function notesLengthInvalid(text: string, firstVersion = false): boolean {
  if (text.length > NOTES_MAX) return true;
  if (firstVersion) return false;
  return text.length < NOTES_MIN;
}

/** Decide changelog and its source from the design table in section 1. */
export function resolvePublishNotes(input: {
  raw: string | null;
  mode: NotesMode;
  autoText: string;
  firstVersion: boolean;
  modelActive: boolean;
}): { ok: true; value: ResolvedNotes } | NotesRefusal {
  const provided = trimNotes(input.raw);
  if (provided !== null) {
    if (notesLengthInvalid(provided, input.firstVersion)) {
      return { ok: false, error: "release_notes_invalid", message: RELEASE_NOTES_INVALID_MESSAGE };
    }
    return { ok: true, value: { changelog: provided, changelog_source: "author" } };
  }
  if (input.firstVersion) {
    return { ok: true, value: { changelog: null, changelog_source: null } };
  }
  if (input.modelActive) {
    // Automatic paths keep their path text as a hidden fallback while source is pending.
    const fallback = input.mode === "auto" ? trimNotes(capAutoText(input.autoText)) : null;
    return { ok: true, value: { changelog: fallback, changelog_source: "pending" } };
  }
  if (input.mode === "auto") {
    const text = trimNotes(capAutoText(input.autoText));
    return { ok: true, value: { changelog: text, changelog_source: text ? "auto" : null } };
  }
  return { ok: false, error: "release_notes_required", message: RELEASE_NOTES_REQUIRED_MESSAGE };
}

const ELLIPSIS = "…";

/** Automatic notes are at most NOTES_MAX characters; a long value is cut with an ellipsis. */
export function capAutoText(text: string): string {
  if (text.length <= NOTES_MAX) return text;
  if (NOTES_MAX <= ELLIPSIS.length) return ELLIPSIS.slice(0, NOTES_MAX);
  return text.slice(0, NOTES_MAX - ELLIPSIS.length) + ELLIPSIS;
}

export function importedAutoText(source: string, ref: string | null | undefined): string {
  return capAutoText(ref ? `Imported from ${source}/${ref}` : `Imported from ${source}`);
}

export function starterPackAutoText(name: string): string {
  return capAutoText(`Starter pack ${name}`);
}

export const HARVEST_AUTO_TEXT = "Rules collected from reviews";

export function agentCardAutoText(fields: string[]): string {
  const prefix = "Agent card changed: ";
  const list = fields.length > 0 ? fields : ["card"];
  const full = prefix + list.join(", ");
  if (full.length <= NOTES_MAX) return full;
  const suffix = `, ${ELLIPSIS}`;
  const kept: string[] = [];
  for (const field of list) {
    const candidate = prefix + [...kept, field].join(", ") + suffix;
    if (candidate.length > NOTES_MAX) break;
    kept.push(field);
  }
  if (kept.length === 0) return capAutoText(prefix + list[0]!);
  return prefix + kept.join(", ") + suffix;
}

/** Top-level keys whose values differ between two JSON objects. */
export function changedTopLevelFields(before: unknown, after: unknown): string[] {
  if (
    before === null ||
    after === null ||
    typeof before !== "object" ||
    typeof after !== "object" ||
    Array.isArray(before) ||
    Array.isArray(after)
  ) {
    return ["card"];
  }
  const prev = before as Record<string, unknown>;
  const next = after as Record<string, unknown>;
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  return [...keys].sort().filter((key) => JSON.stringify(prev[key]) !== JSON.stringify(next[key]));
}
