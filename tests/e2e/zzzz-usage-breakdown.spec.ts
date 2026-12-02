// E2E (usage-breakdown): the card keeps counted uses and uses assigned to roles apart. The Evidence tab names the
// assigned reports, their uses and repeats on their own line; the metrics panel shows invoked and preloaded-only
// sessions and assigned uses as tiles; an empty By model table says why; empty «My usage reports» say where an
// integration's reports go. Negative cases: no assigned line without assigned reports, no By model note without
// session facts. Each run uses its own names, so --repeat-each works.
import { test, expect, type Page } from "@playwright/test";
import { loginAs, logout } from "./auth-helpers.ts";

const tid = (id: string) => `[data-testid="${id}"]`;
let n = 0;
const key = () => (0xbd0000 + Date.now() % 100_000 * 64 + ++n).toString(16).padStart(32, "0");

async function publish(page: Page, name: string) {
  const md = `---\nname: ${name}\ndescription: Skill for the usage breakdown e2e check on the card.\n---\n\n# ${name}\n\nDo the task.\n`;
  const r = await page.request.post("/api/v1/artifacts", {
    data: { type: "skill", files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(md).toString("base64") }] },
  });
  expect(r.status(), await r.text()).toBe(201);
}

const report = async (page: Page, name: string, data: object) => {
  const r = await page.request.post(`/api/v1/artifacts/skill/${name}/usage`, { data });
  expect([200, 201], await r.text()).toContain(r.status());
};

test("the card: assigned apart on Evidence, invoked and assigned tiles, an empty By model table says why", async ({ page }, info) => {
  const run = `${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  const NAME = `e2e-breakdown-${run}`;
  const PLAIN = `e2e-breakdown-plain-${run}`;
  await page.goto("/");
  await loginAs(page, "alice");
  await publish(page, NAME);
  await publish(page, PLAIN);
  await report(page, NAME, { uses: 2, helped: 1 });
  await report(page, NAME, { uses: 1, helped: 1, basis: "assigned", report_id: `a-${run}`, occurrence_id: "e1" });
  await report(page, NAME, { uses: 1, helped: 1, basis: "assigned", report_id: `b-${run}`, occurrence_id: "e2" });
  await report(page, NAME, { uses: 1, helped: 1, basis: "assigned", report_id: `b-${run}`, occurrence_id: "e3" });
  await report(page, PLAIN, { uses: 4, helped: 4 });
  const at = new Date().toISOString();
  const s1 = key();
  const facts = [
    { skill: NAME, session_key: s1, used_at: at, verification: "pass" },
    { skill: NAME, session_key: key(), used_at: at, verification: "none", basis: "preloaded" },
  ];
  const sent = await page.request.post("/api/v1/me/session-facts", { data: { source: "claude-code", facts } });
  expect((await sent.json()).accepted).toBe(facts.length);

  await page.goto(`/artifacts/skill/${NAME}?tab=evidence`);
  await expect(page.locator(tid("usage-uses"))).toHaveText("2");
  await expect(page.locator(tid("transfer-rate"))).toHaveText("50%");
  const line = page.locator(tid("usage-assigned"));
  await expect(line).toContainText("Assigned to roles");
  await expect(line).toContainText("2 reports");
  await expect(line).toContainText("2 uses");
  await expect(line).toContainText("later events: 1");
  await expect(page.locator(tid("usage-assigned"))).toContainText("not confirmed as applied");
  await expect(line).toContainText("Transfer Rate");

  await page.goto(`/artifacts/skill/${NAME}?tab=metrics`);
  await expect(page.locator(tid("metrics-sessions"))).toHaveText("2");
  await expect(page.locator(tid("metrics-invoked"))).toHaveText("1");
  await expect(page.locator(tid("metrics-preloaded"))).toHaveText("1");
  await expect(page.locator(tid("metrics-assigned"))).toHaveText("2");
  await expect(page.locator(tid("metrics-sessions-note"))).toContainText("Invoked + Only preloaded");
  await expect(page.locator(tid("metrics-by-model"))).toHaveCount(0);
  await expect(page.locator(tid("metrics-by-model-empty"))).toContainText("two people");

  // negative: no assigned line without assigned reports; no By model note without session facts
  await page.goto(`/artifacts/skill/${PLAIN}?tab=evidence`);
  await expect(page.locator(tid("usage-uses"))).toHaveText("4");
  await expect(page.locator(tid("usage-assigned"))).toHaveCount(0);
  await page.goto(`/artifacts/skill/${PLAIN}?tab=metrics`);
  await expect(page.locator(tid("metrics-assigned"))).toHaveText("0");
  await expect(page.locator(tid("metrics-by-model-empty"))).toHaveCount(0);
  await logout(page);
});

test("empty «My usage reports» say that an integration token's reports go to that token's user", async ({ page }, info) => {
  const username = `breakdown-${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  await page.goto("/");
  await loginAs(page, "admin");
  const r = await page.request.post("/api/v1/admin/users", { data: { username, password: `${username}-pw`, role: "viewer" } });
  expect(r.status(), await r.text()).toBe(201);
  await logout(page);
  const l = await page.request.post("/api/v1/auth/login", { data: { username, password: `${username}-pw` } });
  expect(l.status(), await l.text()).toBe(200);
  await page.goto("/me");
  const empty = page.locator(tid("me-usage-empty"));
  await expect(empty).toContainText("record_usage");
  await expect(empty).toContainText("integration token");
});
