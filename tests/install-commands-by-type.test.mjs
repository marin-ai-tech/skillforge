// Acceptance test of change `install-commands-by-type`, written by the team lead BEFORE the
// implementation; the executor does not change it. Requires `npm run build`.
//
// The artifact card says whether a type goes through the Claude Code marketplace (`install.marketplace`), and
// `skillforge info` prints the marketplace commands only for those types. Types outside the marketplace (`settings`,
// `mcp-server`, `rule`, `a2a-agent`) get their own install lines: `install.cli` for settings, the commands of the
// supported runtimes for a rule, `not installed: <reason>` when no runtime installs the type. Negative cases: no
// `/plugin` line for a type outside the marketplace; a server without the field keeps the former output.
// Fixtures (listed explicitly): artifacts/skill-standard, artifacts/hook-guard, settings/team-baseline,
// mcp-servers/github-tools, a2a-agents/reckon-card.json; the rule text is inline.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, api as rawApi, login, loadDir, toB64, FIXTURES, ROOT, ADMIN_PASSWORD } from "./lib/client.mjs";

const CLI = join(ROOT, "packages", "cli", "dist", "index.js");
const CARD_TEXT = readFileSync(join(ROOT, "tests", "fixtures", "a2a-agents", "reckon-card.json"), "utf8");
const RULE = "---\nname: api-style\ndescription: Keep API answers in one shape across endpoints.\n---\n\nAnswer errors as `{ error, message }`.\n";

let srv;
let admin;
let token;
let work;
let agentServer;
let agentPort;
let oldServer;

const api = (method, path, body) => rawApi(srv.base, method, path, body, { cookie: admin.cookie });

function cli(args, base = srv.base) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: work,
      env: { ...process.env, SKILLFORGE_CONFIG: join(work, "config.json"), SKILLFORGE_URL: base, SKILLFORGE_TOKEN: token, NO_COLOR: "1" },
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

async function activate(type, name) {
  const t = await api("POST", `/api/v1/artifacts/${type}/${name}/transitions`, { to: "active", reason: "install-commands-by-type test" });
  assert.equal(t.status, 200, `active ${type}/${name}: ${JSON.stringify(t.data)}`);
}

async function publish(body, name) {
  const r = await api("POST", "/api/v1/artifacts", body);
  assert.equal(r.status, 201, `publish ${body.type}: ${JSON.stringify(r.data)}`);
  await activate(body.type, name);
}

const card = async (type, name) => {
  const r = await api("GET", `/api/v1/artifacts/${type}/${name}`);
  assert.equal(r.status, 200, `${type}/${name}: ${JSON.stringify(r.data)}`);
  return r.data;
};

before(async () => {
  agentServer = createServer((req, res) => {
    const text = CARD_TEXT.replaceAll("127.0.0.1:7710", `127.0.0.1:${agentPort}`);
    res.writeHead(200, { "content-type": "application/json" }).end(text);
  });
  await new Promise((r) => agentServer.listen(0, "127.0.0.1", r));
  agentPort = agentServer.address().port;

  srv = await startServer({}, { prefix: "skillforge-install-by-type-" });
  assert.ok(srv.up, `server did not start: ${srv.stderr}`);
  admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  token = (await api("POST", "/api/v1/me/tokens", { name: "cli" })).data.token;
  work = mkdtempSync(join(tmpdir(), "skillforge-install-by-type-work-"));

  await publish({ type: "skill", files: toB64(loadDir(join(FIXTURES, "skill-standard"))) }, "pdf-tools");
  await publish({ type: "hook", name: "destructive-guard", files: toB64(loadDir(join(FIXTURES, "hook-guard"))) }, "destructive-guard");
  await publish({ type: "settings", files: toB64(loadDir(join(ROOT, "tests", "fixtures", "settings", "team-baseline"))) }, "team-baseline");
  const mcp = loadDir(join(ROOT, "tests", "fixtures", "mcp-servers", "github-tools")).map((f) => ({ path: `github-tools/${f.path}`, content: f.content }));
  await publish({ type: "mcp-server", files: toB64(mcp) }, "github-tools");
  await publish({ type: "rule", files: [{ path: "rules/api-style.md", content_base64: Buffer.from(RULE).toString("base64") }] }, "api-style");

  const policy = await api("PUT", "/api/v1/admin/a2a-policy", { card_origins: [`http://127.0.0.1:${agentPort}`] });
  assert.equal(policy.status, 200, JSON.stringify(policy.data));
  const reg = await api("POST", "/api/v1/a2a-agents", { name: "reckon", card_url: `http://127.0.0.1:${agentPort}/.well-known/agent-card.json` });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  await activate("a2a-agent", "reckon");

  // A former server: the same card answer without `install.marketplace` (proxy that drops the field).
  oldServer = createServer(async (req, res) => {
    const headers = {};
    for (const h of ["authorization", "accept", "cookie"]) if (req.headers[h]) headers[h] = req.headers[h];
    const upstream = await fetch(`${srv.base}${req.url}`, { method: req.method, headers });
    const text = await upstream.text();
    let body = text;
    try {
      const json = JSON.parse(text);
      if (json?.install && typeof json.install === "object") delete json.install.marketplace;
      body = JSON.stringify(json);
    } catch {
      /* not JSON: as is */
    }
    res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/json" }).end(body);
  });
  await new Promise((r) => oldServer.listen(0, "127.0.0.1", r));
});

