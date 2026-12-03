// Acceptance test of change `artifact-likes-rating`, written by the team lead BEFORE the implementation; the executor
// does not change it. Requires `npm run build`.
//
// A signed-in person who can see an artifact likes it once (and may take it back); the owner cannot like their own.
// The artifact rating (0–100) is computed from five parts — usage by people in 90 days, checks, transfer, likes (a like
// of someone who used the artifact weighs 1, others 0.5), quality — and is null below three people. The catalog sorts
// by rating. Negative cases: nobody sees who liked; no like on an invisible artifact; no MCP token; purge removes likes
// and the rating.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { startServer, api as rawApi, login, createUser, ADMIN_PASSWORD } from "./lib/client.mjs";

let srv;
let admin;
const users = {};
const api = (method, path, body, who) => rawApi(srv.base, method, path, body, who ? { cookie: who.cookie } : {});
const skillMd = (name) => `---\nname: ${name}\ndescription: Skill ${name} for likes and rating. Use when the user asks for ${name}.\n---\n\n# ${name}\n\nBody of ${name}.\n`;
const LIKE = (name) => `/api/v1/artifacts/skill/${name}/like`;
let seq = 0;
const key = () => (0x11c0000 + ++seq).toString(16).padStart(32, "0");
const at = () => new Date(Date.now() - 3600_000).toISOString();

async function publish(who, name, extra = {}) {
  const r = await api("POST", "/api/v1/artifacts", { type: "skill", files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(skillMd(name)).toString("base64") }], ...extra }, who);
  assert.equal(r.status, 201, JSON.stringify(r.data));
}

async function facts(who, skill, verifications) {
  const r = await api("POST", "/api/v1/me/session-facts", { source: "claude-code", facts: verifications.map((v) => ({ skill, session_key: key(), used_at: at(), verification: v })) }, who);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.accepted, verifications.length, JSON.stringify(r.data));
}

const card = async (name, who) => (await api("GET", `/api/v1/artifacts/skill/${name}`, undefined, who)).data;

before(async () => {
  srv = await startServer({}, { prefix: "skillforge-likes-" });
  assert.ok(srv.up, srv.stderr);
  admin = await login(srv.base, "admin", ADMIN_PASSWORD);
  for (const [name, role] of [["alice", "contributor"], ["bob", "viewer"], ["carol", "contributor"], ["dave", "contributor"]]) {
    await createUser(srv.base, admin.cookie, { username: name, password: `${name}-pw-123`, role });
    users[name] = await login(srv.base, name, `${name}-pw-123`);
  }
  await publish(users.alice, "pdf-tools");
  await publish(users.alice, "quiet-skill");
  assert.equal((await api("POST", "/api/v1/teams", { name: "likes-team", lead: "dave" }, admin)).status, 201);
  await publish(users.dave, "team-only", { visibility: "team", owner_team: "likes-team" });
});

after(async () => {
  if (srv?.up) await srv.stop();
});

test("likes: once per person, can be taken back, not your own, not an invisible one, not anonymous, not an MCP token", async () => {
  const first = await api("PUT", LIKE("pdf-tools"), undefined, users.bob);
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.deepEqual(first.data, { likes_count: 1, liked_by_me: true });
  assert.deepEqual((await api("PUT", LIKE("pdf-tools"), undefined, users.bob)).data, { likes_count: 1, liked_by_me: true });
  const c = await card("pdf-tools", users.bob);
  assert.equal(c.likes_count, 1);
  assert.equal(c.liked_by_me, true);
  assert.equal((await card("pdf-tools", users.carol)).liked_by_me, false);
  assert.deepEqual((await api("DELETE", LIKE("pdf-tools"), undefined, users.bob)).data, { likes_count: 0, liked_by_me: false });

  const own = await api("PUT", LIKE("pdf-tools"), undefined, users.alice);
  assert.equal(own.status, 403);
  assert.equal(own.data.error, "cannot_like_own");
  assert.equal((await api("PUT", LIKE("team-only"), undefined, users.bob)).status, 404);
  assert.equal((await api("PUT", LIKE("pdf-tools"))).status, 401);
  const mcp = await api("POST", "/api/v1/me/tokens", { name: "agent", mcp: true }, users.bob);
  assert.equal((await rawApi(srv.base, "PUT", LIKE("pdf-tools"), undefined, { token: mcp.data.token })).status, 403);

  // Nobody sees who liked: no user name of a liker anywhere in the card.
  await api("PUT", LIKE("pdf-tools"), undefined, users.bob);
  const seen = JSON.stringify(await card("pdf-tools", users.carol));
  assert.ok(!seen.includes("\"bob\""), "the card names a person who liked");
  // Second-model review (02.12.2026): the artifact audit log is readable by anyone who sees the artifact and names the
  // actor — like events must not be there (the admin audit keeps them).
  const audit = await api("GET", "/api/v1/artifacts/skill/pdf-tools/audit", undefined, users.carol);
  assert.equal(audit.status, 200, JSON.stringify(audit.data));
  assert.ok(!JSON.stringify(audit.data).includes("artifact_like"), "the artifact audit shows like events");
  assert.ok(!JSON.stringify(audit.data).includes("\"bob\""), "the artifact audit names a person who liked");
  await api("DELETE", LIKE("pdf-tools"), undefined, users.bob);
});

