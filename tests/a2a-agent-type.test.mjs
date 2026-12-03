// a2a-agent-type: an A2A agent in the catalog. The registry itself fetches the agent card (A2A 1.0,
// /.well-known/agent-card.json) from an address the admin's A2A policy allows, checks it and publishes a candidate
// version of `a2a/<name>/A2A.md` + `agent-card.json`; nobody can publish a card of their own. The good card is
// tests/fixtures/a2a-agents/reckon-card.json, built with reckon 3.221.0's own buildAgentCard; the test agent serves it
// on 127.0.0.1 and counts every request. Negative cases: addresses outside the policy (no request at all), redirects,
// size, time, non-JSON, cards that are not A2A 1.0, bypassing the registration, rights, installation.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api as rawApi, login, createUser, toB64, ROOT, ADMIN_PASSWORD, NEXT_NOTES } from "./lib/client.mjs";

const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const CARD_TEXT = readFileSync(join(ROOT, "tests", "fixtures", "a2a-agents", "reckon-card.json"), "utf8");
const POLICY = "/api/v1/admin/a2a-policy";
const REGISTER = "/api/v1/a2a-agents";

let srv;
let base;
let admin;
let alice;
let rita;
let vera;
let token;
let work;

// --- the test agent ------------------------------------------------------------------------------------------------
const agent = { hits: [], mode: "card", text: "" };
let agentServer;
let port;
const origin = () => `http://127.0.0.1:${port}`;
const cardUrl = () => `${origin()}/.well-known/agent-card.json`;
const served = (mutate) => {
  const card = JSON.parse(CARD_TEXT.replaceAll("127.0.0.1:7710", `127.0.0.1:${port}`));
  return `${JSON.stringify(mutate ? mutate(card) : card, null, 2)}\n`;
};
const serve = (mode, text = served()) => {
  agent.mode = mode;
  agent.text = text;
  agent.hits = [];
};
function onRequest(req, res) {
  agent.hits.push({ url: req.url, authorization: req.headers.authorization, cookie: req.headers.cookie });
  if (req.url === "/elsewhere") return res.writeHead(200, { "content-type": "application/json" }).end(agent.text);
  switch (agent.mode) {
    case "redirect":
      return res.writeHead(302, { location: `${origin()}/elsewhere` }).end();
    case "big":
      return res.writeHead(200, { "content-type": "application/json" }).end(`{"pad":"${"x".repeat(300 * 1024)}"}`);
    case "html":
      return res.writeHead(200, { "content-type": "text/html" }).end("<html><body>agent</body></html>");
    case "slow":
      return setTimeout(() => res.writeHead(200, { "content-type": "application/json" }).end(agent.text), 15_000);
    default:
      return res.writeHead(200, { "content-type": "application/json" }).end(agent.text);
  }
}

const api = (method, path, body, who) => rawApi(base, method, path, body, who ? { cookie: who.cookie } : {});
const setPolicy = (card_origins) => api("PUT", POLICY, { card_origins }, admin);
const register = (body, who = alice) => api("POST", REGISTER, { name: "reckon", card_url: cardUrl(), ...body }, who);
const codes = (r) => [...(r.data?.errors ?? []), ...(r.data?.problems ?? [])].map((e) => e.code);
const fileOf = async (name, version, file) => {
  const r = await fetch(`${base}/api/v1/artifacts/a2a-agent/${name}/versions/${version}/files/a2a/${name}/${file}`);
  return { status: r.status, text: r.status === 200 ? await r.text() : "" };
};

function cli(args, cwd = work) {
  return new Promise((res) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd,
      env: { ...process.env, SKILLFORGE_CONFIG: join(work, "config.json"), NO_COLOR: "1", SKILLFORGE_URL: base, SKILLFORGE_TOKEN: token },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => child.kill(), 60_000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      res({ code, stdout, stderr });
    });
  });
}

before(async () => {
  agentServer = createServer(onRequest);
  await new Promise((r) => agentServer.listen(0, "127.0.0.1", r));
  port = agentServer.address().port;
  srv = await startServer({}, { prefix: "skillforge-a2a-" });
  assert.ok(srv.up, `server did not start: ${srv.stderr}`);
  base = srv.base;
  admin = await login(base, "admin", ADMIN_PASSWORD);
  await createUser(base, admin.cookie, { username: "alice", password: "alice-pw-1", role: "contributor" });
  await createUser(base, admin.cookie, { username: "rita", password: "rita-pw-1", role: "reviewer" });
  await createUser(base, admin.cookie, { username: "vera", password: "vera-pw-1", role: "viewer" });
  alice = await login(base, "alice", "alice-pw-1");
  rita = await login(base, "rita", "rita-pw-1");
  vera = await login(base, "vera", "vera-pw-1");
  token = (await api("POST", "/api/v1/me/tokens", { name: "cli" }, alice)).data.token;
  work = mkdtempSync(join(tmpdir(), "skillforge-a2a-work-"));
});

