import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { getAdapter } from "../src/sessions/index.ts";
import { sessionKey } from "../src/sessions/walk.ts";

const sessionId = "qwen-session-test";
const otherSession = "qwen-other-session";
const started = "2026-12-11T09:00:00.000Z";
const finished = "2026-12-11T09:00:03.000Z";

function call(id: string, skill: string, sid = sessionId) {
  return {
    type: "assistant",
    sessionId: sid,
    timestamp: started,
    model: "local/coder",
    message: { parts: [{ functionCall: { id, name: "skill", args: { skill } } }] },
  };
}

function result(id: string, sid = sessionId, executionStatus = "success", responseId = id) {
  return {
    type: "tool_result",
    sessionId: sid,
    timestamp: finished,
    message: { parts: [{ functionResponse: { id: responseId, name: "skill" } }] },
    toolCallResult: { callId: id, status: "success", executionStatus },
  };
}

test("Qwen pairs only successful calls in the same session and summarizes observed facts", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sf-qwen-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "session.jsonl");
  const lines = [
    {
      type: "user",
      sessionId,
      timestamp: started,
      cwd: dir,
      message: { parts: [{ text: "private prompt" }] },
    },
    call("once", "safe-retry"),
    call("denied", "refused"),
    call("missing", "incomplete"),
    call("foreign", "other"),
    call("wrong-response", "mismatch"),
    result("denied", sessionId, "not_started"),
    result("foreign", otherSession),
    result("wrong-response", sessionId, "success", "unrelated"),
    result("once"),
    result("once"),
  ];
  fs.writeFileSync(
    file,
    ["] malformed", "x".repeat(1024 * 1024 + 1), ...lines.map((line) => JSON.stringify(line))].join(
      "\n",
    ),
  );
  const adapter = getAdapter("qwen");
  assert.ok(adapter, "qwen must be available to sessions import");
  assert.deepEqual(adapter.findFiles(dir), [file]);
  const parsed = adapter.parse(file);
  assert.equal(parsed.sessions, 2);
  assert.equal(parsed.invocations, 1);
  assert.equal(parsed.skipped_lines, 2);
  assert.deepEqual(parsed.facts, [
    {
      skill: "safe-retry",
      session_key: sessionKey(sessionId),
      used_at: started,
      verification: "none",
      model: "local/coder",
      project: dir,
    },
  ]);
  const summary = parsed.summaries?.find((item) => item.session_key === sessionKey(sessionId));
  assert.equal(summary?.turns, 1);
  assert.equal(summary?.duration_s, 3);
  assert.deepEqual(summary?.skills, [{ name: "safe-retry", basis: "invoked" }]);
  assert.doesNotMatch(JSON.stringify(parsed), /qwen-session-test|private prompt|once/);
  const usage = path.join(dir, "usage_record.jsonl");
  fs.writeFileSync(
    usage,
    JSON.stringify({ sessionId, timestamp: finished, tools: [], skills: [] }),
  );
  assert.deepEqual(adapter.parse(usage), {
    facts: [],
    sessions: 0,
    invocations: 0,
    skipped_lines: 0,
    summaries: [],
  });
});
