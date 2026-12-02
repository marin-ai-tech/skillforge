// skill-value-evidence, E1 (#189): shadow skills. With `sessions import --include-local` (consent for this run) the CLI
// also sends facts of local skills the registry does not have: the name and a fingerprint of the SKILL.md body (the
// same function the registry keeps as `body_sha256` of a version; frontmatter excluded) — no text, no path. A fingerprint
// that matches a registry version is no shadow: it becomes an ordinary fact of that skill on that version. The admin sees
// a summary without people, a person their own shadow skills. Privacy oracle: without the flag the request body carries
// no unregistered name (the body is captured by a proxy in front of the real server).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startServer, api as rawApi, login, createUser, ROOT, ADMIN_PASSWORD } from "./lib/client.mjs";

const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const { mainFileFingerprint } = await import(pathToFileURL(join(ROOT, "packages", "core", "dist", "index.js")).href);
const BODY = "\n# PDF tools\n\nExtract text from PDF files with the bundled script.\n";
const skillMd = (name, body = BODY) => `---\nname: ${name}\ndescription: Skill ${name} for shadow skill facts. Use when the user asks for ${name}.\n---\n${body}`;
const PDF_FP = mainFileFingerprint("skill", skillMd("pdf-tools"));
const F1 = "a".repeat(64);
const SECRET = "SECRET-SHADOW-do-not-upload";

let srv;
let base;
let admin;
let alice;
let bob;
let token;
let work;
let home;
const api = (method, path, body, who) => rawApi(base, method, path, body, who ? { cookie: who.cookie } : {});
const key = (n) => n.toString(16).padStart(32, "0");
const at = (h = 1) => new Date(Date.now() - h * 3600_000).toISOString();
const post = (body, who = alice) => api("POST", "/api/v1/me/session-facts", { source: "claude-code", facts: [], ...body }, who);
// One time for every shadow fact: a repeat must be the same fact (the first red run recomputed it per call, 2026-12-01).
const AT = at();
const shadowFact = (i, over = {}) => ({ name: "openspec-propose", fingerprint: F1, session_key: key(i), used_at: AT, verification: "pass", ...over });

// --- a proxy that records what the CLI sends -----------------------------------------------------------------------
let proxy;
let proxyBase;
const sent = [];
async function startProxy() {
  proxy = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    if (req.url.startsWith("/api/v1/me/session-facts")) sent.push(body.toString("utf8"));
    // Only the headers the API reads: fetch refuses hop-by-hop ones (connection, transfer-encoding).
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
    const timer = setTimeout(() => child.kill(), 60000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      res({ code, stdout, stderr, json: stdout.trim().startsWith("{") ? JSON.parse(stdout) : null });
    });
  });
}

/** A project with two local skills and a Claude Code log that calls pdf-tools, both locals and one without a folder. */
function claudeProject(name, sid) {
  const project = join(work, "projects", name);
  for (const [skill, text] of [["openspec-propose", skillMd("openspec-propose", `\n# Propose\n\n${SECRET}\n`)], ["my-pdf", skillMd("my-pdf")]]) {
    mkdirSync(join(project, ".claude", "skills", skill), { recursive: true });
    writeFileSync(join(project, ".claude", "skills", skill, "SKILL.md"), text);
  }
  const root = join(work, "logs", name);
  mkdirSync(join(root, "-proj"), { recursive: true });
  const line = (min, skill) =>
    JSON.stringify({ isSidechain: false, sessionId: sid, cwd: project, timestamp: new Date(Date.now() - 3600_000 + min * 60000).toISOString(), type: "assistant", message: { role: "assistant", model: "claude-opus-5-5", content: [{ type: "tool_use", id: `s${min}`, name: "Skill", input: { skill } }] } }) + "\n";
  writeFileSync(join(root, "-proj", `${sid}.jsonl`), line(1, "pdf-tools") + line(2, "openspec-propose") + line(3, "my-pdf") + line(4, "ghost-skill"));
  return { project, root };
}

