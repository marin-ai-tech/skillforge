import type { SessionAdapter } from "./adapter.ts";
import { claudeCodeAdapter } from "./claude-code.ts";
import { opencodeAdapter } from "./opencode.ts";
import { qwenAdapter } from "./qwen.ts";

export type { SessionAdapter, SessionFact, ParseResult, SessionSummary } from "./adapter.ts";
export type { SessionRecord } from "./records.ts";

const ADAPTERS: Record<string, SessionAdapter> = {
  "claude-code": claudeCodeAdapter,
  opencode: opencodeAdapter,
  qwen: qwenAdapter,
};

export function getAdapter(id: string): SessionAdapter | undefined {
  return ADAPTERS[id];
}

export function listAdapterIds(): string[] {
  return Object.keys(ADAPTERS);
}
