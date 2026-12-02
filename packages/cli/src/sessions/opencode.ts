import fs from "node:fs";
import type { ParseResult, SessionAdapter, SessionFact } from "./adapter.ts";
import { isStageText, stagePreloads } from "./sdlc-stage.ts";
import {
  createDraft,
  finalizeSummary,
  observeModel,
  observeTime,
  observeTurn,
  observeVerify,
  type SessionDraft,
} from "./summary.ts";
import { VERIFY_RE, findSessionFiles, sessionKey } from "./walk.ts";

/**
 * opencode-sessions: one OpenCode session export (`opencode export <id>`) per `*.json` file —
 * `{ info: { id }, messages: [{ info: { time }, parts: [...] }] }`, shape of OpenCode 1.18.34. A skill use is a
 * completed `skill` tool part; a check is a `bash` part whose command matches VERIFY_RE, passed when its exit code is 0.
 * sdlc-stage-preload: a `user` text part that is an sdlc stage command preloads the skills it printed.
 * Only the skill name, the hashed session id, the time and the verdict leave this module.
 */

type Part = {
  type?: unknown;
  text?: unknown;
  tool?: unknown;
  state?: {
    status?: unknown;
    input?: { name?: unknown; command?: unknown };
    metadata?: { exit?: unknown };
    time?: { start?: unknown };
  };
};
type Message = {
  info?: {
    role?: unknown;
    time?: { created?: unknown };
    modelID?: unknown;
    model?: { modelID?: unknown };
  };
  parts?: unknown;
};
/** session-fact-model: `model` is `info.modelID` of the message with the call (the provider is not sent). */
type Window = {
  skill: string;
  used_at: string;
  verdict: SessionFact["verification"];
  model: string | null;
};

