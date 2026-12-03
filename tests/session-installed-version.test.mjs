// session-fact-installed-version (#213): a session fact carries the version installed on the person's machine, not
// the newest version published before the session. The CLI finds the project of a session in the log (Claude Code
// `cwd`, OpenCode `info.directory`), reads the installs there — our lock file of the agent folder in the project and
// for the user, and the sdlc record `openspec/.sdlc/team.json` (fixture: tests/fixtures/sessions/sdlc-team/team.json,
// the shape of sdlc 0.34.1 in calc) — and sends the one version all installs made no later than the session name, or
// null. The server keeps the basis of the version: installed, unknown, or time (an older client and all facts written
// before). Negative cases: an install after the session, installs that disagree, no cwd, a broken lock — all null; no
// project path leaves the machine; an installed fact is never rewritten by a repeat.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api as rawApi, login, createUser, ROOT, ADMIN_PASSWORD, NEXT_NOTES } from "./lib/client.mjs";

const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const TEAM_JSON = readFileSync(join(ROOT, "tests", "fixtures", "sessions", "sdlc-team", "team.json"), "utf8");
let srv;
let base;
let alice;
let token;
let work;
let home;
const api = (method, path, body, who) => rawApi(base, method, path, body, who ? { cookie: who.cookie } : {});
const metrics = async (name) => (await api("GET", `/api/v1/artifacts/skill/${name}/metrics`)).data;
const key = (n) => n.toString(16).padStart(32, "0");
const skillMd = (name) => `---\nname: ${name}\ndescription: Skill ${name} for installed versions of session facts. Use when the user asks for ${name}.\n---\n\n# ${name}\n\nBody ${name}.\n`;
const publish = async (name, version, body = version, changelog) => {
  const r = await api("POST", "/api/v1/artifacts", { type: "skill", version, ...(changelog ? { changelog } : {}), files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(skillMd(`${name}`) + body).toString("base64") }] }, alice);
  assert.equal(r.status, 201, JSON.stringify(r.data));
};
const send = (facts) => api("POST", "/api/v1/me/session-facts", { source: "claude-code", facts }, alice);
const versionsOf = (m) => Object.fromEntries(m.versions.map((v) => [v.version, [v.sessions_count, v.installed_sessions_count, v.time_sessions_count]]));

// Facts sent straight to the server: a little after now, so both versions were published before them.
const LATER = () => new Date(Date.now() + 3600_000).toISOString();

// --- local projects for the CLI -----------------------------------------------------------------------------------
const DAY = 86_400_000;
const SESSION_AT = new Date(Date.now() - DAY); // the sessions of the logs
const before_ = new Date(SESSION_AT.getTime() - DAY).toISOString();
const after_ = new Date(SESSION_AT.getTime() + 3600_000).toISOString();
const lock = (entries) =>
  JSON.stringify({ registry: "http://registry.example", artifacts: Object.fromEntries(entries.map(([name, version, at]) => [`skill/${name}`, { version, digest: "sha256:x", files: {}, installed_at: at }])) });
function project(name, files) {
  const dir = join(work, "projects", name);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  mkdirSync(dir, { recursive: true });
  return dir;
}

let n = 0;
const T = (min) => new Date(SESSION_AT.getTime() + min * 60000).toISOString();
const ocExport = (root, sid, directory) => {
  mkdirSync(root, { recursive: true });
  const ms = (min) => SESSION_AT.getTime() + min * 60000;
  const part = { type: "tool", tool: "skill", callID: `c${++n}`, id: `p${n}`, sessionID: sid, messageID: `m${n}`, state: { status: "completed", input: { name: "pdf-tools" }, output: "", time: { start: ms(1), end: ms(1) + 100 } } };
  const info = { id: sid, version: "1.18.34", time: { created: ms(0) }, ...(directory ? { directory } : {}) };
  writeFileSync(join(root, `${sid}.json`), JSON.stringify({ info, messages: [{ info: { id: `mu${n}`, sessionID: sid, role: "user", time: { created: ms(0) } }, parts: [{ type: "text", text: "go", id: `t${n}` }] }, { info: { id: `ma${n}`, sessionID: sid, role: "assistant", modelID: "m", time: { created: ms(1) } }, parts: [part] }] }));
};
const ccSession = (root, sid, cwd) => {
  mkdirSync(join(root, "-proj"), { recursive: true });
  const line = (rec) => JSON.stringify({ isSidechain: false, sessionId: sid, timestamp: T(1), ...(cwd ? { cwd } : {}), ...rec }) + "\n";
  writeFileSync(join(root, "-proj", `${sid}.jsonl`), line({ type: "user", message: { role: "user", content: "go" } }) + line({ type: "assistant", message: { role: "assistant", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "s1", name: "Skill", input: { skill: "pdf-tools" } }] } }));
};

