// Acceptance test of change `session-records` (E2), written by the team lead BEFORE the implementation; the executor
// does not change it. Requires `npm run build`.
//
// With `skillforge sessions import --include-sessions` (consent for this run) the CLI also sends one record per
// session, with skills or without: start, duration, human turns, model, the set of skills, the outcome of the last check
// and the number of failed checks — never text, paths, commands or the raw session id. The server compares sessions with
// a skill and without it per agent and model, shows numbers only with 20 sessions and 3 people on each side, gives a
// person their own summary, deletes records with the person's session data and after the retention limit.
// Privacy oracles: the record keys in `--dry-run --json` are exactly the record fields; no secret of the log in the
// output or in any column of the record tables; without the flag no request reaches the record intake (a proxy in front
// of the server records every request path).
// Fixtures (listed explicitly): tests/fixtures/sessions/sdlc-stage/stage-block.txt; the rest is built here.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startServer, api as rawApi, login, createUser, ROOT, ADMIN_PASSWORD } from "./lib/client.mjs";

const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const BLOCK = readFileSync(join(ROOT, "tests", "fixtures", "sessions", "sdlc-stage", "stage-block.txt"), "utf8");
const SECRET = "SECRET-RECORD-do-not-upload";
const INTAKE = "/api/v1/me/session-records";
const RECORD_KEYS = ["duration_s", "failed_checks", "model", "outcome", "session_key", "skills", "started_at", "turns"];
const skillMd = (name, body = `\n# ${name}\n\nBody of ${name}.\n`) =>
  `---\nname: ${name}\ndescription: Skill ${name} for session records. Use when the user asks for ${name}.\n---\n${body}`;
const hash = (sid) => createHash("sha256").update(sid).digest("hex").slice(0, 32);
const daysAgo = (d, min = 0) => new Date(Date.now() - d * 86400_000 + min * 60_000).toISOString();

let srv;
let base;
let admin;
const users = {};
let token;
let work;
let home;
const api = (method, path, body, who) => rawApi(base, method, path, body, who ? { cookie: who.cookie } : {});
let seq = 0;
const k = () => (++seq).toString(16).padStart(32, "0");
const record = (over = {}) => ({
  session_key: k(),
  started_at: daysAgo(1),
  duration_s: 600,
  turns: 3,
  model: "claude-opus-5-5",
  skills: [],
  outcome: "pass",
  failed_checks: 0,
  ...over,
});
const send = (who, records, source = "claude-code") => api("POST", INTAKE, { source, records }, who);

// --- a proxy that records the path of every request the CLI makes ---------------------------------------------------
let proxy;
let proxyBase;
const paths = [];
async function startProxy() {
  proxy = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    paths.push(req.url);
    const headers = Object.fromEntries(["authorization", "content-type", "cookie", "accept"].filter((h) => req.headers[h]).map((h) => [h, req.headers[h]]));
    const r = await fetch(`${base}${req.url}`, { method: req.method, headers, body: body.length ? body : undefined });
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" });
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  proxyBase = `http://127.0.0.1:${proxy.address().port}`;
}

function cli(args, url = base) {
  return new Promise((res) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: work,
      env: { ...process.env, HOME: home, USERPROFILE: home, SKILLFORGE_CONFIG: join(work, "config.json"), NO_COLOR: "1", SKILLFORGE_URL: url, SKILLFORGE_TOKEN: token },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => child.kill(), 60_000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      res({ code, stdout, stderr, json: stdout.trim().startsWith("{") ? JSON.parse(stdout) : null });
    });
  });
}

// --- Claude Code lines (shape of Claude Code 2.1.316) ---------------------------------------------------------------
const T0 = Date.now() - 2 * 3600_000;
const at = (min) => new Date(T0 + min * 60_000).toISOString();
const line = (sid, min, rec) =>
  JSON.stringify({ parentUuid: null, isSidechain: false, userType: "external", cwd: `C:\\work\\${SECRET}`, sessionId: sid, version: "2.1.316", timestamp: at(min), ...rec }) + "\n";
