// E2E (session-fact-installed-version): the metrics panel shows sessions by version. A version found on the person's
// machine is plain, a version set by time carries «set by time: N», and sessions whose version is unknown get their own
// line. Negative case: no unknown line when every version is known. Each run uses its own names, so --repeat-each works.
import { test, expect, type Page } from "@playwright/test";
import { loginAs, logout } from "./auth-helpers.ts";

const tid = (id: string) => `[data-testid="${id}"]`;
let n = 0;
const key = () => (0xbe0000 + (Date.now() % 100_000) * 64 + ++n).toString(16).padStart(32, "0");

async function publish(page: Page, name: string, version: string, changelog?: string) {
  const md = `---\nname: ${name}\ndescription: Skill for the by-version e2e check on the metrics panel.\n---\n\n# ${name}\n\nVersion ${version}.\n`;
  const r = await page.request.post("/api/v1/artifacts", {
    data: { type: "skill", version, ...(changelog ? { changelog } : {}), files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(md).toString("base64") }] },
  });
  expect(r.status(), await r.text()).toBe(201);
}

async function facts(page: Page, list: object[]) {
  const r = await page.request.post("/api/v1/me/session-facts", { data: { source: "claude-code", facts: list } });
  expect((await r.json()).accepted, await r.text()).toBe(list.length);
}

test("metrics by version: installed plain, by time marked, unknown on its own line", async ({ page }, info) => {
  const run = `${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  const NAME = `e2e-by-version-${run}`;
  const KNOWN = `e2e-by-version-known-${run}`;
  await page.goto("/");
  await loginAs(page, "alice");
  for (const name of [NAME, KNOWN]) {
    await publish(page, name, "0.1.0");
    await publish(page, name, "0.1.1", "Updates the artifact for the next test version.");
  }
  const at = new Date(Date.now() + 3_600_000).toISOString();
  const fact = (skill: string, over: object) => ({ skill, session_key: key(), used_at: at, verification: "none", ...over });
  await facts(page, [fact(NAME, { version: "0.1.0" }), fact(NAME, {}), fact(NAME, { version: null }), fact(KNOWN, { version: "0.1.0" })]);

  await page.goto(`/artifacts/skill/${NAME}?tab=metrics`);
  const table = page.getByRole("table", { name: "By version" });
  await expect(table).toBeVisible();
  const v010 = table.locator('[data-version="0.1.0"]');
  const v011 = table.locator('[data-version="0.1.1"]');
  await expect(v010).toContainText("1");
  await expect(v010).not.toContainText("by publish date");
  await expect(v011).toContainText("by publish date: 1 of 1");
  await expect(page.locator(tid("metrics-by-version-hint"))).toContainText("sessions import");
  await expect(page.locator(tid("metrics-version-unknown"))).toContainText("Version unknown: 1");

  await page.goto(`/artifacts/skill/${KNOWN}?tab=metrics`);
  await expect(page.getByRole("table", { name: "By version" }).locator('[data-version="0.1.0"]')).toBeVisible();
  await expect(page.locator(tid("metrics-version-unknown"))).toHaveCount(0);
  await expect(page.locator(tid("metrics-by-version-hint"))).toHaveCount(0);
  await logout(page);
});