function importFrom(root, ...extra) {
  return new Promise((res) => {
    const child = spawn(process.execPath, [CLI, "sessions", "import", "--root", root, "--json", ...extra], {
      cwd: work,
      env: { ...process.env, HOME: home, USERPROFILE: home, SKILLFORGE_CONFIG: join(work, "config.json"), NO_COLOR: "1", SKILLFORGE_URL: base, SKILLFORGE_TOKEN: token },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => child.kill(), 60000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      res({ code, stdout, json: stdout ? JSON.parse(stdout) : null, stderr });
    });
  });
}
const sessionKey = (sid) => createHash("sha256").update(sid).digest("hex").slice(0, 32);
const versionBySession = (facts) => Object.fromEntries(facts.map((f) => [f.session_key, f.version]));

before(async () => {
  srv = await startServer({}, { prefix: "skillforge-installed-version-" });
  assert.ok(srv.up, srv.stderr);
  base = srv.base;
  const admin = await login(base, "admin", ADMIN_PASSWORD);
  await createUser(base, admin.cookie, { username: "alice", password: "alice-pw-123", role: "contributor" });
  alice = await login(base, "alice", "alice-pw-123");
  token = (await api("POST", "/api/v1/me/tokens", { name: "cli" }, alice)).data.token;
  for (const name of ["pdf-tools", "basis-skill", "repeat-skill"]) {
    await publish(name, "0.1.0", "first");
    await publish(name, "0.1.1", "second", NEXT_NOTES);
  }
  work = mkdtempSync(join(tmpdir(), "skillforge-installed-version-work-"));
  home = join(work, "home");
  mkdirSync(home, { recursive: true });
});

after(async () => {
  if (srv?.up) await srv.stop();
  if (work) rmSync(work, { recursive: true, force: true });
});

test("intake: installed, unknown (null or a version the skill lacks), time (no field), rejected (not a string)", async () => {
  const at = LATER();
  const fact = (i, over) => ({ skill: "basis-skill", session_key: key(i), used_at: at, verification: "none", ...over });
  const r = await send([fact(1, { version: "0.1.0" }), fact(2, { version: null }), fact(3, { version: "9.9.9" }), fact(4, {}), fact(5, { version: 7 })]);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.accepted, 4, JSON.stringify(r.data));
  assert.equal(r.data.rejected, 1);
  const m = await metrics("basis-skill");
  assert.deepEqual(versionsOf(m), { "0.1.0": [1, 1, 0], "0.1.1": [1, 0, 1] }, JSON.stringify(m.versions));
  assert.equal(m.version_unknown_sessions_count, 2);
  assert.equal(m.sessions_count, 4);
});

test("a repeat fixes a fact by time; an installed fact is never rewritten", async () => {
  const at = LATER();
  const fact = (i, over) => ({ skill: "repeat-skill", session_key: key(100 + i), used_at: at, verification: "none", ...over });
  assert.equal((await send([fact(1, {}), fact(2, { version: "0.1.0" })])).data.accepted, 2);
  const again = await send([fact(1, { version: "0.1.0" }), fact(2, { version: "0.1.1" })]);
  assert.equal(again.data.duplicates, 2, JSON.stringify(again.data));
  assert.equal(again.data.accepted, 0);
  const m = await metrics("repeat-skill");
  assert.deepEqual(versionsOf(m), { "0.1.0": [2, 2, 0] }, JSON.stringify(m.versions));
  assert.equal(m.version_unknown_sessions_count, 0);
  // an unknown fact is not rewritten either
  assert.equal((await send([fact(3, { version: null })])).data.accepted, 1);
  await send([fact(3, { version: "0.1.0" })]);
  assert.equal((await metrics("repeat-skill")).version_unknown_sessions_count, 1);
});