after(async () => {
  if (srv?.up) await srv.stop();
  agentServer?.closeAllConnections?.();
  await new Promise((r) => agentServer?.close(r) ?? r());
  if (work) rmSync(work, { recursive: true, force: true });
});

test("A2A policy: admin only, three kinds of entry, rejections leave it unchanged, the change is in the audit log", async () => {
  assert.equal((await api("GET", POLICY)).status, 401);
  assert.equal((await api("GET", POLICY, undefined, alice)).status, 403);
  assert.equal((await api("PUT", POLICY, { card_origins: [] }, rita)).status, 403);
  const empty = await api("GET", POLICY, undefined, admin);
  assert.equal(empty.status, 200, JSON.stringify(empty.data));
  assert.deepEqual(empty.data.policy, { card_origins: [] });

  // Review: IPv6 forms — fc:1:: is not in fc00::/7, a mapped IPv4 is not an internal literal here.
  for (const bad of ["http://agents.example.com:7710", "http://8.8.8.8:80", "https://a.example/path", "https://u:p@a.example", "http://[fc:1::]:80", "http://[::ffff:127.0.0.1]:7710"]) {
    const r = await setPolicy([bad]);
    assert.equal(r.status, 400, bad);
    assert.equal(r.data.error, "invalid_policy", bad);
  }
  assert.equal((await api("PUT", POLICY, { card_origins: [], extra: 1 }, admin)).status, 400);
  assert.deepEqual((await api("GET", POLICY, undefined, admin)).data.policy.card_origins, []);

  const ok = await setPolicy(["https://agents.example.com", "https://*.corp.example", "http://172.17.0.1:7710", "http://[fd12::1]:7710", "http://[::1]:7710"]);
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.deepEqual(ok.data.policy.card_origins, ["https://agents.example.com", "https://*.corp.example", "http://172.17.0.1:7710", "http://[fd12::1]:7710", "http://[::1]:7710"]);
  const audit = await api("GET", "/api/v1/admin/audit?action=a2a_policy_change", undefined, admin);
  assert.equal(audit.status, 200, JSON.stringify(audit.data));
  assert.ok(audit.data.items.length >= 1, JSON.stringify(audit.data));
});

test("an address outside the policy, an empty policy and an address with userinfo: 422 and not a single request", async () => {
  serve("card");
  await setPolicy([]);
  const none = await register({});
  assert.equal(none.status, 422, JSON.stringify(none.data));
  assert.ok(codes(none).includes("E_A2A_POLICY"), JSON.stringify(none.data));
  await setPolicy(["http://172.17.0.1:7710"]);
  const outside = await register({});
  assert.equal(outside.status, 422, JSON.stringify(outside.data));
  assert.ok(codes(outside).includes("E_A2A_POLICY"), JSON.stringify(outside.data));
  await setPolicy([origin()]);
  const userinfo = await register({ card_url: `http://u:p@127.0.0.1:${port}/.well-known/agent-card.json` });
  assert.equal(userinfo.status, 422, JSON.stringify(userinfo.data));
  assert.ok(codes(userinfo).includes("E_A2A_URL_INVALID"), JSON.stringify(userinfo.data));
  // Review: a look-alike of a wildcard entry is outside it (the match needs the dot before the domain).
  await setPolicy(["https://*.corp.example"]);
  const lookalike = await register({ card_url: "https://evil-corp.example/.well-known/agent-card.json" });
  assert.equal(lookalike.status, 422, JSON.stringify(lookalike.data));
  assert.ok(codes(lookalike).includes("E_A2A_POLICY"), JSON.stringify(lookalike.data));
  assert.deepEqual(agent.hits, [], "the registry asked the agent before checking the address");
  assert.equal((await api("GET", "/api/v1/artifacts/a2a-agent/reckon")).status, 404);
});

