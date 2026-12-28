// fix-search-cyrillic-case: the search promises "a substring, whatever the letter case", but SQLite's NOCASE folds only
// the 26 ASCII letters, so a Russian word was found only in the case it was written in. The oracle is the requirement of
// the spec, checked on every way in that searches the registry: the catalogue, the metrics board and MCP.
// Negative cases: another skill is not found, `%` and `_` stay ordinary characters next to Cyrillic, and an artifact the
// viewer cannot see is neither listed nor counted.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, api, login, createUser, ADMIN_PASSWORD } from "./lib/client.mjs";

// Russian words by code points: the public tree carries no Cyrillic text.
const SETUP = "\u0421\u0430\u043c\u043e\u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0430"; // "self-setup", capitalized as at the start of a sentence
const SESSION = "\u0441\u0435\u0441\u0441\u0438\u0438"; // "of the session"
const RULES = "\u041f\u0440\u0430\u0432\u0438\u043b\u0430"; // "rules", the tag
const ALARM = "\u0422\u0420\u0415\u0412\u041e\u0413\u0410"; // "alarm", upper case, only in the team skill
const NOWHERE = "\u043d\u0435\u0442\u0430\u043a\u043e\u0433\u043e\u0441\u043b\u043e\u0432\u0430"; // "no such word"
const lower = (s) => s.toLowerCase();
const upper = (s) => s.toUpperCase();
/** The word with its fourth letter replaced by `_`, which LIKE would take for "any character". */
const holed = (s) => `${s.slice(0, 3)}_${s.slice(4)}`;

let srv;
let admin;
let alice;
let mcpToken;
const b64 = (s) => Buffer.from(s).toString("base64");
const skill = (name, description, tags) =>
  `---\nname: ${name}\ndescription: ${description}\ntags: [${tags.join(", ")}]\n---\n\n# ${name}\n\nSteps of ${name}.\n`;

async function publish(name, description, tags, extra = {}) {
  const files = [{ path: `${name}/SKILL.md`, content_base64: b64(skill(name, description, tags)) }];
  const r = await api(srv.base, "POST", "/api/v1/artifacts", { type: "skill", files, ...extra }, { cookie: alice.cookie });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const to = await api(
    srv.base, "POST", `/api/v1/artifacts/skill/${name}/transitions`, { to: "active", reason: "fixture" }, { cookie: admin.cookie },
  );
  assert.equal(to.status, 200, JSON.stringify(to.data));
}

const catalogue = async (q, auth = {}) => {
  const r = await api(srv.base, "GET", `/api/v1/artifacts?q=${encodeURIComponent(q)}`, undefined, auth);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.total, r.data.items.length, `total and items differ for ${q}`);
  return r.data.items.map((i) => i.name).sort();
};
const board = async (q) => {
  const r = await api(srv.base, "GET", `/api/v1/metrics/overview?q=${encodeURIComponent(q)}`, undefined, { cookie: admin.cookie });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.totals.artifacts, r.data.items.length, `totals and items differ for ${q}`);
  return r.data.items.map((i) => i.name).sort();
};
const mcpSearch = async (query) => {
  const r = await fetch(`${srv.base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${mcpToken}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_artifacts", arguments: { query } } }),
  });
  const body = await r.json();
  assert.ok(body.result && !body.result.isError, JSON.stringify(body));
  return body.result.structuredContent.items.map((i) => i.name).sort();
};

before(async () => {
  srv = await startServer();
  assert.ok(srv.up, srv.stderr);
  admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  for (const [u, role] of [["alice", "contributor"], ["bob", "viewer"]])
    await createUser(srv.base, admin.cookie, { username: u, password: `${u}-pw-123`, role });
  alice = await login(srv.base, "alice", "alice-pw-123");
  const bob = await login(srv.base, "bob", "bob-pw-123");
  const token = await api(srv.base, "POST", "/api/v1/me/tokens", { name: "search", mcp: true }, { cookie: bob.cookie });
  assert.equal(token.status, 201, JSON.stringify(token.data));
  mcpToken = token.data.token;
  const team = await api(srv.base, "POST", "/api/v1/teams", { name: "core", lead: "alice" }, { cookie: admin.cookie });
  assert.equal(team.status, 201, JSON.stringify(team.data));
  await publish("setup-ru", `${SETUP} ${SESSION}. Use when testing.`, [RULES]);
  await publish("pdf-tools", "Reads PDF files. Use when testing.", ["documents"]);
  await publish("drill-ru", `${ALARM} team drill. Use when testing.`, ["core"], { visibility: "team", owner_team: "core" });
});

after(async () => {
  if (srv?.up) await srv.stop();
});

test("catalogue: a Russian word is found in any letter case, in the description and in a tag", async () => {
  for (const q of [SETUP, lower(SETUP), upper(SETUP), `${lower(SETUP)} ${upper(SESSION)}`, RULES, lower(RULES), upper(RULES)])
    assert.deepEqual(await catalogue(q), ["setup-ru"], q);
});

test("metrics board: a Russian word is found in any letter case", async () => {
  for (const q of [lower(SETUP), upper(SETUP)]) assert.deepEqual(await board(q), ["setup-ru"], q);
});

test("MCP search_artifacts: a Russian word is found in any letter case", async () => {
  for (const q of [lower(SETUP), upper(SETUP)]) assert.deepEqual(await mcpSearch(q), ["setup-ru"], q);
});

test("guard: Latin queries answer as before", async () => {
  for (const q of ["pdf", "PDF", "Pdf-Tools", "DOCUMENTS"]) assert.deepEqual(await catalogue(q), ["pdf-tools"], q);
  assert.deepEqual(await board("PDF"), ["pdf-tools"]);
  assert.deepEqual(await mcpSearch("PDF"), ["pdf-tools"]);
});

test("guard: a word that is nowhere finds nothing; % and _ stay ordinary characters next to Cyrillic", async () => {
  for (const q of [NOWHERE, holed(SETUP), holed(lower(SETUP)), `${SETUP}%`, `${lower(SETUP)}%`, "%", "_"]) {
    assert.deepEqual(await catalogue(q), [], `catalogue ${q}`);
    assert.deepEqual(await board(q), [], `board ${q}`);
    assert.deepEqual(await mcpSearch(q), [], `mcp ${q}`);
  }
});

test("guard: a team artifact is neither listed nor counted for those who cannot see it", async () => {
  for (const q of [ALARM, lower(ALARM)]) {
    assert.deepEqual(await catalogue(q), [], `anonymous ${q}`);
    assert.deepEqual(await mcpSearch(q), [], `viewer outside the team ${q}`);
  }
  assert.deepEqual(await catalogue(ALARM, { cookie: alice.cookie }), ["drill-ru"], "its team sees it");
});
