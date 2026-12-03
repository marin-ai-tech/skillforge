// pack-rules: a method pack holds the team's rules. The pack types are one server list — every
// catalog type except mcp-server — and a type outside it is a problem of the item that names the allowed types, not a
// bare 400. `pack install` installs a rule exactly as `install rule/<name>@<version>` does, and checks every item
// before writing anything: an item the agent cannot take stops the whole install with nothing written.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api, login, createUser, toB64, loadDir, ROOT, ADMIN_PASSWORD, NEXT_NOTES } from "./lib/client.mjs";
import { ARTIFACT_TYPES } from "../packages/core/dist/index.js";

const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const P = "/api/v1/packs";
const ALLOWED = ["skill", "command", "agent", "hook", "plugin", "settings", "rule"];
const RULE_V1 = `---\nname: no-secrets-in-logs\ndescription: Keeps secrets out of logs.\n---\n\nNever write secrets, tokens or passwords to logs.\n`;
const RULE_V2 = RULE_V1.replace("logs.\n", "logs, ever.\n");
const HUMAN = "# Project\n\nWritten by a person.\n";

let srv;
let work;
let admin;
let lena;
let token;
let mcpVersion;

const as = (who) => ({ cookie: who.cookie });
const call = (method, path, body, who = lena) => api(srv.base, method, path, body, as(who));

function cli(args, cwd) {
  return new Promise((resolve) => {
    const home = join(work, "home");
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd,
      env: { ...process.env, SKILLFORGE_CONFIG: join(work, "config.json"), SKILLFORGE_URL: srv.base, SKILLFORGE_TOKEN: token, NO_COLOR: "1", HOME: home, USERPROFILE: home },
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

async function publish(type, version, files, activate = true, changelog) {
  const r = await api(srv.base, "POST", "/api/v1/artifacts", { type, version, files, ...(changelog ? { changelog } : {}) }, as(admin));
  assert.equal(r.status, 201, `${type} ${version}: ${JSON.stringify(r.data)}`);
  const name = r.data.artifact?.name ?? r.data.name;
  if (activate) {
    const t = await api(srv.base, "POST", `/api/v1/artifacts/${type}/${name}/transitions`, { to: "active", reason: "pack-rules test" }, as(admin));
    assert.equal(t.status, 200, `${type}/${name} active: ${JSON.stringify(t.data)}`);
  }
  return r.data;
}

const skillFiles = (name) =>
  toB64([{ path: `${name}/SKILL.md`, content: `---\nname: ${name}\ndescription: Pack rules probe ${name}. Use when testing packs.\n---\n\n# ${name}\n\nSteps.\n` }]);
const ruleFiles = (text) => toB64([{ path: "rules/no-secrets-in-logs.md", content: text }]);
const hookFiles = () =>
  toB64([
    { path: "guard-ok/README.md", content: "# guard-ok\n\nTest hook artifact.\n" },
    { path: "guard-ok/hooks.json", content: JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "node scripts/allow.js", timeout: 10 }] }] } }, null, 2) },
    { path: "guard-ok/scripts/allow.js", content: "process.exit(0)\n" },
  ]);

const item = (type, name, version) => ({ type, name, version });
const pack = (name, version, roles) => ({ name, version, title: name, description: "Team method with rules.", roles });
const DEV = { name: "developer", description: "Builds", items: [item("skill", "plan-it", "0.1.0"), item("rule", "no-secrets-in-logs", "1.0.0")] };

const project = (name, files = {}) => {
  const d = join(work, name);
  mkdirSync(d, { recursive: true });
  for (const [p, text] of Object.entries(files)) writeFileSync(join(d, p), text);
  return d;
};
const lockOf = (dir) => JSON.parse(readFileSync(join(dir, ".skillforge-lock.json"), "utf8"));
const ruleEntry = (dir) => {
  const e = lockOf(dir).artifacts["rule/no-secrets-in-logs"];
  assert.ok(e, `rule in the lock of ${dir}`);
  return { version: e.version, pin: e.pin, digest: e.digest, files: e.files, runtime: e.runtime };
};