test("registration: the registry fetches the card once without credentials and publishes a candidate of two files", async () => {
  await setPolicy([origin()]);
  serve("card");
  const r = await register({});
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.artifact.type, "a2a-agent");
  assert.equal(r.data.artifact.name, "reckon");
  assert.equal(r.data.version.version, "3.221.0");
  assert.equal(agent.hits.length, 1, JSON.stringify(agent.hits));
  assert.equal(agent.hits[0].url, "/.well-known/agent-card.json");
  assert.equal(agent.hits[0].authorization, undefined);
  assert.equal(agent.hits[0].cookie, undefined);

  const detail = await api("GET", "/api/v1/artifacts/a2a-agent/reckon");
  assert.equal(detail.status, 200);
  assert.equal(detail.data.artifact.status, "candidate");
  const card = await fileOf("reckon", "3.221.0", "agent-card.json");
  assert.equal(card.status, 200);
  assert.equal(card.text, agent.text, "the snapshot is the agent's answer byte for byte");
  const md = await fileOf("reckon", "3.221.0", "A2A.md");
  assert.equal(md.status, 200);
  assert.match(md.text, /^---\n[\s\S]*name: reckon[\s\S]*---/);
  assert.ok(md.text.includes(cardUrl()), md.text);
});

test("refusals while fetching: redirect, size, HTML, time; nothing published, the redirect is not followed", async () => {
  await setPolicy([origin()]);
  for (const [mode, status, code] of [
    ["redirect", 502, "a2a_card_unreachable"],
    ["big", 502, "a2a_card_unreachable"],
    ["html", 422, "E_A2A_CARD_INVALID"],
    ["slow", 502, "a2a_card_unreachable"],
  ]) {
    serve(mode);
    const r = await register({ name: `agent-${mode}` });
    assert.equal(r.status, status, `${mode}: ${JSON.stringify(r.data)}`);
    assert.ok(r.data.error === code || codes(r).includes(code), `${mode}: ${JSON.stringify(r.data)}`);
    assert.ok(!JSON.stringify(r.data).includes("<html>"), "the agent's body is not echoed");
    assert.ok(!agent.hits.some((h) => h.url === "/elsewhere"), `${mode}: the redirect was followed`);
    assert.equal((await api("GET", `/api/v1/artifacts/a2a-agent/agent-${mode}`)).status, 404, mode);
  }
});

test("cards that are not A2A 1.0 and addresses that are not allowed inside the card", async () => {
  await setPolicy([origin()]);
  const cases = [
    ["no-skills", (c) => ({ ...c, skills: undefined }), "E_A2A_CARD_INVALID"],
    ["no-capabilities", (c) => ({ ...c, capabilities: undefined }), "E_A2A_CARD_INVALID"],
    ["no-input-modes", (c) => ({ ...c, defaultInputModes: undefined }), "E_A2A_CARD_INVALID"],
    ["skill-no-tags", (c) => ({ ...c, skills: [{ id: "x", name: "X", description: "d" }] }), "E_A2A_CARD_INVALID"],
    ["v03", ({ supportedInterfaces, ...c }) => ({ ...c, url: supportedInterfaces[0].url, protocolVersion: "0.3" }), "E_A2A_CARD_INVALID"],
    ["public-http", (c) => ({ ...c, supportedInterfaces: [{ url: "http://agents.example.com/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" }] }), "E_A2A_URL_INVALID"],
    ["userinfo", (c) => ({ ...c, supportedInterfaces: [{ url: "https://u:p@a.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" }] }), "E_A2A_URL_INVALID"],
    ["query-key", (c) => ({ ...c, supportedInterfaces: [{ url: "https://a.example/a2a?api_key=k123", protocolBinding: "JSONRPC", protocolVersion: "1.0" }] }), "E_A2A_URL_INVALID"],
    ["other-origin", (c) => ({ ...c, supportedInterfaces: [{ url: "https://agents.example.com/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" }] }), "E_A2A_POLICY"],
  ];
  for (const [name, mutate, code] of cases) {
    serve("card", served(mutate));
    const r = await register({ name: `card-${name}`, version: "1.0.0" });
    assert.equal(r.status, 422, `${name}: ${JSON.stringify(r.data)}`);
    assert.ok(codes(r).includes(code), `${name}: ${JSON.stringify(r.data)}`);
    const text = JSON.stringify(r.data);
    for (const value of ["agents.example.com/a2a", "u:p@", "k123"]) assert.ok(!text.includes(value), `${name}: the message names a value`);
    assert.equal((await api("GET", `/api/v1/artifacts/a2a-agent/card-${name}`)).status, 404, name);
  }
});