test("CLI, OpenCode: the version from the project lock and from the sdlc record; an install after the session is unknown; no path in the output", async () => {
  const p1 = project("oc-lock", { ".opencode/.skillforge-lock.json": lock([["pdf-tools", "0.1.0", before_]]) });
  const p2 = project("oc-sdlc", { "openspec/.sdlc/team.json": TEAM_JSON });
  const p3 = project("oc-late", { ".opencode/.skillforge-lock.json": lock([["pdf-tools", "0.1.1", after_]]) });
  const root = join(work, "oc");
  ocExport(root, "ses_lock", p1);
  ocExport(root, "ses_sdlc", p2);
  ocExport(root, "ses_late", p3);
  const dry = await importFrom(root, "--harness", "opencode", "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  assert.deepEqual(versionBySession(dry.json.facts), { [sessionKey("ses_lock")]: "0.1.0", [sessionKey("ses_sdlc")]: "0.1.0", [sessionKey("ses_late")]: null }, JSON.stringify(dry.json.facts));
  for (const f of dry.json.facts) {
    assert.deepEqual(Object.keys(f).filter((k) => !["skill", "session_key", "used_at", "verification", "basis", "model", "version"].includes(k)), [], JSON.stringify(f));
  }
  for (const dir of [p1, p2, p3, "projects", "oc-lock"]) assert.ok(!dry.stdout.includes(dir), `the output names ${dir}`);
});

test("CLI, Claude Code: the project lock gives the version; no installs, a disagreeing user lock, no cwd and a broken lock give null", async () => {
  const good = project("cc-good", { ".claude/.skillforge-lock.json": lock([["pdf-tools", "0.1.0", before_]]) });
  const none = project("cc-none", {});
  const split = project("cc-split", { ".claude/.skillforge-lock.json": lock([["pdf-tools", "0.1.0", before_]]) });
  const broken = project("cc-broken", { ".claude/.skillforge-lock.json": "{ not json" });
  const root = join(work, "cc");
  ccSession(root, "cc-good", good);
  ccSession(root, "cc-none", none);
  ccSession(root, "cc-nocwd", null);
  ccSession(root, "cc-broken", broken);
  const dry = await importFrom(root, "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  assert.deepEqual(versionBySession(dry.json.facts), { [sessionKey("cc-good")]: "0.1.0", [sessionKey("cc-none")]: null, [sessionKey("cc-nocwd")]: null, [sessionKey("cc-broken")]: null }, JSON.stringify(dry.json.facts));

  // The user lock names another version: the agent could have loaded either, so the version is unknown.
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude", ".skillforge-lock.json"), lock([["pdf-tools", "0.1.1", before_]]));
  const root2 = join(work, "cc2");
  ccSession(root2, "cc-split", split);
  const dry2 = await importFrom(root2, "--dry-run");
  assert.equal(dry2.code, 0, dry2.stderr);
  assert.deepEqual(versionBySession(dry2.json.facts), { [sessionKey("cc-split")]: null }, JSON.stringify(dry2.json.facts));
  // Review: the user lock was installed after the session; it keeps only that install, so what it held then is unknown
  // and the older project install does not win alone.
  writeFileSync(join(home, ".claude", ".skillforge-lock.json"), lock([["pdf-tools", "0.1.1", after_]]));
  const root3 = join(work, "cc3");
  ccSession(root3, "cc-later-user", split);
  const dry3 = await importFrom(root3, "--dry-run");
  assert.deepEqual(versionBySession(dry3.json.facts), { [sessionKey("cc-later-user")]: null }, JSON.stringify(dry3.json.facts));
  rmSync(join(home, ".claude"), { recursive: true, force: true });
  assert.ok(!dry.stdout.includes(good) && !dry2.stdout.includes(split), "a project path is in the output");
});

test("CLI upload: the installed version reaches the metrics of its version", async () => {
  const p = project("oc-upload", { ".opencode/.skillforge-lock.json": lock([["pdf-tools", "0.1.0", before_]]) });
  const root = join(work, "oc-upload");
  ocExport(root, "ses_upload", p);
  const up = await importFrom(root, "--harness", "opencode");
  assert.equal(up.code, 0, up.stderr);
  assert.equal(up.json.uploaded.accepted, 1, JSON.stringify(up.json));
  const m = await metrics("pdf-tools");
  assert.deepEqual(versionsOf(m), { "0.1.0": [1, 1, 0] }, JSON.stringify(m.versions));
});
