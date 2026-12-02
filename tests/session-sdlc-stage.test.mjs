// sdlc-stage-preload: `sessions import` sees the skills an sdlc stage command printed into itself
// (`## Skills of this stage (<stage>)`, sdlc 0.34.1 B319) and sends one `preloaded` fact per printed skill.
// The block text is tests/fixtures/sessions/sdlc-stage/stage-block.txt, built with sdlc 0.34.1's own
// stageInjection/stageSection; the Claude Code lines follow a Claude Code 2.1.316 log of an expanded command
// (`type: "user"`, `isMeta: true`, one text block), the OpenCode messages an OpenCode 1.18.34 export.
// Negative cases: the same text from the model, from a tool, not at the start, or cut short gives no fact; a skill
// heading inside another skill's text is not a stage skill; Missing and past-the-cap skills give no fact.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api as rawApi, login, createUser, ROOT, ADMIN_PASSWORD } from "./lib/client.mjs";

const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const BLOCK = readFileSync(join(ROOT, "tests", "fixtures", "sessions", "sdlc-stage", "stage-block.txt"), "utf8");
const END_LINE = "If the output above is missing, run `npx --no-install sdlc team skills --stage build`.\n";
const SKILL_TEXT = "Extract text with the bundled script";
const SKILLS = ["pdf-tools", "review-kit", "absent-skill", "big-skill", "other-skill"];
let srv;
let base;
let alice;
let token;
let work;
const api = (method, path, body, who) => rawApi(base, method, path, body, who ? { cookie: who.cookie } : {});
const metrics = async (name) => (await api("GET", `/api/v1/artifacts/skill/${name}/metrics`)).data;
const key = (sid) => createHash("sha256").update(sid).digest("hex").slice(0, 32);
const skillMd = (name) => `---\nname: ${name}\ndescription: Skill ${name} for sdlc stage preloads. Use when the user asks for ${name}.\n---\n\n# ${name}\n\nBody.\n`;

// --- Claude Code lines (shape of Claude Code 2.1.316) ----------------------
const at = (min) => new Date(Date.parse("2026-11-27T10:00:00.000Z") + min * 60000).toISOString();
const line = (sid, min, rec) => JSON.stringify({ parentUuid: null, isSidechain: false, userType: "external", cwd: "C:\\work\\calc", sessionId: sid, version: "2.1.316", timestamp: at(min), ...rec }) + "\n";
const command = (sid, min) =>
  line(sid, min, { type: "user", message: { role: "user", content: "<command-message>sdlc:build</command-message>\n<command-name>/sdlc:build</command-name>\n<command-args></command-args>" } });
const expanded = (sid, min, text = BLOCK, over = {}) => line(sid, min, { type: "user", isMeta: true, message: { role: "user", content: [{ type: "text", text }] }, ...over });
const reply = (sid, min, content, model = "claude-opus-5-5") => line(sid, min, { type: "assistant", message: { role: "assistant", model, content } });
const say = (sid, min, text) => reply(sid, min, [{ type: "text", text }]);
const call = (sid, min, skill) => reply(sid, min, [{ type: "tool_use", id: `sk-${min}`, name: "Skill", input: { skill } }]);
const bash = (sid, min, cmd) => reply(sid, min, [{ type: "tool_use", id: `b-${min}`, name: "Bash", input: { command: cmd } }]);
const result = (sid, min, id, content) => line(sid, min, { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] } });
const ccSession = (root, sid, body) => {
  mkdirSync(join(root, "-work-calc"), { recursive: true });
  writeFileSync(join(root, "-work-calc", `${sid}.jsonl`), body);
};

// --- OpenCode export (shape of OpenCode 1.18.34) ---------------------------
const T0 = Date.parse("2026-11-27T11:00:00.000Z");
let n = 0;
const ocText = (sid, text) => ({ type: "text", text, id: `prt_${++n}`, sessionID: sid, messageID: `msg_${n}` });
const ocTool = (sid, min, tool, state) => ({ type: "tool", tool, callID: `call-${++n}`, id: `prt_${n}`, sessionID: sid, messageID: `msg_${n}`, state: { ...state, time: { start: T0 + min * 60000, end: T0 + min * 60000 + 100 } } });
const ocSkill = (sid, min, name) => ocTool(sid, min, "skill", { status: "completed", input: { name }, output: `<skill_content name="${name}">` });
const ocBash = (sid, min, command, exit, output = "") => ocTool(sid, min, "bash", { status: "completed", input: { command }, metadata: { exit, output }, output });
const ocUser = (sid, min, parts) => ({ info: { id: `msg_u${++n}`, sessionID: sid, role: "user", agent: "build", time: { created: T0 + min * 60000 }, model: { providerID: "opencode", modelID: "deepseek-v4.1-flash-free" } }, parts });
const ocAssistant = (sid, min, parts) => ({ info: { id: `msg_a${++n}`, sessionID: sid, role: "assistant", modelID: "deepseek-v4.1-flash-free", providerID: "opencode", time: { created: T0 + min * 60000 } }, parts });
const ocExport = (root, sid, messages) => {
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, `${sid}.json`), JSON.stringify({ info: { id: sid, directory: "C:\\work\\calc", version: "1.18.34", time: { created: T0 } }, messages }));
};

