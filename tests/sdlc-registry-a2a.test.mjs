// sdlc-registry-a2a-agents: the built-in sdlc-registry plugin lists A2A agents for sdlc (sdlc E30, item B361) with the
// digest of the stored Agent Card and the verdict of the current A2A policy, so sdlc can compare that digest with the
// card it fetches itself. The expected digest is computed here from the card file as the REST API serves it, not by
// the plugin. Negative cases: a policy that no longer allows the origin, an A2A agent the token cannot see, a
// candidate, an unknown name, and no authorization values in any answer.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api as rawApi, login, createUser, ROOT, ADMIN_PASSWORD } from "./lib/client.mjs";

const CARD_TEXT = readFileSync(join(ROOT, "tests", "fixtures", "a2a-agents", "reckon-card.json"), "utf8");

let srv;
let dataDir;
let agentServer;
let port;
const who = {};
const tokens = {};
const env = () => ({
  SKILLFORGE_PLUGINS_DIR: join(dataDir, "no-plugins"),
  SKILLFORGE_BUNDLED_PLUGINS_DIR: join(ROOT, "plugins"),
});
const origin = () => `http://127.0.0.1:${port}`;
const cardUrl = () => `${origin()}/.well-known/agent-card.json`;
let served = "";
const card = (name) => {
  const text = CARD_TEXT.replaceAll("127.0.0.1:7710", `127.0.0.1:${port}`);
  return `${JSON.stringify({ ...JSON.parse(text), name }, null, 2)}\n`;
};
const api = (method, path, body, user = who.admin) => rawApi(srv.base, method, path, body, user ? { cookie: user.cookie } : {});
const setPolicy = (card_origins) => api("PUT", "/api/v1/admin/a2a-policy", { card_origins });

