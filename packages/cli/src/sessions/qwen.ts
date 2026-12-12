import fs from "node:fs";
import path from "node:path";
import type { ParseResult, SessionAdapter, SessionFact } from "./adapter.ts";
import {
  createDraft,
  finalizeSummary,
  observeModel,
  observeTime,
  observeTurn,
  type SessionDraft,
} from "./summary.ts";
import { findSessionFiles, MAX_FILE_BYTES, sessionKey } from "./walk.ts";

const MAX_LINE_BYTES = 1024 * 1024;
const identifier = /^[A-Za-z0-9_-]{1,160}$/;
const journalEvents = new Set(["user", "assistant", "tool_result", "system"]);
type Obj = Record<string, unknown>;
type Invocation = { skill: string; used_at: string; model?: string };
type Session = {
  draft: SessionDraft;
  project?: string;
  pending: Map<string, Invocation>;
  finished: Set<string>;
  facts: SessionFact[];
};

function object(value: unknown): Obj | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : undefined;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && identifier.test(value);
}

function time(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Consume a bounded prefix of the file and skip oversized lines through the next newline. */
function readLines(file: string, visit: (line: Buffer | null) => void): void {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return;
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return;
    const chunk = Buffer.alloc(64 * 1024);
    const line = Buffer.alloc(MAX_LINE_BYTES + 1);
    let length = 0;
    for (let offset = 0; offset < stat.size;) {
      const count = fs.readSync(fd, chunk, 0, Math.min(chunk.length, stat.size - offset), offset);
      if (!count) break;
      offset += count;
      const data = chunk.subarray(0, count);
      for (let start = 0; start < count;) {
        const newline = data.indexOf(10, start);
        const end = newline === -1 ? count : newline;
        const size = end - start;
        if (length + size <= line.length) data.copy(line, length, start, end);
        length = Math.min(length + size, line.length + 1);
        if (newline === -1) break;
        visitLine(line, length, visit);
        length = 0;
        start = end + 1;
      }
    }
    if (length) visitLine(line, length, visit);
  } finally {
    fs.closeSync(fd);
  }
}

function visitLine(line: Buffer, length: number, visit: (line: Buffer | null) => void): void {
  if (length <= line.length && line[length - 1] === 13) length--;
  if (length) visit(length <= MAX_LINE_BYTES ? line.subarray(0, length) : null);
}

function noteCalls(
  session: Session,
  parts: Obj[],
  used_at: string,
  model: string | undefined,
): void {
  for (const part of parts) {
    const call = object(part.functionCall);
    const skill = object(call?.args)?.skill;
    if (call?.name !== "skill" || !validId(call.id) || !validId(skill)) continue;
    if (session.pending.has(call.id) || session.finished.has(call.id)) continue;
    session.pending.set(call.id, { skill, used_at, ...(model ? { model } : {}) });
  }
}

function matchesSkillResult(part: Obj, callId: string): boolean {
  const response = object(part.functionResponse);
  return response?.name === "skill" && response.id === callId;
}

function noteResult(session: Session, key: string, parts: Obj[], result: Obj | undefined): void {
  const id = result?.callId;
  if (!result || !validId(id) || !parts.some((part) => matchesSkillResult(part, id))) return;
  const pending = session.pending.get(id);
  if (!pending) return;
  session.pending.delete(id);
  session.finished.add(id);
  if (result.status !== "success" || result.executionStatus !== "success") return;
  session.facts.push({ ...pending, session_key: key, verification: "none" });
}

function noteEvent(session: Session, id: string, event: Obj, at: string): void {
  observeTime(session.draft, at);
  if (!session.project && typeof event.cwd === "string" && path.isAbsolute(event.cwd))
    session.project = event.cwd;
  const value = object(event.message)?.parts;
  const parts = Array.isArray(value) ? value.map(object).filter((part) => part !== undefined) : [];
  if (
    event.type === "user" &&
    parts.some((part) => typeof part.text === "string" && part.text.length)
  )
    observeTurn(session.draft);
  if (event.type === "assistant") {
    const model = typeof event.model === "string" ? event.model : undefined;
    observeModel(session.draft, model);
    noteCalls(session, parts, at, model);
  }
  if (event.type === "tool_result")
    noteResult(session, sessionKey(id), parts, object(event.toolCallResult));
}

function parseEvent(line: Buffer | null): Obj | undefined {
  if (!line) return undefined;
  try {
    return object(JSON.parse(line.toString("utf8")));
  } catch {
    return undefined;
  }
}

function parse(file: string): ParseResult {
  const sessions = new Map<string, Session>();
  let skipped = 0;
  readLines(file, (line) => {
    const event = parseEvent(line);
    if (!event) {
      skipped++;
      return;
    }
    if (typeof event.type !== "string" || !journalEvents.has(event.type)) return;
    const id = event.sessionId;
    const at = time(event.timestamp);
    if (!validId(id) || at === null) return;
    let session = sessions.get(id);
    if (!session) {
      session = { draft: createDraft(), pending: new Map(), finished: new Set(), facts: [] };
      sessions.set(id, session);
    }
    noteEvent(session, id, event, at);
  });
  const facts: SessionFact[] = [];
  const summaries = [...sessions].map(([id, session]) => {
    for (const fact of session.facts)
      facts.push(session.project ? { ...fact, project: session.project } : fact);
    return finalizeSummary(id, session.draft, session.facts, session.project);
  });
  return {
    facts,
    sessions: sessions.size,
    invocations: facts.length,
    skipped_lines: skipped,
    summaries,
  };
}

export const qwenAdapter: SessionAdapter = {
  id: "qwen",
  findFiles: (root) => findSessionFiles(root, ".jsonl"),
  parse,
};
