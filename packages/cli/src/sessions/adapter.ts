export type SessionFact = {
  skill: string;
  session_key: string;
  used_at: string;
  verification: "pass" | "fail" | "none";
  /** Set when the skill was preloaded to a subagent through `skills:`, not called. */
  basis?: "preloaded";
  /** session-fact-model: the model that called the skill, when the log names one. */
  model?: string;
  /** session-fact-installed-version: the installed version found on the machine, or null (sent). */
  version?: string | null;
  /**
   * session-fact-installed-version: the project folder of the session, read locally to find the installed version.
   * Internal: never sent, never printed (the facts that leave are built field by field).
   */
  project?: string;
};

export type { SessionSummary } from "./summary.ts";

export type ParseResult = {
  facts: SessionFact[];
  sessions: number;
  invocations: number;
  skipped_lines: number;
  /** Per-session summaries. Internal: never printed as is. */
  summaries?: import("./summary.ts").SessionSummary[];
};

export interface SessionAdapter {
  id: string;
  findFiles(root: string): string[];
  parse(file: string): ParseResult;
}