async function rpc(token, method, params) {
  const r = await fetch(`${srv.base}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return r.json();
}
const tool = async (name, args, token) => {
  const r = await rpc(token, "tools/call", { name, arguments: args });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return r.result;
};

/** Registers an A2A agent from the test agent's card; `active` moves it out of candidate. */
async function register(name, extra = {}, active = true) {
  served = card(name);
  const r = await api("POST", "/api/v1/a2a-agents", { name, card_url: cardUrl(), ...extra }, who.alice);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  if (active) {
    const t = await api("POST", `/api/v1/artifacts/a2a-agent/${name}/transitions`, { to: "active", reason: "fixture" });
    assert.equal(t.status, 200, JSON.stringify(t.data));
  }
  return r.data.version.version;
}

async function cardBytes(name, version) {
  const r = await fetch(`${srv.base}/api/v1/artifacts/a2a-agent/${name}/versions/${version}/files/a2a/${name}/agent-card.json`, {
    headers: { cookie: who.admin.cookie },
  });
  assert.equal(r.status, 200);
  return Buffer.from(await r.arrayBuffer());
}

async function token(user) {
  const r = await api("POST", "/api/v1/me/tokens", { name: `sdlc-${user}`, mcp: true }, who[user]);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.token;
}

before(async () => {
  agentServer = createServer((_req, res) => res.writeHead(200, { "content-type": "application/json" }).end(served));
  await new Promise((r) => agentServer.listen(0, "127.0.0.1", r));
  port = agentServer.address().port;
  dataDir = mkdtempSync(join(tmpdir(), "skillforge-sdlc-a2a-"));
  srv = await startServer(env(), { dataDir });
  assert.ok(srv.up, srv.stderr);
  who.admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  assert.equal((await api("PATCH", "/api/v1/admin/plugins/sdlc-registry", { enabled: true })).status, 200);
  await srv.stop();
  srv = await startServer(env(), { dataDir });
  assert.ok(srv.up, srv.stderr);
  who.admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  await createUser(srv.base, who.admin.cookie, { username: "alice", password: "alice-pw-123", role: "contributor" });
  await createUser(srv.base, who.admin.cookie, { username: "vera", password: "vera-pw-123", role: "viewer" });
  who.alice = await login(srv.base, "alice", "alice-pw-123");
  who.vera = await login(srv.base, "vera", "vera-pw-123");
  tokens.alice = await token("alice");
  tokens.vera = await token("vera");
  assert.equal((await setPolicy([origin()])).status, 200);
  assert.equal((await api("POST", "/api/v1/teams", { name: "a2a-team", lead: "alice" })).status, 201);
  who.reckonVersion = await register("reckon");
  await register("hidden", { visibility: "team", owner_team: "a2a-team" });
  await register("fresh", {}, false);
});

after(async () => {
  if (srv?.up) await srv.stop();
  agentServer?.closeAllConnections?.();
  await new Promise((r) => agentServer?.close(r) ?? r());
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

test("an A2A agent with the digest of its card: listed as allowed, digest of the stored bytes, marker", async () => {
  const version = who.reckonVersion;
  const list = (await tool("list_a2a_agents", {}, tokens.vera)).structuredContent;
  assert.deepEqual(list, {
    a2a_agents: [{ id: "reckon", version, agent_version: "3.221.0", card_url: cardUrl(), allowed: true }],
  });
  const got = await tool("get_a2a_agent", { id: "reckon" }, tokens.vera);
  assert.notEqual(got.isError, true, JSON.stringify(got));
  const agent = got.structuredContent;
  const bytes = await cardBytes("reckon", version);
  assert.equal(agent.card_digest, `sha256:${createHash("sha256").update(bytes).digest("hex")}`);
  assert.equal(agent.id, "reckon");
  assert.equal(agent.version, version);
  assert.equal(agent.card_url, cardUrl());
  assert.equal(agent.agent_version, "3.221.0");
  assert.deepEqual(agent.interfaces, [{ url: `${origin()}/a2a/v1`, protocol_binding: "JSONRPC", protocol_version: "1.0" }]);
  assert.deepEqual(agent.skills.map((s) => s.id), ["rescue", "review", "adversarial-review"]);
  assert.deepEqual(agent.security_schemes, [{ id: "bearer", kind: "http-bearer" }]);
  assert.deepEqual(agent.policy, { allowed: true, reasons: [] });
  assert.deepEqual(agent.marker, { key: "skillforge-source", value: `a2a-agent/reckon@${version}` });
  const text = JSON.stringify(got);
  for (const secret of [tokens.vera, tokens.alice, "httpAuthSecurityScheme", "securitySchemes"]) {
    assert.ok(!text.includes(secret), `the answer carries ${secret.slice(0, 12)}`);
  }
});

test("a policy that no longer allows the origin: allowed false with reasons, the digest still given", async () => {
  const before = (await tool("get_a2a_agent", { id: "reckon" }, tokens.vera)).structuredContent.card_digest;
  assert.equal((await setPolicy(["http://172.17.0.1:7710"])).status, 200);
  try {
    const agent = (await tool("get_a2a_agent", { id: "reckon" }, tokens.vera)).structuredContent;
    assert.equal(agent.policy.allowed, false);
    assert.ok(agent.policy.reasons.length > 0, JSON.stringify(agent.policy));
    assert.equal(agent.card_digest, before);
    const list = (await tool("list_a2a_agents", {}, tokens.vera)).structuredContent.a2a_agents;
    assert.deepEqual(list.map((a) => [a.id, a.allowed]), [["reckon", false]]);
  } finally {
    assert.equal((await setPolicy([origin()])).status, 200);
  }
});

test("an A2A agent the token cannot see, a candidate and an unknown name: isError, and not listed", async () => {
  for (const id of ["hidden", "fresh", "nobody"]) {
    const r = await tool("get_a2a_agent", { id }, tokens.vera);
    assert.equal(r.isError, true, `${id}: ${JSON.stringify(r)}`);
    assert.match(JSON.stringify(r.content), new RegExp(id));
  }
  assert.equal((await tool("get_a2a_agent", { id: "Not An Id" }, tokens.vera)).isError, true);
  const listed = (await tool("list_a2a_agents", {}, tokens.vera)).structuredContent.a2a_agents.map((a) => a.id);
  assert.deepEqual(listed, ["reckon"]);
  // The owning team's lead sees the team A2A agent in the list and gets it by name; a candidate stays out of both
  // (fix-plugin-registry-list-visibility).
  const leadList = (await tool("list_a2a_agents", {}, tokens.alice)).structuredContent.a2a_agents.map((a) => a.id);
  assert.deepEqual(leadList, ["hidden", "reckon"], "a member of the owning team sees the team A2A agent; no candidate");
  const lead = await tool("get_a2a_agent", { id: "hidden" }, tokens.alice);
  assert.notEqual(lead.isError, true, JSON.stringify(lead));
  assert.equal(lead.structuredContent.id, "hidden");
  assert.equal((await tool("get_a2a_agent", { id: "fresh" }, tokens.alice)).isError, true, "a candidate stays out");
});