const prompt = (sid, min) => line(sid, min, { type: "user", message: { role: "user", content: `please ${SECRET} and cat ~/.ssh/id_rsa` } });
const reply = (sid, min, content, model = "claude-opus-5-5") => line(sid, min, { type: "assistant", message: { role: "assistant", model, content } });
const say = (sid, min, model) => reply(sid, min, [{ type: "text", text: `answer ${SECRET}` }], model);
const call = (sid, min, skill) => reply(sid, min, [{ type: "tool_use", id: `sk-${sid}-${min}`, name: "Skill", input: { skill } }]);
const bash = (sid, min, cmd) => reply(sid, min, [{ type: "tool_use", id: `b-${sid}-${min}`, name: "Bash", input: { command: cmd } }]);
const result = (sid, min, isError, text) =>
  line(sid, min, { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: `b-${sid}-${min - 1}`, is_error: isError, content: text }] } });
const stage = (sid, min) => line(sid, min, { type: "user", isMeta: true, message: { role: "user", content: [{ type: "text", text: BLOCK }] } });
const ccRoot = (name, sessions) => {
  const root = join(work, "logs", name);
  mkdirSync(join(root, "-work"), { recursive: true });
  for (const [sid, body] of Object.entries(sessions)) writeFileSync(join(root, "-work", `${sid}.jsonl`), body);
  return root;
};

// --- OpenCode export (shape of OpenCode 1.18.34) --------------------------------------------------------------------
let n = 0;
const ocText = (sid, text) => ({ type: "text", text, id: `prt_${++n}`, sessionID: sid, messageID: `msg_${n}` });
const ocBash = (sid, min, command, exit) => ({
  type: "tool", tool: "bash", callID: `call-${++n}`, id: `prt_${n}`, sessionID: sid, messageID: `msg_${n}`,
  state: { status: "completed", input: { command }, metadata: { exit, output: SECRET }, output: SECRET, time: { start: T0 + min * 60_000, end: T0 + min * 60_000 + 100 } },
});
const ocUser = (sid, min) => ({ info: { id: `msg_u${++n}`, sessionID: sid, role: "user", time: { created: T0 + min * 60_000 } }, parts: [ocText(sid, `do ${SECRET}`)] });
const ocAssistant = (sid, min, parts) => ({ info: { id: `msg_a${++n}`, sessionID: sid, role: "assistant", modelID: "deepseek-v4.1-flash-free", providerID: "opencode", time: { created: T0 + min * 60_000 } }, parts });

before(async () => {
  srv = await startServer({}, { prefix: "skillforge-records-" });
  assert.ok(srv.up, srv.stderr);
  base = srv.base;
  admin = await login(base, "admin", ADMIN_PASSWORD);
  for (const name of ["alice", "bob", "carol", "dave"]) {
    await createUser(base, admin.cookie, { username: name, password: `${name}-pw-123`, role: "contributor" });
    users[name] = await login(base, name, `${name}-pw-123`);
  }
  token = (await api("POST", "/api/v1/me/tokens", { name: "cli" }, users.alice)).data.token;
  for (const name of ["pdf-tools", "review-kit"]) {
    const r = await api("POST", "/api/v1/artifacts", { type: "skill", files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(skillMd(name)).toString("base64") }] }, users.alice);
    assert.equal(r.status, 201, JSON.stringify(r.data));
  }
  // A team skill alice cannot see.
  assert.equal((await api("POST", "/api/v1/teams", { name: "rec-team", lead: "dave" }, admin)).status, 201);
  const team = await api("POST", "/api/v1/artifacts", { type: "skill", visibility: "team", owner_team: "rec-team", files: [{ path: "team-only/SKILL.md", content_base64: Buffer.from(skillMd("team-only")).toString("base64") }] }, users.dave);
  assert.equal(team.status, 201, JSON.stringify(team.data));
  work = mkdtempSync(join(tmpdir(), "skillforge-records-work-"));
  home = join(work, "home");
  mkdirSync(home, { recursive: true });
  await startProxy();
});

after(async () => {
  if (srv?.up) await srv.stop();
  if (proxy) {
    proxy.closeAllConnections();
    await new Promise((r) => proxy.close(r));
  }
  if (work) rmSync(work, { recursive: true, force: true });
});