before(async () => {
  srv = await startServer({}, { prefix: "skillforge-shadow-" });
  assert.ok(srv.up, srv.stderr);
  base = srv.base;
  admin = await login(base, "admin", ADMIN_PASSWORD);
  await createUser(base, admin.cookie, { username: "alice", password: "alice-pw-123", role: "contributor" });
  await createUser(base, admin.cookie, { username: "bob", password: "bob-pw-123", role: "contributor" });
  alice = await login(base, "alice", "alice-pw-123");
  bob = await login(base, "bob", "bob-pw-123");
  token = (await api("POST", "/api/v1/me/tokens", { name: "cli" }, alice)).data.token;
  const r = await api("POST", "/api/v1/artifacts", { type: "skill", files: [{ path: "pdf-tools/SKILL.md", content_base64: Buffer.from(skillMd("pdf-tools")).toString("base64") }] }, alice);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  work = mkdtempSync(join(tmpdir(), "skillforge-shadow-work-"));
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

test("intake: a shadow fact is stored apart, a fingerprint of a registry version is an ordinary fact, a repeat is a duplicate", async () => {
  const r = await post({ local_facts: [shadowFact(1), shadowFact(2, { name: "my-pdf", fingerprint: PDF_FP })] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.shadow, { accepted: 1, duplicates: 0, matched: 1, rejected: 0 });
  const m = (await api("GET", "/api/v1/artifacts/skill/pdf-tools/metrics")).data;
  assert.equal(m.sessions_count, 1, "the copy counts for the registry skill");
  assert.deepEqual(m.versions.map((v) => [v.version, v.installed_sessions_count]), [["0.1.0", 1]]);
  const again = await post({ local_facts: [shadowFact(1)] });
  assert.deepEqual(again.data.shadow, { accepted: 0, duplicates: 1, matched: 0, rejected: 0 });
});

test("admin summary without people, my own shadow skills, nobody else's", async () => {
  await post({ local_facts: [shadowFact(10, { verification: "fail" }), shadowFact(12, { name: "solo-skill", fingerprint: "d".repeat(64) })] }, bob);
  const s = await api("GET", "/api/v1/admin/shadow-skills", undefined, admin);
  assert.equal(s.status, 200, JSON.stringify(s.data));
  // Customer decision 01.12.2026: a name is shown when at least two people sent it (as models in metrics); the rest is
  // one count without names.
  assert.ok(!s.data.items.some((x) => x.name === "solo-skill"), "a skill of one person is shown by name");
  assert.ok(!JSON.stringify(s.data).includes("d".repeat(64)), "the fingerprint of a skill of one person is shown");
  assert.equal(s.data.single_person_skills, 1, JSON.stringify(s.data));
  const row = s.data.items.find((x) => x.name === "openspec-propose");
  assert.deepEqual({ ...row }, { name: "openspec-propose", fingerprint: F1, people: 2, agents: 1, sessions: 2, pass_rate: 0.5 });
  assert.ok(!s.data.items.some((x) => x.name === "my-pdf"), "a copy of a registry skill is no shadow");
  for (const who of ["alice", "bob"]) assert.ok(!JSON.stringify(s.data).includes(who), `the summary names ${who}`);

  const mine = await api("GET", "/api/v1/me/shadow-skills", undefined, alice);
  assert.equal(mine.status, 200, JSON.stringify(mine.data));
  assert.deepEqual(mine.data.items.map((x) => [x.name, x.fingerprint, x.sessions]), [["openspec-propose", F1, 1]]);
  assert.ok(mine.data.items[0].last_used_at);
});

test("refusals, rights, the MCP token, and deleting my facts deletes my shadow facts", async () => {
  const bad = await post({ local_facts: [shadowFact(20, { name: "../x" }), shadowFact(21, { fingerprint: "abc" }), shadowFact(22, { fingerprint: null })] });
  assert.deepEqual(bad.data.shadow, { accepted: 1, duplicates: 0, matched: 0, rejected: 2 });
  assert.equal((await api("GET", "/api/v1/admin/shadow-skills", undefined, alice)).status, 403);
  assert.equal((await api("GET", "/api/v1/admin/shadow-skills")).status, 401);
  const t = await api("POST", "/api/v1/me/tokens", { name: "agent", mcp: true }, alice);
  for (const [method, path, body] of [["POST", "/api/v1/me/session-facts", { source: "x", facts: [], local_facts: [shadowFact(23)] }], ["GET", "/api/v1/me/shadow-skills"]]) {
    const r = await rawApi(base, method, path, body, { token: t.data.token });
    assert.equal(r.status, 403, `${method} ${path}`);
    assert.equal(r.data.error, "mcp_token_forbidden");
  }
  assert.equal((await api("DELETE", "/api/v1/me/session-facts", undefined, alice)).status, 200);
  assert.deepEqual((await api("GET", "/api/v1/me/shadow-skills", undefined, alice)).data.items, []);
  assert.ok((await api("GET", "/api/v1/me/shadow-skills", undefined, bob)).data.items.some((x) => x.name === "openspec-propose"), "bob's facts stay");
  const after = (await api("GET", "/api/v1/admin/shadow-skills", undefined, admin)).data;
  assert.ok(!after.items.some((x) => x.name === "openspec-propose"), "one person left: the name is hidden");
});

test("CLI: without --include-local no unregistered name leaves the machine", async () => {
  const { root } = claudeProject("plain", "cc-plain");
  sent.length = 0;
  const r = await cli(["sessions", "import", "--root", root, "--json"], proxyBase);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.skipped_unknown, 3, JSON.stringify(r.json));
  assert.equal(sent.length, 1, "one upload request");
  const body = JSON.parse(sent[0]);
  assert.deepEqual(body.facts.map((f) => f.skill), ["pdf-tools"]);
  assert.equal(body.local_facts, undefined);
  for (const name of ["openspec-propose", "my-pdf", "ghost-skill", SECRET]) assert.ok(!sent[0].includes(name), `the body names ${name}`);
});

test("CLI --include-local: names and body fingerprints, null without a folder, no text and no path; the copy is matched on upload", async () => {
  const { project, root } = claudeProject("local", "cc-local");
  const dry = await cli(["sessions", "import", "--root", root, "--json", "--include-local", "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout + dry.stderr);
  const local = Object.fromEntries(dry.json.local_facts.map((f) => [f.name, f]));
  assert.deepEqual(Object.keys(local).sort(), ["ghost-skill", "my-pdf", "openspec-propose"]);
  assert.equal(local["my-pdf"].fingerprint, PDF_FP);
  assert.match(local["openspec-propose"].fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(local["ghost-skill"].fingerprint, null);
  assert.equal(local["openspec-propose"].session_key, createHash("sha256").update("cc-local").digest("hex").slice(0, 32));
  for (const f of dry.json.local_facts) {
    assert.deepEqual(Object.keys(f).filter((k) => !["name", "fingerprint", "session_key", "used_at", "verification", "basis", "model"].includes(k)), [], JSON.stringify(f));
  }
  for (const text of [SECRET, project, "projects"]) assert.ok(!dry.stdout.includes(text), `the output names ${text}`);

  sent.length = 0;
  const up = await cli(["sessions", "import", "--root", root, "--json", "--include-local"], proxyBase);
  assert.equal(up.code, 0, up.stdout + up.stderr);
  assert.deepEqual(up.json.uploaded.shadow, { accepted: 2, duplicates: 0, matched: 1, rejected: 0 }, JSON.stringify(up.json));
  assert.ok(!sent.join("").includes(SECRET) && !sent.join("").includes(project), "text or a path was sent");
  const noModel = await cli(["sessions", "import", "--root", root, "--json", "--include-local", "--dry-run", "--no-model"]);
  for (const f of noModel.json.local_facts) assert.equal(f.model, undefined);
});
