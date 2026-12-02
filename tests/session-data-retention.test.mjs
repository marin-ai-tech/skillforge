// skill-value-evidence, E1: SKILLFORGE_SESSION_DATA_RETENTION_DAYS (default 365, 0 keeps everything) — the server
// removes session facts and shadow skill facts whose used_at is older than the limit, also facts written before, by a
// background job at start and once a day. A value that is not a non-negative integer stops the start and names the
// variable. Negative cases: a fact inside the limit stays; with 0 nothing is removed; the default removes a fact of
// 400 days but not one of 40.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api as rawApi, login, createUser, ADMIN_PASSWORD } from "./lib/client.mjs";

const VAR = "SKILLFORGE_SESSION_DATA_RETENTION_DAYS";
const dataDir = mkdtempSync(join(tmpdir(), "skillforge-retention-"));
after(() => rmSync(dataDir, { recursive: true, force: true }));

const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const key = (n) => n.toString(16).padStart(32, "0");
const skillMd = `---\nname: kept-skill\ndescription: Skill kept-skill for the retention of session facts. Use when the user asks about retention.\n---\n\n# Kept\n\nBody.\n`;
const AGES = [400, 40, 10];

/** Starts on the shared data directory, logs alice in, runs `fn`, stops. */
async function withServer(env, fn) {
  const srv = await startServer(env, { dataDir });
  assert.ok(srv.up, `server did not start: ${srv.stderr}`);
  try {
    const alice = await login(srv.base, "alice", "alice-pw-123").catch(() => null);
    const api = (method, path, body, who = alice) => rawApi(srv.base, method, path, body, who ? { cookie: who.cookie } : {});
    return await fn({ base: srv.base, api });
  } finally {
    await srv.stop();
  }
}

/** Sessions of kept-skill and shadow sessions of my-local, as alice sees them. */
async function counts(api) {
  const m = (await api("GET", "/api/v1/artifacts/skill/kept-skill/metrics")).data;
  const shadow = (await api("GET", "/api/v1/me/shadow-skills")).data;
  assert.ok(Array.isArray(shadow?.items), JSON.stringify(shadow));
  return { facts: m.sessions_count, shadow: shadow.items.find((x) => x.name === "my-local")?.sessions ?? 0 };
}

test("retention: 0 keeps everything, the default 365 removes a fact of 400 days, 30 removes one of 40; facts and shadow facts alike", async () => {
  await withServer({ [VAR]: "0" }, async ({ base, api }) => {
    const admin = await login(base, "admin", ADMIN_PASSWORD);
    await createUser(base, admin.cookie, { username: "alice", password: "alice-pw-123", role: "contributor" });
    const alice = await login(base, "alice", "alice-pw-123");
    const r = await api("POST", "/api/v1/artifacts", { type: "skill", files: [{ path: "kept-skill/SKILL.md", content_base64: Buffer.from(skillMd).toString("base64") }] }, alice);
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const facts = AGES.map((d, i) => ({ skill: "kept-skill", session_key: key(i + 1), used_at: ago(d), verification: "pass" }));
    const local_facts = AGES.map((d, i) => ({ name: "my-local", fingerprint: "b".repeat(64), session_key: key(i + 11), used_at: ago(d), verification: "pass" }));
    const up = await api("POST", "/api/v1/me/session-facts", { source: "claude-code", facts, local_facts }, alice);
    assert.equal(up.status, 200, JSON.stringify(up.data));
    assert.equal(up.data.accepted, 3, JSON.stringify(up.data));
    assert.equal(up.data.shadow?.accepted, 3, JSON.stringify(up.data));
  });

  await withServer({ [VAR]: "0" }, async ({ api }) => assert.deepEqual(await counts(api), { facts: 3, shadow: 3 }, "0 keeps everything"));
  await withServer({ [VAR]: "" }, async ({ api }) => assert.deepEqual(await counts(api), { facts: 2, shadow: 2 }, "default 365: the 400-day fact is gone"));
  await withServer({ [VAR]: "30" }, async ({ api }) => assert.deepEqual(await counts(api), { facts: 1, shadow: 1 }, "30: only the 10-day fact stays"));
});

test("retention: a value that is not a non-negative integer stops the start and names the variable", async () => {
  for (const bad of ["-1", "abc", "1.5"]) {
    const srv = await startServer({ [VAR]: bad }, { prefix: "skillforge-retention-bad-" });
    // A server that did start must not outlive the test (a red run hung on it, 2026-12-01).
    if (srv.up) await srv.stop();
    assert.equal(srv.up, false, `${VAR}=${bad} must stop the start`);
    assert.ok(String(srv.stderr).includes(VAR), `${bad}: ${srv.stderr}`);
  }
});

test("retention: a fact older than the limit is refused on intake - it would be removed by the next pass and still count against the daily limit", async () => {
  const srv = await startServer({ [VAR]: "30" }, { prefix: "skillforge-retention-intake-" });
  assert.ok(srv.up, srv.stderr);
  try {
    const admin = await login(srv.base, "admin", ADMIN_PASSWORD);
    await createUser(srv.base, admin.cookie, { username: "alice", password: "alice-pw-123", role: "contributor" });
    const alice = await login(srv.base, "alice", "alice-pw-123");
    const api = (method, path, body) => rawApi(srv.base, method, path, body, { cookie: alice.cookie });
    const r = await api("POST", "/api/v1/artifacts", { type: "skill", files: [{ path: "kept-skill/SKILL.md", content_base64: Buffer.from(skillMd).toString("base64") }] });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const facts = [40, 10].map((d, i) => ({ skill: "kept-skill", session_key: key(i + 21), used_at: ago(d), verification: "pass" }));
    const local_facts = [40, 10].map((d, i) => ({ name: "my-local", fingerprint: null, session_key: key(i + 31), used_at: ago(d), verification: "pass" }));
    const up = await api("POST", "/api/v1/me/session-facts", { source: "claude-code", facts, local_facts });
    assert.equal(up.status, 200, JSON.stringify(up.data));
    assert.deepEqual([up.data.accepted, up.data.rejected], [1, 1], JSON.stringify(up.data));
    assert.deepEqual([up.data.shadow.accepted, up.data.shadow.rejected], [1, 1], JSON.stringify(up.data));
  } finally {
    await srv.stop();
  }
});