test("intake: exactly the record fields are stored, refusals, a repeat replaces the record", async () => {
  const good = record({ cwd: `C:\\${SECRET}`, prompt: SECRET, command: `npm test ${SECRET}`, sessionId: SECRET });
  const r = await send(users.bob, [
    good,
    record({ session_key: "a".repeat(31) }),
    record({ outcome: "green" }),
    record({ started_at: daysAgo(400) }),
    // Second-model review: Date.parse takes text in brackets after a time; a strict ISO time only, nothing else stored.
    record({ started_at: `${daysAgo(2)} (${SECRET})` }),
  ]);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data, { accepted: 1, updated: 0, rejected: 4 });
  const again = await send(users.bob, [{ ...good, turns: 9 }]);
  assert.deepEqual(again.data, { accepted: 0, updated: 1, rejected: 0 });
  const mine = await api("GET", "/api/v1/me/session-records/summary", undefined, users.bob);
  assert.equal(mine.status, 200, JSON.stringify(mine.data));
  assert.equal(mine.data.records, 1, "the repeat replaced the record");

  // Nothing of the extra fields in any column of the record tables.
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(srv.dataDir, "skillforge.db"), { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'session_record%'").all().map((t) => t.name);
    assert.ok(tables.includes("session_records"), `tables: ${tables}`);
    for (const t of tables) {
      for (const row of db.prepare(`SELECT * FROM ${t}`).all()) {
        assert.ok(!JSON.stringify(row).includes(SECRET), `${t} keeps a value it must not: ${JSON.stringify(row)}`);
      }
    }
  } finally {
    db.close();
  }
});

test("skills of a record: visible registry skills, a copy counts for the registry skill, context tokens", async () => {
  const card = await api("GET", "/api/v1/artifacts/skill/pdf-tools", undefined, users.carol);
  const ctx = card.data.latest.quality.context;
  const { mainFileFingerprint } = await import(pathToFileURL(join(ROOT, "packages", "core", "dist", "index.js")).href);
  const r = await send(users.carol, [
    record({
      skills: [{ name: "pdf-tools", basis: "invoked" }, { name: "team-only", basis: "invoked" }, { name: "ghost-skill", basis: "preloaded" }],
      local_skills: [
        { name: "my-pdf", fingerprint: mainFileFingerprint("skill", skillMd("pdf-tools")), basis: "invoked" },
        { name: "other-local", fingerprint: "e".repeat(64), basis: "preloaded" },
      ],
      local_context_tokens: 50,
    }),
  ]);
  assert.deepEqual(r.data, { accepted: 1, updated: 0, rejected: 0 });
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(srv.dataDir, "skillforge.db"), { readOnly: true });
  try {
    const dump = JSON.stringify(db.prepare("SELECT * FROM session_record_skills").all());
    assert.ok(!dump.includes("team-only"), "a skill carol cannot see is stored");
    assert.ok(!dump.includes("ghost-skill"), "an unknown skill is stored");
    assert.ok(!dump.includes("my-pdf"), "the copy of pdf-tools is stored as a shadow");
    assert.ok(dump.includes("other-local"), "the shadow skill is missing");
    const tokens = db.prepare("SELECT * FROM session_records").all().map((row) => row.context_tokens);
    assert.ok(tokens.includes(ctx.every_turn + ctx.on_use + 50), `context_tokens ${tokens}, expected ${ctx.every_turn + ctx.on_use + 50}`);
  } finally {
    db.close();
  }
});

