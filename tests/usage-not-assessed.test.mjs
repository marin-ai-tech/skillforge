// usage-not-assessed: a usage report with `helped: null` says «the skill was applied, its benefit was not measured». It
// counts as a use everywhere a use counts, and it stays out of Transfer Rate and everything built on it: the rating's
// transfer part, Token Efficiency, the board, «my reports» and the low_transfer lifecycle rule. `helped: 0` keeps its
// meaning — «did not help». Requires `npm run build`.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { startServer, api as rawApi, login, createUser, loadDir, toB64, FIXTURES, ROOT, ADMIN_PASSWORD } from "./lib/client.mjs";

const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const PEOPLE = ["alice", "r1", "r2", "r3", "r4", "r5", "r6"];
const U = {};
let srv;
let mcp;
let cliToken;
let work;

const skillFiles = loadDir(join(FIXTURES, "skill-standard"));
const files = (name) =>
  skillFiles.map((f) => ({
    path: f.path.replace("pdf-tools", name),
    content: f.path.endsWith("SKILL.md") ? Buffer.from(f.content.toString("utf8").replace(/^name: pdf-tools$/m, `name: ${name}`)) : f.content,
  }));
const A = (n) => `/api/v1/artifacts/skill/${n}`;
const api = (method, path, body, who = "admin") => rawApi(srv.base, method, path, body, { cookie: U[who].cookie });
const report = (name, body, who = "alice") => api("POST", `${A(name)}/usage`, body, who);
const usage = async (name) => (await api("GET", `${A(name)}/usage`)).data;

async function publish(name) {
  assert.equal((await api("POST", "/api/v1/artifacts", { type: "skill", files: toB64(files(name)) }, "alice")).status, 201);
  assert.equal((await api("POST", `${A(name)}/transitions`, { to: "active", reason: "go" })).status, 200);
}

async function ok(name, body, who) {
  const r = await report(name, body, who);
  assert.equal(r.status, 201, `${name} ${JSON.stringify(body)}: ${JSON.stringify(r.data)}`);
  return r.data;
}