after(async () => {
  if (srv?.up) await srv.stop();
  for (const s of [agentServer, oldServer]) {
    s?.closeAllConnections?.();
    await new Promise((r) => (s ? s.close(r) : r()));
  }
  if (work) rmSync(work, { recursive: true, force: true });
});

test("the card says whether the type goes through the marketplace", async () => {
  const expected = {
    "skill/pdf-tools": true,
    "hook/destructive-guard": true,
    "settings/team-baseline": false,
    "mcp-server/github-tools": false,
    "rule/api-style": false,
    "a2a-agent/reckon": false,
  };
  for (const [ref, marketplace] of Object.entries(expected)) {
    const [type, name] = ref.split("/");
    const c = await card(type, name);
    assert.equal(c.install?.marketplace, marketplace, `${ref}: ${JSON.stringify(c.install)}`);
    // The former fields stay: a client that reads them keeps working.
    assert.equal(typeof c.install.marketplace_url, "string", ref);
    assert.ok(Array.isArray(c.install.runtimes), ref);
  }
});

test("skillforge info prints the marketplace commands only for marketplace types", async () => {
  const skill = await cli(["info", "skill/pdf-tools"]);
  assert.equal(skill.code, 0, skill.err);
  assert.match(skill.out, /\/plugin marketplace add .*\/marketplace\.json/);
  assert.match(skill.out, /\/plugin install pdf-tools@/);

  const hook = await cli(["info", "hook/destructive-guard"]);
  assert.equal(hook.code, 0, hook.err);
  assert.match(hook.out, /\/plugin install destructive-guard-hook@/);

  const settings = await cli(["info", "settings/team-baseline"]);
  assert.equal(settings.code, 0, settings.err);
  assert.doesNotMatch(settings.out, /\/plugin/);
  assert.match(settings.out, /skillforge settings apply settings\/team-baseline --scope project/);

  const rule = await cli(["info", "rule/api-style"]);
  assert.equal(rule.code, 0, rule.err);
  assert.doesNotMatch(rule.out, /\/plugin/);
  assert.match(rule.out, /skillforge install rule\/api-style --runtime /);
  assert.doesNotMatch(rule.out, /not installed:/);

  const mcp = await cli(["info", "mcp-server/github-tools"]);
  assert.equal(mcp.code, 0, mcp.err);
  assert.doesNotMatch(mcp.out, /\/plugin/);
  assert.match(mcp.out, /not installed: .*MCP server/);

  const a2a = await cli(["info", "a2a-agent/reckon"]);
  assert.equal(a2a.code, 0, a2a.err);
  assert.doesNotMatch(a2a.out, /\/plugin/);
  assert.match(a2a.out, /not installed: .*A2A/);
  assert.equal(a2a.out.match(/not installed:/g)?.length, 1, "one line with the reason, not one per runtime");
});

test("skillforge info --json is the API answer with the new field", async () => {
  const r = await cli(["info", "a2a-agent/reckon", "--json"]);
  assert.equal(r.code, 0, r.err);
  const json = JSON.parse(r.out);
  assert.equal(json.install.marketplace, false);
});

test("a server without install.marketplace: the former marketplace lines", async () => {
  const oldBase = `http://127.0.0.1:${oldServer.address().port}`;
  const r = await cli(["info", "a2a-agent/reckon"], oldBase);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /\/plugin marketplace add /);
  assert.match(r.out, /\/plugin install reckon-a2a-agent@/);
});