test("comparison per agent and model: numbers with 20 sessions and 3 people on each side, «not enough» otherwise", async () => {
  const empty = await api("GET", "/api/v1/artifacts/skill/review-kit/metrics");
  assert.deepEqual(empty.data.comparison, []);

  const people = [users.alice, users.bob, users.carol];
  const pdf = [{ name: "pdf-tools", basis: "invoked" }];
  // Models of this test only, so records of the other tests do not change the numbers; three people send each model.
  // claude-code: with pdf-tools 20 sessions (15 pass, 5 fail) by three people; without 20 (10 pass, 10 fail) by three.
  for (let i = 0; i < 20; i++) {
    const who = people[i % 3];
    assert.equal((await send(who, [record({ model: "cmp-model-1", skills: pdf, outcome: i < 15 ? "pass" : "fail" })])).data.accepted, 1);
    assert.equal((await send(who, [record({ model: "cmp-model-1", outcome: i < 10 ? "pass" : "fail" })])).data.accepted, 1);
  }
  // opencode: with pdf-tools 20 sessions by three people, without 20 by two people only.
  for (let i = 0; i < 20; i++) {
    await send(people[i % 3], [record({ model: "cmp-model-2", skills: pdf })], "opencode");
    await send(people[i % 2], [record({ model: "cmp-model-2", outcome: "fail" })], "opencode");
  }
  const m = await api("GET", "/api/v1/artifacts/skill/pdf-tools/metrics");
  assert.equal(m.status, 200, JSON.stringify(m.data));
  const cc = m.data.comparison.find((row) => row.runtime === "claude-code" && row.model === "cmp-model-1");
  assert.ok(cc, JSON.stringify(m.data.comparison));
  assert.equal(cc.enough, true);
  assert.deepEqual([cc.with.sessions, cc.with.people, cc.with.green_rate], [20, 3, 0.75]);
  assert.deepEqual([cc.without.sessions, cc.without.people, cc.without.green_rate], [20, 3, 0.5]);
  assert.equal(typeof cc.with.context_tokens_avg, "number");

  const oc = m.data.comparison.find((row) => row.runtime === "opencode" && row.model === "cmp-model-2");
  assert.ok(oc, JSON.stringify(m.data.comparison));
  assert.equal(oc.without.people, 2);
  assert.equal(oc.enough, false);
  assert.equal(oc.with.green_rate, null);
  assert.equal(oc.without.green_rate, null);
  assert.equal(oc.with.context_tokens_avg, null);
  assert.equal(oc.with.sessions, 20);
  assert.equal(oc.without.sessions, 20);
});

test("my own summary, the MCP token, and deleting my session data deletes my records", async () => {
  const s = await api("GET", "/api/v1/me/session-records/summary", undefined, users.alice);
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.ok(s.data.records > 0);
  const row = s.data.rows.find((r) => r.runtime === "claude-code" && r.model === "cmp-model-1");
  assert.ok(row, JSON.stringify(s.data.rows));
  assert.ok(row.with_skills.sessions > 0 && row.without_skills.sessions > 0);
  assert.equal(row.enough, false, "alice alone has fewer than 20 sessions on each side");
  assert.equal(row.with_skills.green_rate, null);

  assert.equal((await api("GET", "/api/v1/me/session-records/summary")).status, 401);
  const mcp = await api("POST", "/api/v1/me/tokens", { name: "agent", mcp: true }, users.alice);
  const viaMcp = await rawApi(base, "POST", INTAKE, { source: "claude-code", records: [record()] }, { token: mcp.data.token });
  assert.equal(viaMcp.status, 403);
  assert.equal(viaMcp.data.error, "mcp_token_forbidden");

  const bobBefore = (await api("GET", "/api/v1/me/session-records/summary", undefined, users.bob)).data.records;
  assert.equal((await api("DELETE", "/api/v1/me/session-facts", undefined, users.alice)).status, 200);
  assert.equal((await api("GET", "/api/v1/me/session-records/summary", undefined, users.alice)).data.records, 0);
  assert.equal((await api("GET", "/api/v1/me/session-records/summary", undefined, users.bob)).data.records, bobBefore, "bob's records stay");
});