before(async () => {
  srv = await startServer({}, { prefix: "skillforge-pack-rules-" });
  assert.ok(srv.up, srv.stderr);
  admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  await createUser(srv.base, admin.cookie, { username: "lena", password: "lena-pw-123456", role: "contributor" });
  lena = await login(srv.base, "lena", "lena-pw-123456");
  work = mkdtempSync(join(tmpdir(), "skillforge-pack-rules-work-"));
  mkdirSync(join(work, "home"), { recursive: true });
  token = (await call("POST", "/api/v1/me/tokens", { name: "pack-rules" })).data.token;

  await publish("skill", "0.1.0", skillFiles("plan-it"));
  await publish("rule", "1.0.0", ruleFiles(RULE_V1));
  await publish("hook", "0.1.0", hookFiles());
  const mcpDir = join(ROOT, "tests", "fixtures", "mcp-servers", "github-tools");
  const mcp = await publish("mcp-server", "1.0.0", toB64(loadDir(mcpDir).map((f) => ({ path: `github-tools/${f.path}`, content: f.content }))), false);
  mcpVersion = mcp.version?.version ?? mcp.artifact?.latest_version ?? "1.0.0";

  for (const [name, roles] of [
    ["team-rules", [DEV]],
    ["team-hooks", [{ name: "tooling", description: "Tools", items: [item("skill", "plan-it", "0.1.0"), item("hook", "guard-ok", "0.1.0")] }]],
    ["team-mixed", [{ name: "all", description: "All", items: [item("skill", "plan-it", "0.1.0"), item("rule", "no-secrets-in-logs", "1.0.0"), item("hook", "guard-ok", "0.1.0")] }]],
  ]) {
    const r = await call("POST", P, pack(name, "1.0.0", roles));
    assert.equal(r.status, 201, `${name}: ${JSON.stringify(r.data)}`);
  }
});

after(async () => {
  if (srv?.up) await srv.stop();
  if (work) rmSync(work, { recursive: true, force: true });
});

test("a rule is a pack item: published, shown in its role", async () => {
  const r = await call("GET", `${P}/team-rules`);
  assert.equal(r.status, 200);
  const dev = r.data.latest.roles.find((x) => x.name === "developer");
  assert.deepEqual(dev.items.map((i) => `${i.type}/${i.name}@${i.version}`), ["skill/plan-it@0.1.0", "rule/no-secrets-in-logs@1.0.0"]);
});

test("a type outside the pack is a problem of the item that names the allowed types; nothing is created", async () => {
  const r = await call("POST", P, pack("team-mcp", "1.0.0", [{ name: "developer", items: [item("mcp-server", "github-tools", mcpVersion), item("skill", "plan-it", "0.1.0")] }]));
  assert.equal(r.status, 422, JSON.stringify(r.data));
  assert.equal(r.data.error, "item_type_not_allowed");
  assert.match(r.data.message, new RegExp(ALLOWED.join(", ")));
  assert.equal(r.data.problems.length, 1, "the skill has no problem");
  assert.deepEqual([r.data.problems[0].role, r.data.problems[0].type, r.data.problems[0].allowed], ["developer", "mcp-server", ALLOWED]);
  assert.equal((await call("GET", `${P}/team-mcp`)).status, 404, "pack not created");

  const shape = await call("POST", P, pack("team-shape", "1.0.0", [{ name: "developer", items: [item("Bad_Type", "plan-it", "0.1.0")] }]));
  assert.equal(shape.status, 400, "a type that is not a word is still a bad body");
});

test("check: every catalog type except mcp-server and a2a-agent passes the type check; widget does not", async () => {
  const ids = ARTIFACT_TYPES.map((t) => t.id);
  assert.ok(ids.includes("rule") && ids.includes("mcp-server") && ids.includes("a2a-agent"), JSON.stringify(ids));
  const items = [...ids, "widget"].map((type) => item(type, `ghost-${type}`, "9.9.9"));
  const r = await call("POST", `${P}/check`, pack("team-types", "1.0.0", [{ name: "all", items }]));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const typeProblems = r.data.problems.filter((p) => p.code === "item_type_not_allowed").map((p) => p.type).sort();
  assert.deepEqual(typeProblems, ["a2a-agent", "mcp-server", "widget"]);
  for (const p of r.data.problems.filter((x) => x.code !== "item_type_not_allowed")) assert.equal(p.code, "unknown_item", JSON.stringify(p));
  assert.equal(r.data.problems.length, ids.length + 1, "one problem per item");
});

test("check: the type problem does not reveal whether the item exists", async () => {
  const r = await call("POST", `${P}/check`, pack("team-ghost", "1.0.0", [{ name: "x", items: [item("mcp-server", "github-tools", mcpVersion), item("mcp-server", "ghost", "1.0.0")] }]));
  assert.equal(r.status, 200);
  const [real, ghost] = r.data.problems;
  assert.deepEqual([real.code, ghost.code], ["item_type_not_allowed", "item_type_not_allowed"]);
  assert.equal(real.message.replace(`github-tools@${mcpVersion}`, "X"), ghost.message.replace("ghost@1.0.0", "X"));
});

test("CLI pack publish --dry-run prints the type problem with the allowed types, exit 1", async () => {
  const p = project("dry-run");
  writeFileSync(join(p, "pack.json"), JSON.stringify(pack("team-dry", "1.0.0", [{ name: "developer", items: [item("mcp-server", "github-tools", mcpVersion)] }])));
  const r = await cli(["pack", "publish", "pack.json", "--dry-run"], p);
  assert.equal(r.code, 1, r.err + r.out);
  assert.match(r.out, new RegExp(`developer mcp-server/github-tools@${mcpVersion.replace(/\./g, "\\.")}: item_type_not_allowed .*${ALLOWED.join(", ")}`));
});

