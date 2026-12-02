// fix-lifecycle-assigned-reports (#220): a usage report assigned to sdlc roles (basis `assigned`) does not prove the
// skill was applied (usage-report-basis), so the lifecycle must not read it as use: it does not keep a skill from
// aging, it is not in the low_transfer window or the signals, and it does not revive an aging skill. Reports without a
// basis and `loaded` reports count as before (the positive half of every case).
// Each scenario starts its own server with the thresholds it needs; time is not faked.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { startServer, api as rawApi, login, createUser, loadDir, toB64, FIXTURES, ADMIN_PASSWORD } from "./lib/client.mjs";

const servers = [];
after(async () => {
  for (const s of servers) await s.stop?.();
});

const skillFiles = loadDir(join(FIXTURES, "skill-standard"));
const files = (name) =>
  skillFiles.map((f) => ({
    path: f.path.replace("pdf-tools", name),
    content: f.path.endsWith("SKILL.md") ? Buffer.from(f.content.toString("utf8").replace(/^name: pdf-tools$/m, `name: ${name}`)) : f.content,
  }));
let reportN = 1;

async function boot(env) {
  const srv = await startServer({ SKILLFORGE_AGING_DAYS: "3650", SKILLFORGE_ZOMBIE_WINDOW_DAYS: "30", SKILLFORGE_ZOMBIE_RETIRE_DAYS: "0", ...env }, { prefix: "skillforge-f220-" });
  assert.ok(srv.up, `server did not start: ${srv.stderr}`);
  servers.push(srv);
  const U = { admin: await login(srv.base, "admin", ADMIN_PASSWORD) };
  for (const [u, role] of [["alice", "contributor"], ["rita", "reviewer"], ["r1", "contributor"], ["r2", "contributor"], ["r3", "contributor"], ["s1", "contributor"], ["s2", "contributor"], ["s3", "contributor"]]) {
    await createUser(srv.base, U.admin.cookie, { username: u, password: `${u}-pw-123`, role });
    U[u] = await login(srv.base, u, `${u}-pw-123`);
  }
  const api = (method, path, body, who = "admin") => rawApi(srv.base, method, path, body, { cookie: U[who].cookie });
  const A = (n) => `/api/v1/artifacts/skill/${n}`;
  return {
    api,
    A,
    publish: async (name) => {
      assert.equal((await api("POST", "/api/v1/artifacts", { type: "skill", files: toB64(files(name)) }, "alice")).status, 201);
      assert.equal((await api("POST", `${A(name)}/transitions`, { to: "active", reason: "go" }, "rita")).status, 200);
    },
    usage: async (name, who, uses, helped, basis) => {
      const body = { uses, helped, ...(basis ? { basis, report_id: `f220-${reportN++}` } : {}) };
      const r = await api("POST", `${A(name)}/usage`, body, who);
      assert.equal(r.status, 201, `usage ${who}: ${JSON.stringify(r.data)}`);
    },
    sweep: () => api("POST", "/api/v1/admin/lifecycle/sweep", {}),
    status: async (name) => (await api("GET", A(name))).data.artifact.status,
    signals: async (name) => (await api("GET", `${A(name)}/lifecycle`)).data.signals,
    settle: () => new Promise((r) => setTimeout(r, 60)),
  };
}

// The server stamps a report with its own clock, so a report is never «fresh» against SKILLFORGE_AGING_DAYS=0 (the
// threshold is now): both skills age there, and the status cannot tell them apart (the first red run of this test
// failed for that reason, 2026-12-01). The activity the sweep compares is the signal last_activity_at: an assigned
// report must not move it past the version's time, a report without a basis must.
test("aging: an assigned report does not keep a skill alive; a report without a basis does", async () => {
  const h = await boot({ SKILLFORGE_AGING_DAYS: "0" });
  await h.publish("only-assigned");
  await h.publish("plain-report");
  await h.settle();
  const beforeReports = new Date().toISOString();
  await h.settle();
  await h.usage("only-assigned", "r1", 1, 1, "assigned");
  await h.usage("plain-report", "r1", 1, 1);
  const assigned = await h.signals("only-assigned");
  const plain = await h.signals("plain-report");
  assert.notEqual(assigned.last_activity_at, null, "the version's time is still activity");
  assert.ok(assigned.last_activity_at < beforeReports, `an assigned report is not activity: ${assigned.last_activity_at} >= ${beforeReports}`);
  assert.ok(plain.last_activity_at >= beforeReports, `a report without a basis is activity: ${plain.last_activity_at} < ${beforeReports}`);
  const r = await h.sweep();
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(await h.status("only-assigned"), "aging", "an assigned report is not activity");
});

test("zombie window and signals: assigned reports neither count as uses nor soften low_transfer", async () => {
  const h = await boot({ SKILLFORGE_ZOMBIE_MIN_USES: "20", SKILLFORGE_ZOMBIE_MIN_REPORTERS: "3", SKILLFORGE_ZOMBIE_TRANSFER_RATE: "0.2" });
  await h.publish("low-with-assigned");
  for (const who of ["r1", "r2", "r3"]) await h.usage("low-with-assigned", who, 20, 0);
  for (const who of ["s1", "s2", "s3"]) await h.usage("low-with-assigned", who, 20, 20, "assigned");
  const sig = await h.signals("low-with-assigned");
  assert.equal(sig.reporters_window, 3, JSON.stringify(sig));
  assert.equal(sig.uses_window, 60, JSON.stringify(sig));
  assert.equal(sig.transfer_rate_window, 0, JSON.stringify(sig));
  const r = await h.sweep();
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(await h.status("low-with-assigned"), "zombie", "assigned 'helped' must not save it");

  await h.publish("only-assigned-window");
  for (const who of ["s1", "s2", "s3"]) await h.usage("only-assigned-window", who, 20, 20, "assigned");
  const empty = await h.signals("only-assigned-window");
  assert.deepEqual({ uses: empty.uses_window, reporters: empty.reporters_window, rate: empty.transfer_rate_window }, { uses: 0, reporters: 0, rate: null });
});

test("revive: assigned reports do not bring an aging skill back; loaded reports do", async () => {
  const h = await boot({ SKILLFORGE_REVIVE_MIN_EVENTS: "3", SKILLFORGE_REVIVE_WINDOW_DAYS: "14" });
  for (const n of ["assigned-revive", "loaded-revive"]) {
    await h.publish(n);
    assert.equal((await h.api("POST", `${h.A(n)}/transitions`, { to: "aging", reason: "manual" }, "rita")).status, 200);
  }
  for (const who of ["r1", "r2", "r3"]) {
    await h.usage("assigned-revive", who, 1, 1, "assigned");
    await h.usage("loaded-revive", who, 1, 1, "loaded");
  }
  await h.settle();
  await h.sweep();
  assert.equal(await h.status("assigned-revive"), "aging", "assigned reports are not usage events");
  assert.equal(await h.status("loaded-revive"), "active", "loaded reports revive as before");
});
