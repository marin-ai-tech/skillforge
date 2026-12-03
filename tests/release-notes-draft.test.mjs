// Acceptance test of change `release-notes-draft`, written by the team lead BEFORE the implementation; the executor
// does not change it. Requires `npm run build`.
//
// Before publishing a next version, the author asks the `release_notes` model task for a draft of the release notes:
// `POST /api/v1/artifacts/release-notes/draft` takes the body of the dry run, the server diffs the sent files against
// the latest version and the model answers 1–5 plain lines. Nothing is stored. The CLI has `publish --suggest-notes`.
// Negative cases: no draft without the task, without the right to publish, for an artifact the caller cannot see (the
// same 404 as an unknown one), for unchanged files, for a broken bundle, over the budget, with an MCP token — and the
// model never sees the files of a refused request; HTML and a sixth line of the model answer do not reach the draft.
// The model is tests/lib/fake-llm.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api as rawApi, login, createUser, ROOT, ADMIN_PASSWORD } from "./lib/client.mjs";
import { startFakeLlm } from "./lib/fake-llm.mjs";

const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const KEY = "sk-test-notes-draft-0000";
const DRAFT = "Adds a section about merging PDF files.";
const DRAFT_URL = "/api/v1/artifacts/release-notes/draft";
const skillMd = (name, extra = "") =>
  `---\nname: ${name}\ndescription: Skill ${name} for release notes drafts. Use when the user asks for ${name}.\n---\n\n# ${name}\n\nBody of ${name}.\n${extra}`;
const files = (name, extra) => [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(skillMd(name, extra)).toString("base64") }];

let srv;
let fake;
let admin;
let alice;
let bob;
let token;
let work;
const api = (method, path, body, who) => rawApi(srv.base, method, path, body, who ? { cookie: who.cookie } : {});
const publish = (name, version, extra, more = {}, who = alice) =>
  api("POST", "/api/v1/artifacts", { type: "skill", version, files: files(name, extra), changelog: `Version ${version} of ${name}.`, ...more }, who);
const draft = (name, extra, who = alice) => api("POST", DRAFT_URL, { type: "skill", files: files(name, extra) }, who);
const versions = async (name) => (await api("GET", `/api/v1/artifacts/skill/${name}/versions`, undefined, alice)).data;
const asked = () => fake.chatRequests().map((q) => JSON.stringify(q.body));
const llm = (more) => api("PUT", "/api/v1/admin/llm", { base_url: fake.url, model: "draft-model-1", ...more }, admin);

function versionCount(list) {
  const items = Array.isArray(list) ? list : (list?.items ?? list?.versions ?? []);
  return items.length;
}

function cli(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: work,
      env: { ...process.env, SKILLFORGE_CONFIG: join(work, "config.json"), SKILLFORGE_URL: srv.base, SKILLFORGE_TOKEN: token, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill(), 60_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
  });
}

function skillDir(name, extra) {
  const dir = join(work, "skills", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), skillMd(name, extra));
  return dir;
}

before(async () => {
  fake = await startFakeLlm({ reply: DRAFT });
  work = mkdtempSync(join(tmpdir(), "skillforge-draft-work-"));
  srv = await startServer({ SKILLFORGE_LLM_API_KEY: KEY, SKILLFORGE_LLM_KEY_ORIGINS: fake.origin }, { prefix: "skillforge-draft-", dataDir: mkdtempSync(join(tmpdir(), "skillforge-draft-data-")) });
  assert.ok(srv.up, srv.stderr);
  admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  await createUser(srv.base, admin.cookie, { username: "alice", password: "alice-pw-123", role: "contributor" });
  await createUser(srv.base, admin.cookie, { username: "bob", password: "bob-pw-123", role: "viewer" });
  await createUser(srv.base, admin.cookie, { username: "dave", password: "dave-pw-123", role: "contributor" });
  alice = await login(srv.base, "alice", "alice-pw-123");
  bob = await login(srv.base, "bob", "bob-pw-123");
  const dave = await login(srv.base, "dave", "dave-pw-123");
  token = (await api("POST", "/api/v1/me/tokens", { name: "cli" }, alice)).data.token;
  assert.equal((await publish("pdf-tools", "0.1.0")).status, 201);
  assert.equal((await api("POST", "/api/v1/teams", { name: "draft-team", lead: "dave" }, admin)).status, 201);
  const team = await api("POST", "/api/v1/artifacts", { type: "skill", files: files("team-only"), visibility: "team", owner_team: "draft-team" }, dave);
  assert.equal(team.status, 201, JSON.stringify(team.data));
});

after(async () => {
  await srv?.stop();
  await fake?.stop();
  if (srv?.dataDir) rmSync(srv.dataDir, { recursive: true, force: true });
  if (work) rmSync(work, { recursive: true, force: true });
});

test("without the model task there is no draft, and the model is not asked", async () => {
  const r = await draft("pdf-tools", "\nOFF-LINE-1180 merge.\n");
  assert.equal(r.status, 409, JSON.stringify(r.data));
  assert.equal(r.data.error, "llm_disabled");
  assert.ok(!asked().some((b) => b.includes("OFF-LINE-1180")), "the model saw files of a refused draft");
});

test("a draft from the difference with the latest version: the model gets the diff, nothing is published or stored", async () => {
  assert.equal((await llm({ validation_enabled: true })).status, 200);
  const before = versionCount(await versions("pdf-tools"));
  const r = await draft("pdf-tools", "\nDRAFT-LINE-5521 merge two PDF files.\n");
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.draft, DRAFT);
  assert.equal(r.data.model, "draft-model-1");
  const sent = fake.chatRequests().find((q) => JSON.stringify(q.body).includes("DRAFT-LINE-5521"));
  assert.ok(sent, "the model was not given the diff");
  assert.equal(sent.body.tools, undefined, "the draft request carries tools");
  assert.equal(sent.body.functions, undefined);
  assert.equal(versionCount(await versions("pdf-tools")), before, "a draft created a version");
});