test("CLI: one record per session with skills or without, exactly the record fields, no secret", async () => {
  const root = ccRoot("records", {
    "sess-one":
      prompt("sess-one", 0) +
      call("sess-one", 1, "pdf-tools") +
      bash("sess-one", 2, "npm test") +
      result("sess-one", 3, true, `Exit code 1 ${SECRET}`) +
      prompt("sess-one", 4) +
      bash("sess-one", 5, "npm test") +
      result("sess-one", 6, false, "Exit code 0") +
      say("sess-one", 10),
    "sess-two": prompt("sess-two", 0) + say("sess-two", 3),
  });
  const r = await cli(["sessions", "import", "--root", root, "--include-sessions", "--dry-run", "--json"]);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(!r.stdout.includes(SECRET), "a secret of the log is in the output");
  assert.ok(!r.stdout.includes("sess-one"), "the raw session id is in the output");
  const records = r.json.records;
  assert.equal(records.length, 2, JSON.stringify(records));
  for (const rec of records) assert.deepEqual(Object.keys(rec).sort(), RECORD_KEYS, JSON.stringify(rec));
  const one = records.find((x) => x.session_key === hash("sess-one"));
  const two = records.find((x) => x.session_key === hash("sess-two"));
  assert.deepEqual(
    { turns: one.turns, skills: one.skills, outcome: one.outcome, failed_checks: one.failed_checks, model: one.model, duration_s: one.duration_s, started_at: one.started_at },
    { turns: 2, skills: [{ name: "pdf-tools", basis: "invoked" }], outcome: "pass", failed_checks: 1, model: "claude-opus-5-5", duration_s: 600, started_at: at(0) },
  );
  assert.deepEqual({ turns: two.turns, skills: two.skills, outcome: two.outcome, failed_checks: two.failed_checks }, { turns: 1, skills: [], outcome: "none", failed_checks: 0 });

  const noModel = await cli(["sessions", "import", "--root", root, "--include-sessions", "--no-model", "--dry-run", "--json"]);
  assert.ok(noModel.json.records.every((x) => x.model === null), "--no-model keeps a model");

  // Sending: through the proxy, the records reach the intake; the summary of the run counts them.
  const sent = await cli(["sessions", "import", "--root", root, "--include-sessions", "--json"], proxyBase);
  assert.equal(sent.code, 0, sent.stderr);
  assert.ok(paths.some((p) => p.startsWith(INTAKE)), `no request to ${INTAKE}: ${paths}`);
  assert.equal(sent.json.records, 2);
  assert.deepEqual(sent.json.uploaded.records, { accepted: 2, updated: 0, rejected: 0 });
});

test("CLI without --include-sessions: no records, no request to the intake", async () => {
  const root = ccRoot("plain", { "sess-plain": prompt("sess-plain", 0) + call("sess-plain", 1, "pdf-tools") + say("sess-plain", 2) });
  paths.length = 0;
  const dry = await cli(["sessions", "import", "--root", root, "--dry-run", "--json"]);
  assert.equal(dry.code, 0, dry.stderr);
  assert.equal("records" in dry.json, false);
  const sent = await cli(["sessions", "import", "--root", root, "--json"], proxyBase);
  assert.equal(sent.code, 0, sent.stderr);
  assert.ok(paths.length > 0, "the proxy saw no request at all");
  assert.ok(!paths.some((p) => p.startsWith(INTAKE)), `a request reached ${INTAKE}`);
});