test("repeat and change: the same card is digest_exists, a changed card needs a new version", async () => {
  await setPolicy([origin()]);
  serve("card");
  const same = await register({ changelog: NEXT_NOTES });
  assert.equal(same.status, 409, JSON.stringify(same.data));
  assert.equal(same.data.error, "digest_exists");
  const changed = served((c) => ({ ...c, skills: [...c.skills, { id: "explain", name: "Explain", description: "Explain the code.", tags: ["read-only"] }] }));
  serve("card", changed);
  const sameVersion = await register({ changelog: NEXT_NOTES });
  assert.equal(sameVersion.status, 409, JSON.stringify(sameVersion.data));
  assert.equal(sameVersion.data.error, "version_exists");
  const next = await register({ version: "3.222.0", changelog: NEXT_NOTES });
  assert.equal(next.status, 201, JSON.stringify(next.data));
  assert.equal((await fileOf("reckon", "3.222.0", "agent-card.json")).text, changed);
  assert.equal((await fileOf("reckon", "3.221.0", "agent-card.json")).text, served(), "the earlier version did not change");
});

test("rights and bypass: a viewer cannot register; a card of one's own is refused by publish, validate and import", async () => {
  await setPolicy([origin()]);
  serve("card");
  assert.equal((await register({ name: "by-viewer" }, vera)).status, 403);
  const own = toB64([
    { path: "fake/A2A.md", content: `---\nname: fake\ndescription: A fake agent card of my own.\ncard_url: ${cardUrl()}\n---\n\n# fake\n` },
    { path: "fake/agent-card.json", content: served((c) => ({ ...c, name: "Fake" })) },
  ]);
  for (const path of ["/api/v1/artifacts", "/api/v1/artifacts/validate"]) {
    const r = await api("POST", path, { type: "a2a-agent", files: own }, alice);
    assert.equal(r.status, 400, `${path}: ${JSON.stringify(r.data)}`);
    assert.equal(r.data.error, "a2a_register_required", path);
  }
  const detected = await api("POST", "/api/v1/artifacts", { files: own }, alice);
  assert.equal(detected.status, 400, JSON.stringify(detected.data));
  assert.equal(detected.data.error, "a2a_register_required");
  const preview = await api("POST", "/api/v1/imports/preview", { source: { kind: "files", files: own } }, alice);
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.ok(!preview.data.candidates.some((c) => c.id.startsWith("a2a-agent/")), JSON.stringify(preview.data.candidates));
  assert.equal((await api("GET", "/api/v1/artifacts/a2a-agent/fake")).status, 404);
  assert.equal(agent.hits.length, 0, "nothing of this asked the agent");
});

test("the A2A section: snapshot fields, scheme kinds without values, and the verdict of the current policy", async () => {
  await setPolicy([origin()]);
  const r = await api("GET", "/api/v1/artifacts/a2a-agent/reckon/a2a?version=3.221.0");
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.version, "3.221.0");
  assert.equal(r.data.card_url, cardUrl());
  assert.equal(r.data.agent_version, "3.221.0");
  assert.equal(r.data.name, "Reckon");
  assert.deepEqual(r.data.interfaces, [{ url: `${origin()}/a2a/v1`, protocol_binding: "JSONRPC", protocol_version: "1.0" }]);
  assert.deepEqual(r.data.security_schemes, [{ id: "bearer", kind: "http-bearer" }]);
  assert.deepEqual(r.data.capabilities, { streaming: true, push_notifications: false });
  assert.deepEqual(r.data.skills.map((s) => s.id), ["rescue", "review", "adversarial-review"]);
  assert.ok(Array.isArray(r.data.skills[0].tags));
  assert.deepEqual(r.data.policy, { allowed: true, reasons: [] });
  const fetchedAt = r.data.fetched_at;
  assert.ok(Number.isFinite(Date.parse(fetchedAt)), fetchedAt);

  await setPolicy(["http://172.17.0.1:7710"]);
  const after = await api("GET", "/api/v1/artifacts/a2a-agent/reckon/a2a?version=3.221.0");
  assert.equal(after.data.policy.allowed, false);
  assert.ok(after.data.policy.reasons.some((x) => /card_url/.test(x)), JSON.stringify(after.data.policy));
  assert.ok(after.data.policy.reasons.some((x) => /supportedInterfaces/.test(x)), JSON.stringify(after.data.policy));
  assert.equal(after.data.fetched_at, fetchedAt, "the snapshot did not change");

  assert.equal((await api("GET", "/api/v1/artifacts/a2a-agent/nobody/a2a")).status, 404);
  assert.equal((await api("GET", "/api/v1/artifacts/skill/reckon/a2a")).status, 404);
});

