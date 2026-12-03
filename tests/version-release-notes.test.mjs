// Acceptance test of change `version-release-notes`, written by the team lead BEFORE the implementation; the executor
// does not change it. Requires `npm run build`.
//
// A person publishing the next version of an artifact writes release notes (10–2000 characters). Without notes the
// server refuses when no model is set up; with the `release_notes` model task active it accepts the version as
// `pending` and the model writes the notes in the background, marked `model`. Automatic paths (import here) write a
// text of their own (`auto`) without a model. Old versions without notes get model notes too. The owner may replace the
// notes. The dry run (validate) never refuses for notes; it tells whether the next version needs them or the model
// writes them, so a contributor's publish form knows without the admin model settings. Negative cases: no version on a refusal; a viewer cannot edit notes; the model request carries the file diff.
// The model is tests/lib/fake-llm.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api as rawApi, login, createUser, toB64, ROOT, ADMIN_PASSWORD } from "./lib/client.mjs";
import { startFakeLlm } from "./lib/fake-llm.mjs";

const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const KEY = "sk-test-release-notes-0000";
const MODEL_NOTES = "Adds a merge step for PDF files.";
const skillMd = (name, extra = "") =>
  `---\nname: ${name}\ndescription: Skill ${name} for release notes. Use when the user asks for ${name}.\n---\n\n# ${name}\n\nBody of ${name}.\n${extra}`;
const files = (name, extra) => [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(skillMd(name, extra)).toString("base64") }];

let srv;
let fake;
let admin;
let alice;
let bob;
let token;
let work;
const api = (method, path, body, who) => rawApi(srv.base, method, path, body, who ? { cookie: who.cookie } : {});
const publish = (name, version, extra, more = {}, who = alice) => api("POST", "/api/v1/artifacts", { type: "skill", version, files: files(name, extra), ...more }, who);
const check = (name, version, extra, more = {}, who = alice) => api("POST", "/api/v1/artifacts/validate", { type: "skill", version, files: files(name, extra), ...more }, who);
const version = async (name, v) => (await api("GET", `/api/v1/artifacts/skill/${name}/versions/${v}`, undefined, alice)).data;

async function waitFor(fn, ms = 30_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last.ok) return last.value;
    await new Promise((r) => setTimeout(r, 300));
  }
  return last?.value;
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

before(async () => {
  fake = await startFakeLlm({ reply: MODEL_NOTES });
  work = mkdtempSync(join(tmpdir(), "skillforge-notes-work-"));
  srv = await startServer({ SKILLFORGE_LLM_API_KEY: KEY, SKILLFORGE_LLM_KEY_ORIGINS: fake.origin }, { prefix: "skillforge-notes-", dataDir: mkdtempSync(join(tmpdir(), "skillforge-notes-data-")) });
  assert.ok(srv.up, srv.stderr);
  admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  await createUser(srv.base, admin.cookie, { username: "alice", password: "alice-pw-123", role: "contributor" });
  await createUser(srv.base, admin.cookie, { username: "bob", password: "bob-pw-123", role: "viewer" });
  alice = await login(srv.base, "alice", "alice-pw-123");
  bob = await login(srv.base, "bob", "bob-pw-123");
  token = (await api("POST", "/api/v1/me/tokens", { name: "cli" }, alice)).data.token;
});

after(async () => {
  if (srv?.up) await srv.stop();
  await fake?.stop();
  if (srv?.dataDir) rmSync(srv.dataDir, { recursive: true, force: true });
  if (work) rmSync(work, { recursive: true, force: true });
});

test("without a model: the next version needs notes of 10–2000 characters; the first does not", async () => {
  const first = await publish("pdf-tools", "0.1.0");
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.equal(first.data.version.changelog_source ?? null, null);

  // The dry run does not refuse for notes: it says whether the next version needs them (the publish form asks for the
  // field only then). A first version needs none.
  const dry = await check("pdf-tools", "0.2.0", "\nTwo.\n");
  assert.equal(dry.status, 200, JSON.stringify(dry.data));
  assert.deepEqual(dry.data.release_notes, { required: true, by_model: false });
  assert.equal((await check("pdf-tools", "0.2.0", "\nTwo.\n", { changelog: "fix" })).status, 200, "the dry run refused short notes");
  const dryFirst = await check("brand-new", "0.1.0");
  assert.equal(dryFirst.status, 200, JSON.stringify(dryFirst.data));
  assert.deepEqual(dryFirst.data.release_notes, { required: false, by_model: false });

  const none = await publish("pdf-tools", "0.2.0", "\nTwo.\n");
  assert.equal(none.status, 422, JSON.stringify(none.data));
  assert.equal(none.data.error, "release_notes_required");
  assert.equal((await api("GET", "/api/v1/artifacts/skill/pdf-tools/versions/0.2.0", undefined, alice)).status, 404, "a refused version exists");
  assert.equal((await publish("pdf-tools", "0.2.0", "\nTwo.\n", { changelog: "   " })).data.error, "release_notes_required");

  const short = await publish("pdf-tools", "0.2.0", "\nTwo.\n", { changelog: "fix" });
  assert.equal(short.status, 422);
  assert.equal(short.data.error, "release_notes_invalid");
  const long = await publish("pdf-tools", "0.2.0", "\nTwo.\n", { changelog: "x".repeat(2001) });
  assert.equal(long.data.error, "release_notes_invalid");

  // Second-model review: the 10–2000 rule is for next versions; a first version keeps accepting short notes as before.
  const shortFirst = await publish("short-first", "0.1.0", undefined, { changelog: "v1" });
  assert.equal(shortFirst.status, 201, JSON.stringify(shortFirst.data));

  const ok = await publish("pdf-tools", "0.2.0", "\nTwo.\n", { changelog: "Adds a second section about forms." });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  assert.equal(ok.data.version.changelog_source, "author");
  assert.equal(ok.data.version.changelog, "Adds a second section about forms.");
});