test("pack install for Codex: the rule lands as install rule/...@1.0.0 puts it; the person's text stays; sync keeps 1.0.0", async () => {
  const viaPack = project("codex-pack", { "AGENTS.md": HUMAN });
  const viaInstall = project("codex-install", { "AGENTS.md": HUMAN });
  const a = await cli(["pack", "install", "team-rules", "--role", "developer", "--runtime", "codex"], viaPack);
  assert.equal(a.code, 0, a.err + a.out);
  const b = await cli(["install", "rule/no-secrets-in-logs@1.0.0", "--runtime", "codex"], viaInstall);
  assert.equal(b.code, 0, b.err + b.out);

  const copy = join(".codex", "skillforge", "rules", "no-secrets-in-logs.md");
  assert.equal(readFileSync(join(viaPack, copy), "utf8"), RULE_V1);
  assert.equal(readFileSync(join(viaPack, "AGENTS.md"), "utf8"), readFileSync(join(viaInstall, "AGENTS.md"), "utf8"));
  assert.ok(readFileSync(join(viaPack, "AGENTS.md"), "utf8").startsWith(HUMAN), "the person's text is unchanged");
  assert.match(readFileSync(join(viaPack, "AGENTS.md"), "utf8"), /### no-secrets-in-logs/);
  assert.deepEqual(ruleEntry(join(viaPack, ".codex")), ruleEntry(join(viaInstall, ".codex")));
  assert.equal(ruleEntry(join(viaPack, ".codex")).pin, "1.0.0");

  await publish("rule", "1.1.0", ruleFiles(RULE_V2), false, NEXT_NOTES);
  const s = await cli(["sync", "--runtime", "codex"], viaPack);
  assert.equal(s.code, 0, s.err + s.out);
  assert.equal(ruleEntry(join(viaPack, ".codex")).version, "1.0.0", "sync does not lift a pinned rule");
  assert.equal(readFileSync(join(viaPack, copy), "utf8"), RULE_V1);
});

test("pack install for Claude Code and OpenCode: rule files byte for byte, one instructions line", async () => {
  const p = project("claude-opencode");
  for (const runtime of ["claude-code", "opencode"]) {
    const r = await cli(["pack", "install", "team-rules", "--role", "developer", "--runtime", runtime], p);
    assert.equal(r.code, 0, `${runtime}: ${r.err}${r.out}`);
  }
  assert.equal(readFileSync(join(p, ".claude", "rules", "no-secrets-in-logs.md"), "utf8"), RULE_V1);
  assert.equal(readFileSync(join(p, ".opencode", "rules", "no-secrets-in-logs.md"), "utf8"), RULE_V1);
  assert.deepEqual(JSON.parse(readFileSync(join(p, "opencode.json"), "utf8")).instructions, [".opencode/rules/*.md"]);
});

test("negative: an agent without rules gets nothing — the refusal names the rule, not the skill", async () => {
  const p = project("devin");
  const r = await cli(["pack", "install", "team-rules", "--role", "developer", "--runtime", "devin"], p);
  assert.equal(r.code, 1, r.err + r.out);
  assert.match(r.err, /rule\/no-secrets-in-logs/);
  assert.doesNotMatch(r.err, /skill\/plan-it/);
  assert.match(r.err, /nothing installed/i);
  assert.deepEqual(readdirSync(p), [], "no files, no lock: the skill was not installed either");
});

test("negative: a marketplace item stops the install before any file is written", async () => {
  const p = project("hook");
  const r = await cli(["pack", "install", "team-hooks", "--role", "tooling", "--runtime", "claude-code"], p);
  assert.equal(r.code, 1, r.err + r.out);
  assert.match(r.err, /hook\/guard-ok/);
  assert.match(r.err, /marketplace/);
  assert.ok(!existsSync(join(p, ".claude", "skills", "plan-it")), "the skill was not installed");
  assert.ok(!existsSync(join(p, ".claude", ".skillforge-lock.json")), "no lock");
});

test("negative: every refused item is named in one refusal, with the count; the installable one is not", async () => {
  const p = project("mixed-devin");
  const r = await cli(["pack", "install", "team-mixed", "--role", "all", "--runtime", "devin"], p);
  assert.equal(r.code, 1, r.err + r.out);
  assert.match(r.err, /nothing installed; 2 items cannot be installed for devin \(project\)/);
  assert.match(r.err, /^ {2}rule\/no-secrets-in-logs: /m);
  assert.match(r.err, /^ {2}hook\/guard-ok: /m);
  assert.doesNotMatch(r.err, /skill\/plan-it/);
  assert.deepEqual(readdirSync(p), []);
});
