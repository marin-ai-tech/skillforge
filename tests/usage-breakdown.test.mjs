// usage-breakdown: usage numbers add up inside one unit. Reports count uses (counted: loaded or without a basis;
// assigned: only assigned to a role), session facts count sessions (invoked, preloaded only). A repeat of the same
// report key from another event adds to `repeats`, not a second report. The sdlc plugin keys a stage report by
// project, change, stage, outcome and skill. The oracle is what each test sent, counted here — not the server's
// own summary. Negative cases: a retry of the same event, a repeat without occurrence_id, another author, another
// change and another project, an event without a change; a bad occurrence_id writes nothing. Requires `npm run build`.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api, login, createUser, ROOT, ADMIN_PASSWORD } from "./lib/client.mjs";

let srv;
let dataDir;
const who = {};
const tokens = {};
const env = () => ({ SKILLFORGE_PLUGINS_DIR: join(dataDir, "no-plugins"), SKILLFORGE_BUNDLED_PLUGINS_DIR: join(ROOT, "plugins") });
const call = (method, path, body, user = "admin") => api(srv.base, method, path, body, { cookie: who[user].cookie });
const b64 = (s) => Buffer.from(s).toString("base64");
const skillMd = (name) => `---\nname: ${name}\ndescription: Skill ${name} for the usage breakdown checks. Use when the user asks for ${name}.\n---\n\n# ${name}\n\nBody.\n`;

async function publish(type, path, text) {
  const r = await call("POST", "/api/v1/artifacts", { type, files: [{ path, content_base64: b64(text) }] }, "alice");
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const name = r.data.artifact.name;
  assert.equal((await call("POST", `/api/v1/artifacts/${type}/${name}/transitions`, { to: "active", reason: "fixture" })).status, 200);
}
const publishSkill = (name) => publish("skill", `${name}/SKILL.md`, skillMd(name));