async function rpc(method, params) {
  const r = await fetch(`${srv.base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${mcp}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return (await r.json()).result;
}
const record = (args) => rpc("tools/call", { name: "record_usage", arguments: { type: "skill", ...args } });

function cli(args, base = srv.base) {
  return new Promise((res) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: work,
      env: { ...process.env, SKILLFORGE_CONFIG: join(work, "config.json"), NO_COLOR: "1", SKILLFORGE_URL: base, SKILLFORGE_TOKEN: cliToken },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => child.kill(), 30000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      res({ code, stdout, stderr });
    });
  });
}

before(async () => {
  srv = await startServer({ SKILLFORGE_AGING_DAYS: "3650" }, { prefix: "skillforge-notassessed-" });
  assert.ok(srv.up, `server did not start: ${srv.stderr}`);
  U.admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  for (const username of PEOPLE) {
    await createUser(srv.base, U.admin.cookie, { username, password: `${username}-pw-123`, role: "contributor" });
    U[username] = await login(srv.base, username, `${username}-pw-123`);
  }
  mcp = (await api("POST", "/api/v1/me/tokens", { name: "agent", mcp: true }, "alice")).data.token;
  cliToken = (await api("POST", "/api/v1/me/tokens", { name: "cli" }, "alice")).data.token;
  work = mkdtempSync(join(tmpdir(), "skillforge-notassessed-work-"));
});

after(async () => {
  await srv?.stop?.();
  if (work) rmSync(work, { recursive: true, force: true });
});

test("REST: helped null counts as a use and leaves Transfer Rate; helped 0 still means «did not help»", async () => {
  await publish("rest-notes");
  await ok("rest-notes", { uses: 4, helped: 3 });
  const r = await ok("rest-notes", { uses: 6, helped: null, basis: "loaded" });
  assert.equal(r.use_count, 10);
  assert.equal(r.help_count, 3);
  assert.equal(r.unassessed_count, 6);
  assert.equal(r.transfer_rate, 0.75);
  assert.deepEqual(r.report, { uses: 6, helped: null, basis: "loaded" });

  const u = await usage("rest-notes");
  const want = { uses: 10, helped: 3, transfer_rate: 0.75, unassessed_uses: 6 };
  assert.deepEqual(u.total, want);
  assert.deepEqual(u.versions[0], { version: r.version, ...want });
  const rows = Object.fromEntries(u.by_source.map((x) => [`${x.basis}`, x]));
  assert.deepEqual({ uses: rows.loaded.uses, helped: rows.loaded.helped, un: rows.loaded.unassessed_uses, rate: rows.loaded.transfer_rate }, { uses: 6, helped: 0, un: 6, rate: null });
  assert.deepEqual({ uses: rows.null.uses, un: rows.null.unassessed_uses, rate: rows.null.transfer_rate }, { uses: 4, un: 0, rate: 0.75 });

  const card = (await api("GET", A("rest-notes"))).data;
  assert.deepEqual(card.usage_total, want);
  const v = (await api("GET", `${A("rest-notes")}/versions/${r.version}`)).data;
  assert.deepEqual(v.usage, want);
  assert.deepEqual([v.use_count, v.help_count, v.unassessed_count], [10, 3, 6]);

  const zero = await ok("rest-notes", { uses: 4, helped: 0, basis: "loaded" });
  assert.equal(zero.transfer_rate, 0.375, "3 of 8 assessed uses: helped 0 lowers the rate");
  assert.equal(zero.unassessed_count, 6);
  assert.equal(zero.report.helped, 0);
});

test("only unassessed uses: the rate is «no data», not 0 — usage, metrics, rating, Token Efficiency", async () => {
  await publish("quiet-notes");
  for (const who of ["r1", "r2", "r3"]) await ok("quiet-notes", { uses: 20, helped: null, basis: "loaded" }, who);
  const u = await usage("quiet-notes");
  assert.deepEqual(u.total, { uses: 60, helped: 0, transfer_rate: null, unassessed_uses: 60 });
  assert.equal(u.by_source.length, 1);
  assert.equal(u.by_source[0].reporters, 3);
  assert.equal(u.by_source[0].transfer_rate, null);
  const m = (await api("GET", `${A("quiet-notes")}/metrics`)).data;
  assert.deepEqual({ uses: m.uses, helped: m.helped, un: m.unassessed_uses, rate: m.transfer_rate, eff: m.token_efficiency }, { uses: 60, helped: 0, un: 60, rate: null, eff: null });
  const { rating } = (await api("GET", A("quiet-notes"))).data;
  assert.equal(rating.components.transfer.value, null, JSON.stringify(rating));
  assert.equal(rating.people, 3, "people who applied it without measuring are its users");
  assert.equal(rating.enough, true);
  // A like recomputes the stored rating through the other query.
  assert.equal((await api("PUT", `${A("quiet-notes")}/like`, undefined, "r1")).status, 200);
  assert.equal((await api("GET", A("quiet-notes"))).data.rating.components.transfer.value, null);
});

test("a wrong assessment is refused with a message and writes nothing", async () => {
  await publish("strict-notes");
  for (const body of [{ uses: 1 }, { uses: 1, helped: "unknown" }, { uses: 1, helped: false }, { uses: 1, helped: 2 }, { uses: null, helped: null }, { helped: null }]) {
    const r = await report("strict-notes", body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.data.error, "usage_invalid");
    assert.match(r.data.message, /helped .*null/, JSON.stringify(r.data));
  }
  const u = await usage("strict-notes");
  assert.equal(u.total.uses, 0);
  assert.deepEqual(u.by_source, []);
});

test("a repeat that differs in the assessment changes nothing; the answer shows the stored report", async () => {
  await publish("repeat-notes");
  await ok("repeat-notes", { uses: 1, helped: null, basis: "loaded", report_id: "n1" });
  await ok("repeat-notes", { uses: 1, helped: 0, basis: "loaded", report_id: "n2" });
  const before = await usage("repeat-notes");
  const same = await report("repeat-notes", { uses: 1, helped: null, basis: "loaded", report_id: "n1" });
  assert.equal(same.status, 200);
  assert.deepEqual(same.data.report, { uses: 1, helped: null, basis: "loaded" });
  const later = await report("repeat-notes", { uses: 1, helped: 1, basis: "loaded", report_id: "n1" });
  assert.equal(later.status, 200);
  assert.equal(later.data.report.helped, null, "the first report stays: not assessed");
  const cleared = await report("repeat-notes", { uses: 1, helped: null, basis: "loaded", report_id: "n2" });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.report.helped, 0, "the first report stays: did not help");
  assert.deepEqual(await usage("repeat-notes"), before);
  assert.deepEqual(before.total, { uses: 2, helped: 0, transfer_rate: 0, unassessed_uses: 1 });
});

test("the stored row tells the three states apart: helped, did not help, not assessed", async () => {
  await publish("stored-notes");
  await ok("stored-notes", { uses: 1, helped: 1, report_id: "s1" });
  await ok("stored-notes", { uses: 1, helped: 0, report_id: "s0" });
  await ok("stored-notes", { uses: 1, helped: null, report_id: "sn" });
  const db = new DatabaseSync(join(srv.dataDir, "skillforge.db"), { readOnly: true });
  try {
    const rows = db.prepare("SELECT report_id, uses, helped, assessed FROM artifact_usage_reports WHERE report_id IN ('s1', 's0', 'sn') ORDER BY id").all();
    assert.deepEqual(rows.map((r) => ({ ...r })), [
      { report_id: "s1", uses: 1, helped: 1, assessed: 1 },
      { report_id: "s0", uses: 1, helped: 0, assessed: 1 },
      { report_id: "sn", uses: 1, helped: 0, assessed: 0 },
    ]);
  } finally {
    db.close();
  }
});

test("assigned and not assessed: still not a counted use, its uses are seen as not assessed", async () => {
  await publish("assigned-notes");
  const r = await ok("assigned-notes", { uses: 2, helped: null, basis: "assigned" });
  assert.deepEqual([r.use_count, r.help_count, r.unassessed_count, r.transfer_rate], [0, 0, 0, null]);
  const u = await usage("assigned-notes");
  assert.deepEqual(u.total, { uses: 0, helped: 0, transfer_rate: null, unassessed_uses: 0 });
  assert.deepEqual(u.assigned, { reports: 1, uses: 2, helped: 0, repeats: 0, unassessed_uses: 2 });
});

test("MCP: the schema announces null; record_usage stores it, a repeat is not counted twice, a missing helped is an error", async () => {
  await publish("mcp-notes");
  const tool = (await rpc("tools/list", {})).tools.find((t) => t.name === "record_usage");
  assert.deepEqual(tool.inputSchema.properties.helped.type, ["integer", "null"]);
  assert.ok(tool.inputSchema.required.includes("helped"));
  const args = { name: "mcp-notes", uses: 1, helped: null, basis: "loaded", report_id: "u1" };
  for (const step of ["first", "retry"]) {
    const r = await record(args);
    assert.notEqual(r.isError, true, `${step}: ${JSON.stringify(r)}`);
    assert.equal(r.structuredContent.use_count, 1, step);
    assert.equal(r.structuredContent.unassessed_count, 1, step);
    assert.equal(r.structuredContent.transfer_rate, null, step);
    assert.deepEqual(r.structuredContent.report, { uses: 1, helped: null, basis: "loaded" }, step);
  }
  const bad = await record({ name: "mcp-notes", uses: 1 });
  assert.equal(bad.isError, true);
  assert.match(JSON.stringify(bad), /null/);
  assert.deepEqual((await usage("mcp-notes")).total, { uses: 1, helped: 0, transfer_rate: null, unassessed_uses: 1 });
});

test("CLI: report-usage --not-assessed; together with --helped, or without both, exit code 2 and no record", async () => {
  await publish("cli-notes");
  const good = await cli(["report-usage", "skill/cli-notes", "--uses", "3", "--not-assessed", "--basis", "loaded", "--json"]);
  assert.equal(good.code, 0, good.stderr);
  assert.equal(JSON.parse(good.stdout).report.helped, null);
  const human = await cli(["report-usage", "skill/cli-notes", "--uses", "2", "--helped", "1"]);
  assert.equal(human.code, 0, human.stderr);
  assert.match(human.stdout, /uses 5, helped 1, transfer rate 50%, not assessed 3/);
  const both = await cli(["report-usage", "skill/cli-notes", "--uses", "3", "--not-assessed", "--helped", "1"]);
  assert.equal(both.code, 2, both.stdout + both.stderr);
  assert.match(both.stderr, /--not-assessed/);
  const neither = await cli(["report-usage", "skill/cli-notes", "--uses", "3"]);
  assert.equal(neither.code, 2, neither.stdout + neither.stderr);
  assert.match(neither.stderr, /--helped/);
  assert.equal((await usage("cli-notes")).total.uses, 5);
  const board = await cli(["metrics", "--q", "cli-notes"]);
  assert.match(board.stdout, /uses=5 helped=1 not_assessed=3/);
});

test("CLI with an older server: --not-assessed is refused with the reason, the metrics totals do not claim zero", async () => {
  const totals = { artifacts: 1, by_status: {}, uses: 7, helped: 3, transfer_rate: 0.429, sessions: 0, with_ablation: 0, ablation_mean: null, median_token_cost: null };
  const posted = [];
  const old = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const usageReport = req.method === "POST";
      if (usageReport) posted.push(JSON.parse(body));
      res.writeHead(usageReport ? 400 : 200, { "content-type": "application/json" });
      res.end(JSON.stringify(usageReport ? { error: "usage_invalid" } : { totals, items: [], next_offset: null }));
    });
  });
  await new Promise((ready) => old.listen(0, "127.0.0.1", ready));
  try {
    const base = `http://127.0.0.1:${old.address().port}`;
    const refused = await cli(["report-usage", "skill/any-notes", "--uses", "3", "--not-assessed"], base);
    assert.equal(refused.code, 2, refused.stdout + refused.stderr);
    assert.match(refused.stderr, /may not support --not-assessed yet; nothing was recorded/);
    assert.deepEqual(posted, [{ uses: 3, helped: null }]);
    const board = await cli(["metrics"], base);
    assert.equal(board.code, 0, board.stderr);
    assert.match(board.stdout, /uses=7 helped=3/);
    assert.doesNotMatch(board.stdout, /not_assessed/, "the server did not say how many");
  } finally {
    old.closeAllConnections();
    await new Promise((done) => old.close(done));
  }
});