function importFrom(root, ...extra) {
  return new Promise((res) => {
    const child = spawn(process.execPath, [CLI, "sessions", "import", "--root", root, "--json", ...extra], {
      cwd: work,
      env: { ...process.env, SKILLFORGE_CONFIG: join(work, "config.json"), NO_COLOR: "1", SKILLFORGE_URL: base, SKILLFORGE_TOKEN: token },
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
const newRoot = (name) => {
  const root = join(work, name);
  mkdirSync(root, { recursive: true });
  return root;
};
const bySkill = (facts) => {
  const out = {};
  for (const f of facts) (out[f.skill] ??= []).push(f);
  return out;
};

before(async () => {
  srv = await startServer({}, { prefix: "skillforge-sdlc-stage-" });
  assert.ok(srv.up, srv.stderr);
  base = srv.base;
  const admin = await login(base, "admin", ADMIN_PASSWORD);
  await createUser(base, admin.cookie, { username: "alice", password: "alice-pw-123", role: "contributor" });
  alice = await login(base, "alice", "alice-pw-123");
  token = (await api("POST", "/api/v1/me/tokens", { name: "cli" }, alice)).data.token;
  for (const name of SKILLS) {
    const r = await api("POST", "/api/v1/artifacts", { type: "skill", files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(skillMd(name)).toString("base64") }] }, alice);
    assert.equal(r.status, 201, JSON.stringify(r.data));
  }
  work = mkdtempSync(join(tmpdir(), "skillforge-sdlc-stage-work-"));
});

after(async () => {
  if (srv?.up) await srv.stop();
  if (work) rmSync(work, { recursive: true, force: true });
});

test("Claude Code: the printed stage skills are preloaded facts with the session's model and check; a called one is one invoked fact", async () => {
  const root = newRoot("cc");
  ccSession(
    root,
    "cc-stage",
    command("cc-stage", 0) + expanded("cc-stage", 0) + say("cc-stage", 1, "Following the stage skills.") + call("cc-stage", 2, "review-kit") + bash("cc-stage", 3, "npm test") + result("cc-stage", 4, "b-3", "ok"),
  );
  const dry = await importFrom(root, "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  const facts = bySkill(dry.json.facts);
  assert.deepEqual(Object.keys(facts).sort(), ["pdf-tools", "review-kit"], JSON.stringify(dry.json.facts));
  assert.equal(facts["pdf-tools"].length, 1);
  assert.equal(facts["pdf-tools"][0].basis, "preloaded");
  assert.equal(facts["pdf-tools"][0].verification, "pass");
  assert.equal(facts["pdf-tools"][0].model, "claude-opus-5-5");
  assert.equal(facts["pdf-tools"][0].session_key, key("cc-stage"));
  assert.equal(facts["pdf-tools"][0].used_at, at(0));
  assert.equal(facts["review-kit"].length, 1, "a call and the stage text are one fact");
  assert.equal(facts["review-kit"][0].basis, undefined);
  assert.ok(!dry.stdout.includes(SKILL_TEXT), "the skill text never leaves the machine");
});

test("OpenCode: the printed stage skills are preloaded facts with info.model.modelID and the check after the block", async () => {
  const root = newRoot("oc");
  const sid = "ses_stage_build";
  ocExport(root, sid, [ocUser(sid, 0, [ocText(sid, BLOCK)]), ocAssistant(sid, 1, [ocText(sid, "Following the stage skills."), ocSkill(sid, 2, "review-kit"), ocBash(sid, 3, "npm test", 0)])]);
  const dry = await importFrom(root, "--harness", "opencode", "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  const facts = bySkill(dry.json.facts);
  assert.deepEqual(Object.keys(facts).sort(), ["pdf-tools", "review-kit"], JSON.stringify(dry.json.facts));
  assert.equal(facts["pdf-tools"].length, 1);
  assert.equal(facts["pdf-tools"][0].basis, "preloaded");
  assert.equal(facts["pdf-tools"][0].verification, "pass");
  assert.equal(facts["pdf-tools"][0].model, "deepseek-v4.1-flash-free");
  assert.equal(facts["pdf-tools"][0].session_key, key(sid));
  assert.equal(facts["pdf-tools"][0].used_at, new Date(T0).toISOString());
  assert.equal(facts["review-kit"].length, 1, "a call and the stage text are one fact");
  assert.equal(facts["review-kit"][0].basis, undefined);
  assert.ok(!dry.stdout.includes(SKILL_TEXT), "the skill text never leaves the machine");
});

test("negative cases: the block from the model, from a tool, not at the start, without isMeta or cut short gives no fact", async () => {
  const cut = BLOCK.replace(END_LINE, "");
  assert.notEqual(cut, BLOCK);
  const cc = newRoot("cc-neg");
  ccSession(cc, "n-model", say("n-model", 0, BLOCK));
  ccSession(cc, "n-cat", bash("n-cat", 0, "cat .claude/commands/sdlc/build.md") + result("n-cat", 1, "b-0", BLOCK));
  ccSession(cc, "n-plain", expanded("n-plain", 0, BLOCK, { isMeta: undefined }));
  ccSession(cc, "n-later", expanded("n-later", 0, `Before the command.\n\n${BLOCK}`));
  ccSession(cc, "n-cut", expanded("n-cut", 0, cut));
  const dryCc = await importFrom(cc, "--dry-run");
  assert.equal(dryCc.code, 0, dryCc.stderr);
  assert.deepEqual(dryCc.json.facts, []);

  const oc = newRoot("oc-neg");
  ocExport(oc, "ses_n_model", [ocUser("ses_n_model", 0, [ocText("ses_n_model", "go")]), ocAssistant("ses_n_model", 1, [ocText("ses_n_model", BLOCK)])]);
  ocExport(oc, "ses_n_tool", [ocUser("ses_n_tool", 0, [ocText("ses_n_tool", "show the command")]), ocAssistant("ses_n_tool", 1, [ocBash("ses_n_tool", 1, "cat .opencode/commands/sdlc-build.md", 0, BLOCK)])]);
  ocExport(oc, "ses_n_later", [ocUser("ses_n_later", 0, [ocText("ses_n_later", `Before the command.\n\n${BLOCK}`)])]);
  ocExport(oc, "ses_n_cut", [ocUser("ses_n_cut", 0, [ocText("ses_n_cut", cut)])]);
  const dryOc = await importFrom(oc, "--harness", "opencode", "--dry-run");
  assert.equal(dryOc.code, 0, dryOc.stderr);
  assert.deepEqual(dryOc.json.facts, []);
});

test("review of sdlc-stage-preload: a block with CRLF line ends and leading blank lines is the same stage command", async () => {
  const crlf = `\r\n\r\n${BLOCK.replace(/\n/g, "\r\n")}`;
  const cc = newRoot("cc-crlf");
  ccSession(cc, "cc-crlf", expanded("cc-crlf", 0, crlf) + say("cc-crlf", 1, "ok"));
  const oc = newRoot("oc-crlf");
  ocExport(oc, "ses_crlf", [ocUser("ses_crlf", 0, [ocText("ses_crlf", crlf)])]);
  for (const dry of [await importFrom(cc, "--dry-run"), await importFrom(oc, "--harness", "opencode", "--dry-run")]) {
    assert.equal(dry.code, 0, dry.stderr);
    assert.deepEqual(dry.json.facts.map((f) => `${f.skill} ${f.basis}`).sort(), ["pdf-tools preloaded", "review-kit preloaded"], JSON.stringify(dry.json.facts));
  }
});

test("a stage command run twice in one session is one fact; re-import is duplicates; --no-model sends no model", async () => {
  const root = newRoot("cc-twice");
  ccSession(root, "cc-twice", command("cc-twice", 0) + expanded("cc-twice", 0) + say("cc-twice", 1, "ok") + command("cc-twice", 5) + expanded("cc-twice", 5) + say("cc-twice", 6, "ok"));
  const dry = await importFrom(root, "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  const facts = bySkill(dry.json.facts);
  assert.deepEqual(Object.keys(facts).sort(), ["pdf-tools", "review-kit"], JSON.stringify(dry.json.facts));
  assert.equal(facts["pdf-tools"].length, 1);
  assert.equal(facts["pdf-tools"][0].used_at, at(0));

  const first = await importFrom(root);
  assert.equal(first.code, 0, first.stderr);
  assert.equal(first.json.uploaded.accepted, 2, JSON.stringify(first.json));
  const second = await importFrom(root);
  assert.equal(second.json.uploaded.accepted, 0);
  assert.equal(second.json.uploaded.duplicates, 2);
  const m = await metrics("pdf-tools");
  assert.equal(m.sessions_count, 1);
  assert.equal(m.preloaded_sessions_count, 1);
  for (const name of ["absent-skill", "big-skill", "other-skill"]) assert.equal((await metrics(name)).sessions_count, 0, name);

  const noModel = await importFrom(root, "--dry-run", "--no-model");
  assert.equal(noModel.json.facts.length, 2);
  for (const f of noModel.json.facts) assert.equal(f.model, undefined);
});