test("rating: not enough data below three people, the parts are shown", async () => {
  await facts(users.carol, "pdf-tools", ["pass"]);
  assert.equal((await api("PUT", LIKE("pdf-tools"), undefined, users.carol)).status, 200);
  const r = (await card("pdf-tools", users.bob)).rating;
  assert.ok(r, "no rating in the card");
  assert.equal(r.enough, false);
  assert.equal(r.score, null);
  assert.ok(r.components.likes.value > 0, JSON.stringify(r.components));
  assert.equal(r.components.usage.weight, 0.3);
  assert.equal(r.components.checks.weight, 0.2);
  assert.equal(r.components.transfer.weight, 0.15);
  assert.equal(r.components.likes.weight, 0.2);
  assert.equal(r.components.quality.weight, 0.15);
});

test("rating: computed by the formula from three people, recomputed right after a like, the catalog sorts by it", async () => {
  // carol already: 1 pass + like. dave: 2 pass; bob (viewer) uses too: 1 fail. Likes of two people who used it.
  await facts(users.dave, "pdf-tools", ["pass", "pass"]);
  await facts(users.bob, "pdf-tools", ["fail"]);
  const before = (await card("pdf-tools", users.bob)).rating;
  assert.equal((await api("PUT", LIKE("pdf-tools"), undefined, users.dave)).status, 200);
  const c = await card("pdf-tools", users.bob);
  const r = c.rating;
  assert.equal(r.enough, true, JSON.stringify(r));
  assert.equal(r.people, 3);
  assert.equal(r.components.checks.value, 0.75);
  assert.equal(Math.round(r.components.likes.value * 1000) / 1000, Math.round((2 / 7) * 1000) / 1000);
  assert.notDeepEqual(r.components.likes, before.components.likes, "the like did not recompute the rating");
  assert.equal(r.components.transfer.value, null);
  const usage = Math.min(1, Math.log2(1 + 3) / Math.log2(21));
  assert.equal(Math.round(r.components.usage.value * 1000) / 1000, Math.round(usage * 1000) / 1000);
  const quality = c.latest.quality.score / 100;
  assert.equal(Math.round(r.components.quality.value * 1000) / 1000, Math.round(quality * 1000) / 1000);
  const parts = [
    [0.3, usage],
    [0.2, 0.75],
    [0.2, 2 / 7],
    [0.15, quality],
  ];
  const expected = Math.round((100 * parts.reduce((s, [w, v]) => s + w * v, 0)) / parts.reduce((s, [w]) => s + w, 0));
  assert.equal(r.score, expected);

  const list = await api("GET", "/api/v1/artifacts?type=skill&sort=rating", undefined, users.bob);
  assert.equal(list.status, 200, JSON.stringify(list.data));
  const names = list.data.items.map((i) => i.name);
  assert.ok(names.indexOf("pdf-tools") < names.indexOf("quiet-skill"), names.join(","));
  const pdf = list.data.items.find((i) => i.name === "pdf-tools");
  assert.equal(pdf.rating_score, expected);
  assert.equal(pdf.likes_count, 2);
  assert.equal(list.data.items.find((i) => i.name === "quiet-skill").rating_score ?? null, null);
});

test("purge removes the likes and the rating of the artifact", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const peek = new DatabaseSync(join(srv.dataDir, "skillforge.db"), { readOnly: true });
  const id = peek.prepare("SELECT id FROM artifacts WHERE type = 'skill' AND name = 'pdf-tools'").get().id;
  assert.ok(Number(peek.prepare("SELECT COUNT(*) AS n FROM artifact_likes WHERE artifact_id = ?").get(id).n) > 0, "no likes before the purge");
  peek.close();
  const p = await api("POST", "/api/v1/artifacts/skill/pdf-tools/purge", { reason: "likes and rating purge test", confirm: "skill/pdf-tools" }, admin);
  assert.ok(p.status >= 200 && p.status < 300, JSON.stringify(p.data));
  const db = new DatabaseSync(join(srv.dataDir, "skillforge.db"), { readOnly: true });
  try {
    for (const table of ["artifact_likes", "artifact_ratings"]) {
      const n = db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE artifact_id = ?`).get(id).n;
      assert.equal(Number(n), 0, `${table} keeps rows of the purged artifact`);
    }
  } finally {
    db.close();
  }
});