test("the board and the export: totals and rows use assessed uses for the rate; the new CSV column is the last", async () => {
  await publish("board-rated");
  await publish("board-silent");
  await ok("board-rated", { uses: 4, helped: 2 });
  await ok("board-silent", { uses: 10, helped: null });
  const o = (await api("GET", "/api/v1/metrics/overview?q=board-&sort=transfer_rate&order=asc")).data;
  assert.deepEqual(o.items.map((i) => [i.name, i.uses, i.unassessed_uses, i.transfer_rate, i.token_efficiency === null]), [
    ["board-rated", 4, 0, 0.5, false],
    ["board-silent", 10, 10, null, true],
  ]);
  const { uses, helped, unassessed_uses, transfer_rate } = o.totals;
  assert.deepEqual({ uses, helped, unassessed_uses, transfer_rate }, { uses: 14, helped: 2, unassessed_uses: 10, transfer_rate: 0.5 });
  const none = (await api("GET", "/api/v1/metrics/overview?q=no-such-skill-here")).data;
  assert.equal(none.totals.unassessed_uses, 0);
  const csv = await (await fetch(`${srv.base}/api/v1/metrics/export?format=csv&q=board-&sort=name&order=asc`, { headers: { cookie: U.alice.cookie } })).text();
  const lines = csv.trim().split("\r\n").map((l) => l.split(","));
  assert.equal(lines[0].at(-1), '"unassessed_uses"');
  assert.deepEqual(lines.slice(1).map((l) => l.at(-1)), ["0", "10"]);
});