test("the draft is plain text of at most five lines", async () => {
  fake.setReply("<b>Line one</b>\nLine two\nLine three\nLine four\nLine five\nLINE-SIX-SHOULD-GO");
  try {
    const r = await draft("pdf-tools", "\nSANITIZE-7012 change.\n");
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.ok(r.data.draft.startsWith("Line one"), r.data.draft);
    assert.ok(!r.data.draft.includes("<b>"), "HTML reached the draft");
    assert.ok(!r.data.draft.includes("LINE-SIX-SHOULD-GO"), "a sixth line reached the draft");
  } finally {
    fake.setReply(DRAFT);
  }
});

test("refusals: no right to publish, an artifact the caller cannot see or that does not exist, no changes, a broken bundle, an MCP token", async () => {
  const notOwner = await draft("pdf-tools", "\nREFUSE-OWNER-3301\n", bob);
  assert.equal(notOwner.status, 403, JSON.stringify(notOwner.data));
  assert.equal(notOwner.data.error, "not_owner");

  const hidden = await draft("team-only", "\nREFUSE-HIDDEN-3302\n", bob);
  const unknown = await draft("never-published", "\nREFUSE-UNKNOWN-3303\n", alice);
  assert.equal(hidden.status, 404, JSON.stringify(hidden.data));
  assert.equal(unknown.status, 404, JSON.stringify(unknown.data));
  assert.equal(hidden.data.error, unknown.data.error, "an invisible artifact answers differently from an unknown one");

  const same = await api("POST", DRAFT_URL, { type: "skill", files: files("pdf-tools") }, alice);
  assert.equal(same.status, 409, JSON.stringify(same.data));
  assert.equal(same.data.error, "no_changes");

  const broken = await api("POST", DRAFT_URL, { type: "skill", files: [{ path: "x/SKILL.md", content_base64: Buffer.from("REFUSE-BROKEN-3304 no frontmatter").toString("base64") }] }, alice);
  assert.equal(broken.status, 422, JSON.stringify(broken.data));
  assert.equal(broken.data.error, "invalid_bundle");

  const mcp = (await api("POST", "/api/v1/me/tokens", { name: "agent", mcp: true }, alice)).data.token;
  const viaMcp = await rawApi(srv.base, "POST", DRAFT_URL, { type: "skill", files: files("pdf-tools", "\nREFUSE-MCP-3305\n") }, { token: mcp });
  assert.equal(viaMcp.status, 403, JSON.stringify(viaMcp.data));

  const anon = await rawApi(srv.base, "POST", DRAFT_URL, { type: "skill", files: files("pdf-tools", "\nREFUSE-ANON-3306\n") });
  assert.equal(anon.status, 401, JSON.stringify(anon.data));

  for (const mark of ["REFUSE-OWNER-3301", "REFUSE-HIDDEN-3302", "REFUSE-UNKNOWN-3303", "REFUSE-BROKEN-3304", "REFUSE-MCP-3305", "REFUSE-ANON-3306"]) {
    assert.ok(!asked().some((b) => b.includes(mark)), `the model saw files of a refused draft (${mark})`);
  }
});

test("over the daily budget of the task the draft is refused before the model", async () => {
  // Earlier tests already spent requests of the task today, so a limit of 1 is used up.
  assert.equal((await llm({ validation_enabled: true, validation_daily_requests: 1 })).status, 200);
  try {
    const r = await draft("pdf-tools", "\nBUDGET-LINE-4410\n");
    assert.equal(r.status, 429, JSON.stringify(r.data));
    assert.equal(r.data.error, "llm_budget_exhausted");
    assert.ok(!asked().some((b) => b.includes("BUDGET-LINE-4410")), "the model was asked over the budget");
  } finally {
    assert.equal((await llm({ validation_enabled: true, validation_daily_requests: 1000 })).status, 200);
  }
});

test("CLI: publish --suggest-notes prints the draft and publishes nothing; refusals are readable; --changelog conflicts", async () => {
  const dir = skillDir("pdf-tools", "\nCLI-DRAFT-6620 merge.\n");
  const before = versionCount(await versions("pdf-tools"));
  const ok = await cli(["publish", dir, "--type", "skill", "--suggest-notes"]);
  assert.equal(ok.code, 0, ok.out + ok.err);
  assert.ok(ok.out.includes(DRAFT), ok.out + ok.err);
  assert.ok(asked().some((b) => b.includes("CLI-DRAFT-6620")), "the CLI draft did not reach the model");
  assert.equal(versionCount(await versions("pdf-tools")), before, "--suggest-notes published a version");

  const json = await cli(["publish", dir, "--type", "skill", "--suggest-notes", "--json"]);
  assert.equal(json.code, 0, json.out + json.err);
  assert.equal(JSON.parse(json.out).draft, DRAFT);

  const both = await cli(["publish", dir, "--type", "skill", "--suggest-notes", "--changelog", "Written by hand, long enough."]);
  assert.equal(both.code, 2, both.out + both.err);
  assert.equal(versionCount(await versions("pdf-tools")), before, "a conflicting call published a version");

  assert.equal((await llm({ validation_enabled: false })).status, 200);
  const off = await cli(["publish", dir, "--type", "skill", "--suggest-notes"]);
  assert.notEqual(off.code, 0, off.out + off.err);
  assert.ok((off.out + off.err).includes("llm_disabled"), off.out + off.err);
  assert.equal(versionCount(await versions("pdf-tools")), before, "a refused draft published a version");
});