/** UTF-8 with or without BOM, or UTF-16 with BOM (a `>` redirect in Windows PowerShell 5 writes UTF-16 LE). */
export function decodeExport(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString("utf16le");
  if (buf[0] === 0xfe && buf[1] === 0xff) {
    const le = Buffer.from(buf.subarray(2));
    le.swap16();
    return le.toString("utf16le");
  }
  const text = buf.toString("utf8");
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function isoTime(ms: unknown): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function skillUse(
  part: Part,
  msg: Message,
): { skill: string; used_at: string; model: string | null } | null {
  if (part.type !== "tool" || part.tool !== "skill") return null;
  const st = part.state;
  if (!st || st.status !== "completed" || typeof st.input?.name !== "string") return null;
  const used_at = isoTime(st.time?.start) ?? isoTime(msg.info?.time?.created);
  const model =
    typeof msg.info?.modelID === "string" && msg.info.modelID !== "" ? msg.info.modelID : null;
  return used_at ? { skill: st.input.name, used_at, model } : null;
}

/** null: not a check; otherwise whether it passed. */
function checkResult(part: Part): boolean | null {
  if (part.type !== "tool" || part.tool !== "bash") return null;
  const st = part.state;
  if (typeof st?.input?.command !== "string" || !VERIFY_RE.test(st.input.command)) return null;
  const exit = st.metadata?.exit;
  if (typeof exit === "number") return exit === 0;
  return st.status === "completed";
}

function partsOf(msg: Message): Part[] {
  return Array.isArray(msg.parts) ? (msg.parts as Part[]) : [];
}

type Session = {
  key: string;
  facts: SessionFact[];
  open: Window | null;
  /** sdlc-stage-preload: one per skill; a call of the same skill in the session wins. */
  preloads: Map<string, Window>;
  called: Set<string>;
  uses: number;
};

function factOf(key: string, w: Window, basis?: "preloaded"): SessionFact {
  return {
    skill: w.skill,
    session_key: key,
    used_at: w.used_at,
    verification: w.verdict,
    ...(basis ? { basis } : {}),
    ...(w.model ? { model: w.model } : {}),
  };
}

/** The stage skills of a `user` text part that is an sdlc stage command. */
function notePreloads(s: Session, part: Part, msg: Message): void {
  if (msg.info?.role !== "user" || part.type !== "text" || typeof part.text !== "string") return;
  if (!isStageText(part.text)) return;
  const used_at = isoTime(msg.info.time?.created);
  if (!used_at) return;
  const id = msg.info.model?.modelID;
  const model = typeof id === "string" && id !== "" ? id : null;
  for (const skill of stagePreloads(part.text)) {
    if (s.preloads.has(skill)) continue;
    s.preloads.set(skill, { skill, used_at, verdict: "none", model });
    s.uses++;
  }
}

function notePart(s: Session, part: Part, msg: Message): void {
  const use = skillUse(part, msg);
  if (use) {
    if (s.open) s.facts.push(factOf(s.key, s.open));
    s.open = { ...use, verdict: "none" };
    s.called.add(use.skill);
    s.uses++;
    return;
  }
  const passed = checkResult(part);
  if (passed === null) return notePreloads(s, part, msg);
  const verdict = passed ? "pass" : "fail";
  if (s.open) s.open.verdict = verdict;
  for (const w of s.preloads.values()) w.verdict = verdict;
}

function openCodeModel(msg: Message): string | null {
  const id = msg.info?.modelID;
  return typeof id === "string" && id !== "" && id !== "<synthetic>" ? id : null;
}

function observeOpenCodeMessage(draft: SessionDraft, msg: Message): void {
  observeTime(draft, isoTime(msg.info?.time?.created));
  if (msg.info?.role === "user") observeTurn(draft);
  if (msg.info?.role === "assistant") observeModel(draft, openCodeModel(msg));
  for (const part of partsOf(msg)) {
    observeTime(draft, isoTime(part.state?.time?.start));
    const passed = checkResult(part);
    if (passed !== null) observeVerify(draft, passed);
  }
}

function sessionFacts(
  sessionId: string,
  messages: Message[],
): { facts: SessionFact[]; uses: number; draft: SessionDraft } {
  const s: Session = {
    key: sessionKey(sessionId),
    facts: [],
    open: null,
    preloads: new Map(),
    called: new Set(),
    uses: 0,
  };
  const draft = createDraft();
  for (const msg of messages) {
    observeOpenCodeMessage(draft, msg);
    for (const part of partsOf(msg)) notePart(s, part, msg);
  }
  if (s.open) s.facts.push(factOf(s.key, s.open));
  for (const w of s.preloads.values()) {
    if (!s.called.has(w.skill)) s.facts.push(factOf(s.key, w, "preloaded"));
  }
  return { facts: s.facts, uses: s.uses, draft };
}

function readExport(
  file: string,
): { id: string; directory: string | null; messages: Message[] } | null {
  try {
    const data = JSON.parse(decodeExport(fs.readFileSync(file))) as {
      info?: { id?: unknown; directory?: unknown };
      messages?: unknown;
    };
    if (typeof data?.info?.id !== "string" || !Array.isArray(data.messages)) return null;
    // session-fact-installed-version: the project folder stays on the machine (see SessionFact.project).
    const dir = data.info.directory;
    const directory = typeof dir === "string" && dir !== "" ? dir : null;
    return { id: data.info.id, directory, messages: data.messages as Message[] };
  } catch {
    return null;
  }
}

export const opencodeAdapter: SessionAdapter = {
  id: "opencode",
  findFiles(root: string): string[] {
    return findSessionFiles(root, ".json");
  },
  parse(file: string): ParseResult {
    const session = readExport(file);
    if (!session) return { facts: [], sessions: 0, invocations: 0, skipped_lines: 1 };
    const { facts, uses, draft } = sessionFacts(session.id, session.messages);
    if (session.directory) for (const f of facts) f.project = session.directory;
    return {
      facts,
      sessions: 1,
      invocations: uses,
      skipped_lines: 0,
      summaries: [finalizeSummary(session.id, draft, facts, session.directory ?? undefined)],
    };
  },
};