test("my usage reports: «helped N of M» is over assessed uses", async () => {
  await publish("mine-notes");
  await ok("mine-notes", { uses: 3, helped: 1 }, "r6");
  await ok("mine-notes", { uses: 4, helped: null, basis: "loaded" }, "r6");
  const item = (await api("GET", "/api/v1/me/overview", undefined, "r6")).data.usage_reports.items.find((i) => i.name === "mine-notes");
  assert.deepEqual({ reports: item.reports, uses: item.uses, helped: item.helped, not_helped: item.not_helped, un: item.unassessed_uses }, { reports: 2, uses: 7, helped: 1, not_helped: 2, un: 4 });
});

test("lifecycle: unassessed uses never make a skill zombie, are not reporters of the rule, and do not hide a bad rate", async () => {
  for (const n of ["zero-none", "zero-two", "zero-three"]) await publish(n);
  const before = new Date().toISOString();
  for (const who of ["r1", "r2", "r3", "r4"]) await ok("zero-none", { uses: 50, helped: null, basis: "loaded" }, who);
  for (const who of ["r1", "r2"]) await ok("zero-two", { uses: 20, helped: 0 }, who);
  for (const who of ["r3", "r4", "r5"]) await ok("zero-two", { uses: 20, helped: null }, who);
  for (const who of ["r1", "r2", "r3"]) await ok("zero-three", { uses: 20, helped: 0 }, who);
  for (const who of ["r4", "r5", "r6"]) await ok("zero-three", { uses: 20, helped: null }, who);

  const life = async (n) => (await api("GET", `${A(n)}/lifecycle`)).data;
  const none = await life("zero-none");
  assert.deepEqual(
    [none.signals.uses_window, none.signals.reporters_window, none.signals.assessed_uses_window, none.signals.assessed_reporters_window, none.signals.transfer_rate_window],
    [80, 4, 0, 0, null],
  );
  assert.ok(none.signals.last_activity_at >= before, "an unassessed use is activity");
  assert.equal(none.would_transition, null);
  const two = await life("zero-two");
  assert.deepEqual([two.signals.reporters_window, two.signals.assessed_reporters_window, two.signals.transfer_rate_window], [5, 2, 0]);
  assert.equal(two.would_transition, null, "two people assessed it; three are needed");

  const { cleanup } = (await api("GET", "/api/v1/lifecycle/board")).data;
  assert.deepEqual(cleanup.filter((c) => c.name === "zero-none" || c.name === "zero-two"), [], "not offered for removal");
  const low = cleanup.find((c) => c.name === "zero-three")?.reasons.find((x) => x.code === "low_transfer");
  assert.deepEqual(low?.metrics, { uses: 60, reporters: 3, transfer_rate: 0 }, JSON.stringify(cleanup));

  const r = await api("POST", "/api/v1/admin/lifecycle/sweep", {});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const status = async (n) => (await api("GET", A(n))).data.artifact.status;
  assert.equal(await status("zero-none"), "active");
  assert.equal(await status("zero-two"), "active");
  assert.equal(await status("zero-three"), "zombie", "three assessed zeros still count");
  const step = r.data.plan.find((p) => p.name === "zero-three");
  assert.deepEqual([step.rule, step.metrics], ["low_transfer", { uses: 60, reporters: 3, transfer_rate: 0 }]);
});

test("revive: unassessed uses are usage events", async () => {
  await publish("revive-notes");
  assert.equal((await api("POST", `${A("revive-notes")}/transitions`, { to: "aging", reason: "manual" })).status, 200);
  for (const who of ["r1", "r2", "r3"]) await ok("revive-notes", { uses: 1, helped: null, basis: "loaded" }, who);
  assert.equal((await api("POST", "/api/v1/admin/lifecycle/sweep", {})).status, 200);
  assert.equal((await api("GET", A("revive-notes"))).data.artifact.status, "active");
});