async function rpc(token, method, params) {
  const r = await fetch(`${srv.base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = await r.json();
  assert.equal(body.error, undefined, JSON.stringify(body));
  return body.result;
}
const tool = (name, args, token) => rpc(token, "tools/call", { name, arguments: args });

const report = (name, body, user = "alice") => call("POST", `/api/v1/artifacts/skill/${name}/usage`, body, user);
const usage = async (name) => {
  const r = await call("GET", `/api/v1/artifacts/skill/${name}/usage`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
};
const assignedRow = (u) => u.by_source.find((x) => x.basis === "assigned");

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "skillforge-usage-breakdown-"));
  srv = await startServer(env(), { dataDir });
  assert.ok(srv.up, srv.stderr);
  who.admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  for (const [u, role] of [["alice", "contributor"], ["bob", "contributor"], ["station", "viewer"]]) {
    await createUser(srv.base, who.admin.cookie, { username: u, password: `${u}-pw-123`, role });
  }
  assert.equal((await call("PATCH", "/api/v1/admin/plugins/sdlc-registry", { enabled: true })).status, 200);
  await srv.stop();
  srv = await startServer(env(), { dataDir });
  assert.ok(srv.up, srv.stderr);
  who.admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  for (const u of ["alice", "bob", "station"]) who[u] = await login(srv.base, u, `${u}-pw-123`);
  for (const [name, user, body] of [
    ["agent", "alice", { name: "agent", mcp: true }],
    ["integration", "alice", { name: "sdlc", mcp: true, integration: true }],
    ["station", "station", { name: "station-agent", mcp: true }],
  ]) {
    const r = await call("POST", "/api/v1/me/tokens", body, user);
    assert.equal(r.status, 201, JSON.stringify(r.data));
    tokens[name] = r.data.token;
  }
  for (const s of ["split-notes", "repeat-notes", "mcp-notes", "metrics-notes", "bug-fix-protocol", "plan-notes"]) await publishSkill(s);
  await publish("agent", "agents/tester.md", "---\nname: tester\ndescription: The tester role.\nstages: [test]\nskills: [bug-fix-protocol]\ntags: [sdlc-role]\n---\nTest.\n");
  await publish("agent", "agents/architect.md", "---\nname: architect\ndescription: The architect role.\nstages: [design]\nskills: [plan-notes]\ntags: [sdlc-role]\n---\nDesign.\n");
});

after(async () => {
  if (srv?.up) await srv.stop();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

test("/usage: counted and assigned apart, their sum, repeats per source; total keeps only counted uses", async () => {
  assert.equal((await report("split-notes", { uses: 2, helped: 1 })).status, 201);
  for (const [id, occ] of [["a1", "e1"], ["a2", "e2"], ["a3", "e3"]]) {
    assert.equal((await report("split-notes", { uses: 1, helped: 1, basis: "assigned", report_id: id, occurrence_id: occ })).status, 201);
  }
  assert.equal((await report("split-notes", { uses: 1, helped: 1, basis: "assigned", report_id: "a1", occurrence_id: "e4" })).status, 200);
  assert.equal((await report("split-notes", { uses: 1, helped: 1, basis: "assigned", report_id: "a1", occurrence_id: "e5" })).status, 200);
  const u = await usage("split-notes");
  assert.deepEqual(u.total, { uses: 2, helped: 1, transfer_rate: 0.5, unassessed_uses: 0 });
  assert.deepEqual(u.assigned, { reports: 3, uses: 3, helped: 3, repeats: 2, unassessed_uses: 0 });
  assert.equal(u.all_uses, 5);
  const row = assignedRow(u);
  assert.equal(row.reports, 3, JSON.stringify(u.by_source));
  assert.equal(row.repeats, 2);
  assert.equal(row.transfer_rate, null);
  assert.equal(u.by_source.find((x) => x.basis === null)?.repeats, 0);
});

test("REST: a repeat from another event adds a repeat, not a report; a retry, a repeat without occurrence_id and another author do not", async () => {
  const body = { uses: 1, helped: 1, basis: "assigned", report_id: "k1" };
  assert.equal((await report("repeat-notes", { ...body, occurrence_id: "e1" })).status, 201);
  assert.equal((await report("repeat-notes", { ...body, occurrence_id: "e2" })).status, 200);
  assert.equal((await report("repeat-notes", { ...body, occurrence_id: "e2" })).status, 200, "a retry of the same event");
  assert.equal((await report("repeat-notes", body)).status, 200, "a repeat without occurrence_id");
  assert.equal((await report("repeat-notes", { ...body, occurrence_id: "e3" }, "bob")).status, 201, "bob's own report");
  const u = await usage("repeat-notes");
  assert.deepEqual(u.assigned, { reports: 2, uses: 2, helped: 2, repeats: 1, unassessed_uses: 0 });
  assert.equal(assignedRow(u).reporters, 2);
  assert.deepEqual(u.total, { uses: 0, helped: 0, transfer_rate: null, unassessed_uses: 0 });

  for (const occurrence_id of ["", "x".repeat(129), 7]) {
    const r = await report("repeat-notes", { uses: 1, helped: 1, occurrence_id });
    assert.equal(r.status, 400, `occurrence_id ${JSON.stringify(occurrence_id)}: ${JSON.stringify(r.data)}`);
    assert.equal(r.data.error, "usage_invalid");
  }
  assert.deepEqual((await usage("repeat-notes")).total, { uses: 0, helped: 0, transfer_rate: null, unassessed_uses: 0 }, "a bad occurrence_id wrote nothing");
});

test("MCP record_usage: occurrence_id in the schema; a repeat from another event adds a repeat; a bad one is an error without a record", async () => {
  const list = await rpc(tokens.agent, "tools/list", {});
  const schema = list.tools.find((t) => t.name === "record_usage").inputSchema;
  assert.ok(schema.properties.occurrence_id, JSON.stringify(schema));
  assert.notEqual(schema.additionalProperties, false);
  const args = { type: "skill", name: "mcp-notes", uses: 1, helped: 1, report_id: "m1" };
  for (const occurrence_id of ["e1", "e1", "e2"]) {
    const r = await tool("record_usage", { ...args, occurrence_id }, tokens.agent);
    assert.ok(!r.isError, JSON.stringify(r));
  }
  const bad = await tool("record_usage", { ...args, report_id: "m2", occurrence_id: "" }, tokens.agent);
  assert.equal(bad.isError, true, JSON.stringify(bad));
  const u = await usage("mcp-notes");
  assert.deepEqual(u.total, { uses: 1, helped: 1, transfer_rate: 1, unassessed_uses: 0 }, "counted once");
  const row = u.by_source.find((x) => x.source === "mcp");
  assert.equal(row.reports, 1, JSON.stringify(u.by_source));
  assert.equal(row.repeats, 1);
});

const key = (i) => i.toString(16).padStart(32, "0");
const fact = (i, basis) => ({ skill: "metrics-notes", session_key: key(i), used_at: "2026-11-20T10:00:00.000Z", verification: "none", ...(basis ? { basis } : {}) });

test("/metrics: invoked and preloaded-only sessions add up to sessions; assigned uses apart from counted uses", async () => {
  const facts = [fact(1), fact(2), { ...fact(2, "preloaded"), used_at: "2026-11-20T10:05:00.000Z" }, fact(3, "preloaded")];
  const sent = await call("POST", "/api/v1/me/session-facts", { source: "opencode", facts }, "alice");
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.equal(sent.data.accepted, facts.length, JSON.stringify(sent.data));
  assert.equal((await report("metrics-notes", { uses: 2, helped: 1 })).status, 201);
  assert.equal((await report("metrics-notes", { uses: 1, helped: 1, basis: "assigned", report_id: "x1", occurrence_id: "e1" })).status, 201);
  assert.equal((await report("metrics-notes", { uses: 1, helped: 1, basis: "assigned", report_id: "x2", occurrence_id: "e2" })).status, 201);
  assert.equal((await report("metrics-notes", { uses: 1, helped: 1, basis: "assigned", report_id: "x2", occurrence_id: "e3" })).status, 200);
  const m = (await call("GET", "/api/v1/artifacts/skill/metrics-notes/metrics")).data;
  assert.equal(m.sessions_count, 3);
  assert.equal(m.invoked_sessions_count, 2, JSON.stringify(m));
  assert.equal(m.preloaded_sessions_count, 1);
  assert.equal(m.invoked_sessions_count + m.preloaded_sessions_count, m.sessions_count);
  assert.equal(m.uses, 2, "assigned uses are not counted uses");
  assert.equal(m.transfer_rate, 0.5);
  assert.equal(m.assigned_uses, 2);
  assert.equal(m.assigned_repeats, 1);
});

test("my usage reports: uses and helped count only counted reports; assigned uses apart", async () => {
  const notes = await call("POST", "/api/v1/artifacts", { type: "skill", files: [{ path: "guide-notes/SKILL.md", content_base64: b64(skillMd("guide-notes")) }] }, "alice");
  assert.equal(notes.status, 201);
  assert.equal((await call("POST", "/api/v1/artifacts/skill/guide-notes/transitions", { to: "active", reason: "fixture" })).status, 200);
  for (const args of [
    { uses: 3, helped: 3, basis: "assigned" },
    { uses: 1, helped: 1, basis: "loaded" },
  ]) {
    const r = await tool("record_usage", { type: "skill", name: "guide-notes", ...args }, tokens.station);
    assert.ok(!r.isError, JSON.stringify(r));
  }
  const me = (await call("GET", "/api/v1/me/overview", undefined, "station")).data.usage_reports;
  const guide = me.items.find((i) => i.name === "guide-notes");
  assert.ok(guide, JSON.stringify(me));
  assert.equal(guide.reports, 2);
  assert.equal(guide.uses, 1, "assigned uses are not in uses");
  assert.equal(guide.helped, 1);
  assert.equal(guide.not_helped, 0);
  assert.equal(guide.assigned_uses, 3);
  assert.deepEqual(guide.basis, { loaded: 1, assigned: 1, unspecified: 0 });
});

// The sdlc plugin. sdlc 0.34.1 sends { id, project, event, change?, gate?, stage?, at, … } (eventBody in
// dist/mcp/outbox.js); its id hashes the time of the log entry, so a repeated check has a new id.
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const stageKey = (project, change, stage, helped, skill) => `sdlc-${sha([project, change, stage, String(helped), skill].join("\n")).slice(0, 32)}`;
const outcome = (event) => tool("report_outcome", { event }, tokens.integration).then((r) => {
  assert.ok(!r.isError, JSON.stringify(r));
  for (const x of r.structuredContent.reported) assert.equal(x.error, undefined, JSON.stringify(x));
  return r.structuredContent;
});
const verify = (id, result, change, project = "calc") => ({ id, project, event: `verify.${result}`, ...(change ? { change } : {}), stage: "test", at: "2026-11-25T10:00:00.000Z", sdlc: "0.34.1" });

test("report_outcome: a repeated check of the same change adds a repeat; a retry does not; another outcome is another report", async () => {
  await outcome(verify("v1", "passed", "add-memory"));
  await outcome(verify("v1", "passed", "add-memory"));
  await outcome(verify("v2", "passed", "add-memory"));
  await outcome(verify("v3", "failed", "add-memory"));
  const u = await usage("bug-fix-protocol");
  assert.deepEqual(u.assigned, { reports: 2, uses: 2, helped: 1, repeats: 1, unassessed_uses: 0 }, JSON.stringify(u));
  assert.deepEqual(u.total, { uses: 0, helped: 0, transfer_rate: null, unassessed_uses: 0 });
  // the key is the stage key, not the event id: a later sdlc event with the same key is a repeat of this report
  const again = await report("bug-fix-protocol", { uses: 1, helped: 1, basis: "assigned", report_id: stageKey("calc", "add-memory", "test", 1, "bug-fix-protocol"), occurrence_id: "v9" });
  assert.equal(again.status, 200, JSON.stringify(again.data));
});

test("report_outcome: another change, another project and an event without a change are separate reports", async () => {
  const before = (await usage("bug-fix-protocol")).assigned;
  await outcome(verify("w1", "passed", "fix-sign"));
  await outcome(verify("w2", "passed", "add-memory", "notes"));
  await outcome(verify("w3", "passed"));
  await outcome(verify("w4", "passed"));
  const after = (await usage("bug-fix-protocol")).assigned;
  assert.equal(after.reports - before.reports, 4, JSON.stringify({ before, after }));
  assert.equal(after.repeats, before.repeats, "none of them is a repeat of another");
  // an event without a change keeps the old report id
  assert.equal((await report("bug-fix-protocol", { uses: 1, helped: 1, basis: "assigned", report_id: "w3-bug-fix-protocol" })).status, 200);
});

test("report_outcome: a gate event of a change is keyed by its stage too", async () => {
  const gate = (id) => ({ id, project: "calc", event: "gate.spec.approved", change: "add-memory", gate: "spec", stage: "design", at: "2026-11-25T11:00:00.000Z", sdlc: "0.34.1" });
  await outcome(gate("g1"));
  await outcome(gate("g2"));
  const u = await usage("plan-notes");
  assert.deepEqual(u.assigned, { reports: 1, uses: 1, helped: 1, repeats: 1, unassessed_uses: 0 });
});