test("without a model: an import writes its own notes, marked auto", async () => {
  const bundle = toB64([{ path: "bundle/pdf-tools/SKILL.md", content: Buffer.from(skillMd("pdf-tools", "\nImported change.\n")) }]);
  const preview = await api("POST", "/api/v1/imports/preview", { source: { kind: "files", files: bundle } }, alice);
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  const run = await api("POST", "/api/v1/imports/run", { import_id: preview.data.import_id, selected: ["skill/pdf-tools"] }, alice);
  assert.equal(run.status, 200, JSON.stringify(run.data));
  assert.equal(run.data.results[0].status, "created", JSON.stringify(run.data.results[0]));
  const v = await version("pdf-tools", run.data.results[0].version);
  assert.equal(v.changelog_source, "auto", JSON.stringify(v));
  assert.match(v.changelog, /^Imported from/);
});

test("the owner replaces the notes; a viewer cannot; the CLI prints the notes and the server's refusal", async () => {
  const path = "/api/v1/artifacts/skill/pdf-tools/versions/0.2.0/notes";
  assert.equal((await api("PATCH", path, { changelog: "Viewer tries to edit the notes." }, bob)).status, 403);
  assert.equal((await api("PATCH", path, { changelog: "Viewer tries to edit the notes." })).status, 401);
  assert.equal((await api("PATCH", path, { changelog: "tiny" }, alice)).status, 422);
  const r = await api("PATCH", path, { changelog: "Adds a second section about PDF forms." }, alice);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await version("pdf-tools", "0.2.0")).changelog, "Adds a second section about PDF forms.");

  await publish("cli-notes", "0.1.0");
  const info = await cli(["info", "skill/pdf-tools"]);
  assert.equal(info.code, 0, info.err);
  assert.match(info.out, /notes \((author|auto)\):/);

  const dir = mkdtempSync(join(work, "pub-"));
  const { writeFileSync, mkdirSync } = await import("node:fs");
  mkdirSync(join(dir, "cli-notes"), { recursive: true });
  writeFileSync(join(dir, "cli-notes", "SKILL.md"), skillMd("cli-notes", "\nSecond.\n"));
  const refused = await cli(["publish", join(dir, "cli-notes"), "--version", "0.2.0"]);
  assert.equal(refused.code, 1, refused.out + refused.err);
  assert.match(refused.err + refused.out, /release_notes_required/);
  assert.match(refused.err + refused.out, /--changelog/);
});

test("with the model task active: no notes → pending, then the model writes them with a mark; the diff goes to the model", async () => {
  const set = await api("PUT", "/api/v1/admin/llm", { base_url: fake.url, model: "notes-model-1", validation_enabled: true }, admin);
  assert.equal(set.status, 200, JSON.stringify(set.data));
  // A contributor (not an admin) learns from the dry run that the model will write the notes.
  const dry = await check("pdf-tools", "0.4.0", "\nMERGE-LINE-7731 merge two PDF files.\n");
  assert.equal(dry.status, 200, JSON.stringify(dry.data));
  assert.deepEqual(dry.data.release_notes, { required: false, by_model: true });
  const r = await publish("pdf-tools", "0.4.0", "\nMERGE-LINE-7731 merge two PDF files.\n");
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.version.changelog_source, "pending");
  const v = await waitFor(async () => {
    const x = await version("pdf-tools", "0.4.0");
    return { ok: x.changelog_source === "model", value: x };
  });
  assert.equal(v.changelog_source, "model", JSON.stringify(v));
  assert.equal(v.changelog, MODEL_NOTES);
  assert.equal(v.changelog_model, "notes-model-1");
  const asked = fake.requests.filter((q) => q.path.endsWith("/chat/completions")).map((q) => JSON.stringify(q.body));
  assert.ok(asked.some((b) => b.includes("MERGE-LINE-7731")), "the model was not given the file diff");
});

test("an old version without notes gets model notes in the background", async () => {
  // Simulate a version published before this change: no notes, no source (the server is stopped while the row changes).
  await publish("old-skill", "0.1.0");
  assert.equal((await publish("old-skill", "0.1.1", "\nOld change.\n", { changelog: "Old change written by the author." })).status, 201);
  await srv.stop();
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(srv.dataDir, "skillforge.db"));
  db.prepare(
    "UPDATE artifact_versions SET changelog = NULL, changelog_source = NULL WHERE version = '0.1.1' AND artifact_id = (SELECT id FROM artifacts WHERE name = 'old-skill')",
  ).run();
  db.close();
  srv = await startServer({ SKILLFORGE_LLM_API_KEY: KEY, SKILLFORGE_LLM_KEY_ORIGINS: fake.origin }, { dataDir: srv.dataDir });
  assert.ok(srv.up, srv.stderr);
  alice = await login(srv.base, "alice", "alice-pw-123");
  const v = await waitFor(async () => {
    const x = await version("old-skill", "0.1.1");
    return { ok: x.changelog_source === "model", value: x };
  });
  assert.equal(v.changelog_source, "model", JSON.stringify(v));
  assert.equal(v.changelog, MODEL_NOTES);
  assert.equal((await version("old-skill", "0.1.0")).changelog_source ?? null, null, "the first version got notes");
});