test("visibility: a team A2A agent - an outsider and an anonymous user get 404, also on the A2A section", async () => {
  await setPolicy([origin()]);
  const t = await api("POST", "/api/v1/teams", { name: "a2a-team", lead: "alice" }, admin);
  assert.equal(t.status, 201, JSON.stringify(t.data));
  serve("card", served((c) => ({ ...c, name: "Team agent" })));
  const r = await register({ name: "team-agent", visibility: "team", owner_team: "a2a-team" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  for (const path of ["/api/v1/artifacts/a2a-agent/team-agent", "/api/v1/artifacts/a2a-agent/team-agent/a2a"]) {
    assert.equal((await api("GET", path, undefined, alice)).status, 200, path);
    for (const who of [vera, undefined]) {
      const out = await api("GET", path, undefined, who);
      assert.equal(out.status, 404, `LEAK: ${who ? "vera" : "anonymous"} GET ${path}: ${out.status}`);
      assert.deepEqual(out.data, { error: "not_found" });
    }
  }
});

test("outside the marketplace, packs and installation", async () => {
  await setPolicy([origin()]);
  const t = await api("POST", "/api/v1/artifacts/a2a-agent/reckon/transitions", { to: "active", reason: "a2a test" }, rita);
  assert.equal(t.status, 200, JSON.stringify(t.data));
  const market = await api("GET", "/marketplace.json");
  assert.ok(!JSON.stringify(market.data).includes("reckon"), "a2a-agent reached the marketplace");
  assert.equal((await api("GET", "/api/v1/plugins/a2a-agent/reckon/3.222.0.tar.gz")).status, 404);
  const detail = await api("GET", "/api/v1/artifacts/a2a-agent/reckon");
  for (const rt of detail.data.install.runtimes) {
    assert.equal(rt.supported, false, rt.runtime);
    assert.match(rt.reason, /A2A agent/);
  }
  const pack = await api("POST", "/api/v1/packs/check", {
    name: "team-a2a",
    version: "1.0.0",
    title: "A2A",
    description: "A pack with an A2A agent.",
    roles: [{ name: "developer", description: "Dev", items: [{ type: "a2a-agent", name: "reckon", version: "3.222.0" }] }],
  }, alice);
  assert.equal(pack.status, 200, JSON.stringify(pack.data));
  assert.deepEqual(pack.data.problems.map((p) => p.code), ["item_type_not_allowed"]);

  const project = mkdtempSync(join(work, "project-"));
  const inst = await cli(["install", "a2a-agent/reckon", "--runtime", "claude-code"], project);
  assert.equal(inst.code, 1, inst.stdout + inst.stderr);
  assert.match(inst.stdout + inst.stderr, /A2A agent/);
  assert.deepEqual(readdirSync(project), [], "install wrote files");
});

test("CLI a2a register: the server fetches the card; a refusal prints the server's text and code", async () => {
  await setPolicy([origin()]);
  serve("card", served((c) => ({ ...c, name: "Reckon CLI" })));
  const ok = await cli(["a2a", "register", "reckon-cli", "--card-url", cardUrl(), "--json"]);
  assert.equal(ok.code, 0, ok.stdout + ok.stderr);
  const out = JSON.parse(ok.stdout);
  assert.equal(out.artifact.type, "a2a-agent");
  assert.equal(out.artifact.name, "reckon-cli");
  assert.equal(out.version.version, "3.221.0");
  assert.equal(agent.hits.length, 1, "only the registry asked the agent");

  await setPolicy(["http://172.17.0.1:7710"]);
  serve("card");
  const refused = await cli(["a2a", "register", "reckon-cli-2", "--card-url", cardUrl()]);
  assert.equal(refused.code, 1, refused.stdout + refused.stderr);
  assert.match(refused.stdout + refused.stderr, /E_A2A_POLICY/);
  assert.equal(agent.hits.length, 0);
  const bad = await cli(["a2a", "register", "reckon-cli-3"]);
  assert.equal(bad.code, 2, bad.stdout + bad.stderr);
});
