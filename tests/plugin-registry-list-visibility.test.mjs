// fix-plugin-registry-list-visibility: ctx.registry.listArtifacts lists as an anonymous viewer, so the
// sdlc-registry lists never showed team artifacts, even to the team. The oracle is the visibility rule of the registry
// (visibility/index.ts canView: team → admin, reviewer+, owner, maintainer, member of owner_team), not the plugin.
// Negative cases: a token outside the team sees no team artifact in a list or by name; without includeTeam the plugin
// list stays as it was (an unguarded plugin route must not start showing team names); a purged artifact is never listed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api, login, createUser, ROOT, ADMIN_PASSWORD } from "./lib/client.mjs";

let srv;
let work;
const who = {};
const tokens = {};
const env = () => ({
  SKILLFORGE_PLUGINS_DIR: join(work, "plugins"),
  SKILLFORGE_BUNDLED_PLUGINS_DIR: join(ROOT, "plugins"),
});
const call = (method, path, body, user = who.admin) => api(srv.base, method, path, body, { cookie: user.cookie });
const b64 = (s) => Buffer.from(s).toString("base64");

const SKILL = (name) => `---\nname: ${name}\ndescription: A skill of the visibility test. Use when testing.\n---\n\n# ${name}\n`;
const ROLE = (name) => `---\nname: ${name}\ndescription: A team role.\ntitle: Team role\nstages: [design]\ntags: [sdlc-role]\n---\nWork.\n`;
const RULE = (name) => `---\nname: ${name}\ndescription: A team rule.\ntags: [testing]\n---\nTest first.\n`;
const TEAM = { visibility: "team", owner_team: "core" };

async function publish(type, path, text, extra = {}) {
  const r = await call("POST", "/api/v1/artifacts", { type, files: [{ path, content_base64: b64(text) }], ...extra }, who.alice);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const name = r.data.artifact.name;
  assert.equal((await call("POST", `/api/v1/artifacts/${type}/${name}/transitions`, { to: "active", reason: "fixture" })).status, 200);
  return name;
}

async function rpc(token, method, params) {
  const r = await fetch(`${srv.base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return r.json();
}
const tool = async (name, args, token) => {
  const r = await rpc(token, "tools/call", { name, arguments: args });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return r.result;
};
const ids = async (name, key, token) => (await tool(name, {}, token)).structuredContent[key].map((x) => x.id);

async function boot() {
  srv = await startServer(env(), { dataDir: join(work, "data") });
  assert.ok(srv.up, srv.stderr);
  who.admin = await login(srv.base, "admin", ADMIN_PASSWORD);
}

before(async () => {
  work = mkdtempSync(join(tmpdir(), "skillforge-list-vis-"));
  // Only the fixture of this test: tests/fixtures/plugins/ is shared with other tests.
  cpSync(join(ROOT, "tests", "fixtures", "plugins", "hello"), join(work, "plugins", "hello"), { recursive: true });
  mkdirSync(join(work, "data"), { recursive: true });
  await boot();
  assert.equal((await call("PATCH", "/api/v1/admin/plugins/sdlc-registry", { enabled: true })).status, 200);
  await srv.stop();
  await boot();
  for (const [u, role] of [["alice", "contributor"], ["mike", "contributor"], ["bob", "viewer"]]) {
    await createUser(srv.base, who.admin.cookie, { username: u, password: `${u}-pw-123`, role });
    who[u] = await login(srv.base, u, `${u}-pw-123`);
  }
  assert.equal((await call("POST", "/api/v1/teams", { name: "core", lead: "alice" })).status, 201);
  assert.equal((await call("POST", "/api/v1/teams/core/members", { username: "mike" }, who.alice)).status, 201);
  for (const u of ["mike", "bob"]) {
    const r = await call("POST", "/api/v1/me/tokens", { name: `sdlc-${u}`, mcp: true }, who[u]);
    assert.equal(r.status, 201, JSON.stringify(r.data));
    tokens[u] = r.data.token;
  }
  await publish("skill", "open-one/SKILL.md", SKILL("open-one"));
  await publish("skill", "team-one/SKILL.md", SKILL("team-one"), TEAM);
  await publish("skill", "gone/SKILL.md", SKILL("gone"));
  const p = await call("POST", "/api/v1/artifacts/skill/gone/purge", { confirm: "skill/gone", reason: "visibility test" });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  await publish("agent", "agents/team-role.md", ROLE("team-role"), TEAM);
  await publish("rule", "rules/team-rule.md", RULE("team-rule"), TEAM);
});

after(async () => {
  if (srv?.up) await srv.stop();
  if (work) rmSync(work, { recursive: true, force: true });
});

test("plugin list without includeTeam: as for an anonymous viewer — no team artifact, no purged one", async () => {
  const r = await call("GET", "/api/v1/ext/hello/active", undefined, who.bob);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.names.includes("skill/open-one"), r.data.names.join(", "));
  assert.ok(!r.data.names.includes("skill/team-one"), "a team artifact in the default plugin list");
  assert.ok(!r.data.names.includes("skill/gone"), "a purged artifact in the plugin list");
});

test("plugin list with includeTeam: team artifacts too, still no purged one", async () => {
  const r = await call("GET", "/api/v1/ext/hello/active-all", undefined, who.bob);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  for (const name of ["skill/open-one", "skill/team-one", "agent/team-role", "rule/team-rule"]) {
    assert.ok(r.data.names.includes(name), `${name} missing: ${r.data.names.join(", ")}`);
  }
  assert.ok(!r.data.names.includes("skill/gone"), "a purged artifact in the plugin list");
});

test("sdlc lists: a member of the owning team sees the team role, skill and rule; get_* gives them", async () => {
  assert.ok((await ids("list_roles", "roles", tokens.mike)).includes("team-role"), "team role missing for a member");
  const skills = await ids("list_skills", "skills", tokens.mike);
  assert.ok(skills.includes("team-one") && skills.includes("open-one"), skills.join(", "));
  assert.ok(!skills.includes("gone"), "a purged skill in list_skills");
  assert.ok((await ids("list_rules", "rules", tokens.mike)).includes("team-rule"), "team rule missing for a member");
  for (const [name, id] of [["get_role", "team-role"], ["get_skill", "team-one"], ["get_rule", "team-rule"]]) {
    const r = await tool(name, { id }, tokens.mike);
    assert.notEqual(r.isError, true, `${name} ${id}: ${JSON.stringify(r)}`);
  }
});

test("sdlc lists: a token outside the team sees no team artifact, in a list or by name", async () => {
  assert.ok(!(await ids("list_roles", "roles", tokens.bob)).includes("team-role"));
  const skills = await ids("list_skills", "skills", tokens.bob);
  assert.ok(skills.includes("open-one") && !skills.includes("team-one"), skills.join(", "));
  assert.ok(!(await ids("list_rules", "rules", tokens.bob)).includes("team-rule"));
  for (const [name, id] of [["get_role", "team-role"], ["get_skill", "team-one"], ["get_rule", "team-rule"]]) {
    assert.equal((await tool(name, { id }, tokens.bob)).isError, true, `${name} ${id} for a token outside the team`);
  }
});