test("CLI: a stage preload and a local skill in the record; OpenCode export", async () => {
  const project = join(work, "proj-local");
  mkdirSync(join(project, ".claude", "skills", "my-local"), { recursive: true });
  writeFileSync(join(project, ".claude", "skills", "my-local", "SKILL.md"), skillMd("my-local", `\n# Mine\n\n${"Long local guidance. ".repeat(40)}\n`));
  const cwdLine = (sid, min, rec) => line(sid, min, { cwd: project, ...rec });
  const root = ccRoot("stage", {
    "sess-stage":
      cwdLine("sess-stage", 0, { type: "user", message: { role: "user", content: "build it" } }) +
      stage("sess-stage", 1) +
      cwdLine("sess-stage", 2, { type: "assistant", message: { role: "assistant", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "sk-local", name: "Skill", input: { skill: "my-local" } }] } }),
  });
  const r = await cli(["sessions", "import", "--root", root, "--include-sessions", "--include-local", "--dry-run", "--json"]);
  assert.equal(r.code, 0, r.stderr);
  const rec = r.json.records.find((x) => x.session_key === hash("sess-stage"));
  assert.ok(rec, JSON.stringify(r.json.records));
  assert.deepEqual(Object.keys(rec).sort(), [...RECORD_KEYS, "local_context_tokens", "local_skills"].sort());
  assert.ok(rec.skills.some((s) => s.name === "pdf-tools" && s.basis === "preloaded"), JSON.stringify(rec.skills));
  assert.equal(rec.local_skills.length, 1, JSON.stringify(rec.local_skills));
  assert.equal(rec.local_skills[0].name, "my-local");
  assert.equal(rec.local_skills[0].basis, "invoked");
  assert.match(rec.local_skills[0].fingerprint, /^[0-9a-f]{64}$/);
  assert.ok(rec.local_context_tokens > 0);
  assert.ok(!r.stdout.includes(project), "the project path is in the output");

  const oc = join(work, "oc");
  mkdirSync(oc, { recursive: true });
  const sid = "ses_records_oc";
  writeFileSync(
    join(oc, `${sid}.json`),
    JSON.stringify({
      info: { id: sid, directory: `C:\\work\\${SECRET}`, version: "1.18.34", time: { created: T0 } },
      messages: [ocUser(sid, 0), ocAssistant(sid, 1, [ocBash(sid, 1, "npm test", 0)]), ocUser(sid, 2), ocAssistant(sid, 3, [ocText(sid, "done")])],
    }),
  );
  const o = await cli(["sessions", "import", "--harness", "opencode", "--root", oc, "--include-sessions", "--dry-run", "--json"]);
  assert.equal(o.code, 0, o.stderr);
  assert.ok(!o.stdout.includes(SECRET));
  const orec = o.json.records.find((x) => x.session_key === hash(sid));
  assert.ok(orec, JSON.stringify(o.json.records));
  assert.deepEqual({ turns: orec.turns, model: orec.model, outcome: orec.outcome }, { turns: 2, model: "deepseek-v4.1-flash-free", outcome: "pass" });
});

test("retention: a record older than the limit is removed when the server starts with the limit", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "skillforge-records-retention-"));
  let one = await startServer({}, { dataDir });
  try {
    assert.ok(one.up, one.stderr);
    const a = await login(one.base, "admin", ADMIN_PASSWORD);
    const r = await rawApi(one.base, "POST", INTAKE, { source: "claude-code", records: [record({ started_at: daysAgo(40) }), record({ started_at: daysAgo(10) })] }, { cookie: a.cookie });
    assert.deepEqual(r.data, { accepted: 2, updated: 0, rejected: 0 });
    await one.stop();
    one = await startServer({ SKILLFORGE_SESSION_DATA_RETENTION_DAYS: "30" }, { dataDir });
    assert.ok(one.up, one.stderr);
    const a2 = await login(one.base, "admin", ADMIN_PASSWORD);
    let records = -1;
    for (let i = 0; i < 40 && records !== 1; i++) {
      records = (await rawApi(one.base, "GET", "/api/v1/me/session-records/summary", undefined, { cookie: a2.cookie })).data.records;
      if (records !== 1) await new Promise((res) => setTimeout(res, 250));
    }
    assert.equal(records, 1, "the 40-day record stays");
  } finally {
    if (one?.up) await one.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("CLI: started_at leaves the machine as a UTC time, whatever form the log keeps it in", async () => {
  // Lead review of the CLI: the first line's time went out as the log's own string; a time with an offset (or text after
  // it, which Date.parse accepts) must leave as new Date(ms).toISOString().
  const sid = "sess-offset";
  const offsetLine = (min, rec) => line(sid, min, { timestamp: `2026-11-27T1${3 + min}:00:00.000+03:00`, ...rec });
  const root = ccRoot("offset", {
    [sid]:
      offsetLine(0, { type: "user", message: { role: "user", content: "start" } }) +
      offsetLine(1, { type: "assistant", message: { role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: "ok" }] } }),
  });
  const r = await cli(["sessions", "import", "--root", root, "--include-sessions", "--dry-run", "--json"]);
  assert.equal(r.code, 0, r.stderr);
  const rec = r.json.records.find((x) => x.session_key === hash(sid));
  assert.ok(rec, JSON.stringify(r.json.records));
  assert.equal(rec.started_at, "2026-11-27T10:00:00.000Z");
  assert.equal(rec.duration_s, 3600);
});
