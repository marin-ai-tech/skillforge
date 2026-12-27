// usage-not-assessed: the Evidence tab tells assessed uses from unassessed ones, the report form can say «benefit not
// assessed», and «My usage reports» does not read an unassessed use as «did not help». Each run makes its own skill, so
// --repeat-each works.
import { test, expect, type Page } from "@playwright/test";
import { loginAs, logout } from "./auth-helpers.ts";

const tid = (id: string) => `[data-testid="${id}"]`;

async function activeSkill(page: Page, prefix: string): Promise<string> {
  const name = `${prefix}-${Date.now() % 100_000_000}`;
  const md = `---\nname: ${name}\ndescription: Skill for the unassessed usage e2e check on the Evidence tab.\n---\n\n# Usage\n\nDo the task.\n`;
  await loginAs(page, "alice");
  const pub = await page.request.post("/api/v1/artifacts", {
    data: { type: "skill", files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(md).toString("base64") }] },
  });
  expect(pub.status(), await pub.text()).toBe(201);
  await logout(page);
  await loginAs(page, "rita");
  const tr = await page.request.post(`/api/v1/artifacts/skill/${name}/transitions`, { data: { to: "active" } });
  expect(tr.status(), await tr.text()).toBe(200);
  return name;
}

const report = async (page: Page, name: string, data: object) => {
  const r = await page.request.post(`/api/v1/artifacts/skill/${name}/usage`, { data });
  expect(r.status(), await r.text()).toBe(201);
};

test("Evidence: a report «benefit not assessed» from the form counts as uses and keeps the rate", async ({ page }) => {
  await page.goto("/");
  const name = await activeSkill(page, "e2e-unassessed");
  await report(page, name, { uses: 4, helped: 3 });
  await page.goto(`/artifacts/skill/${name}?tab=evidence`);
  await expect(page.locator(tid("usage-uses"))).toHaveText("4");
  await expect(page.locator(tid("usage-unassessed"))).toHaveCount(0);
  await expect(page.locator(tid("usage-unassessed-total"))).toHaveCount(0);

  await page.locator(tid("usage-form-uses")).fill("6");
  await page.locator(tid("usage-form-helped")).fill("7");
  await page.locator(tid("usage-report")).click();
  await expect(page.locator(tid("usage-error"))).toBeVisible();
  await page.locator(tid("usage-form-not-assessed")).check();
  await expect(page.locator(tid("usage-error"))).toHaveCount(0);
  await expect(page.locator(tid("usage-form-helped"))).toBeDisabled();
  await expect(page.locator(tid("usage-form-helped"))).toHaveValue("");
  await page.locator(tid("usage-report")).click();

  await expect(page.locator(tid("usage-uses"))).toHaveText("10");
  await expect(page.locator(tid("usage-helped"))).toHaveText("3");
  await expect(page.locator(tid("usage-unassessed"))).toHaveText("6");
  await expect(page.locator(tid("transfer-rate"))).toHaveText("75%");
  await expect(page.locator(tid("usage-unassessed-total"))).toContainText("6");
  const web = page.locator(tid("usage-by-source")).locator('[data-source="web"]');
  await expect(web).toContainText("—");
  await expect(page.locator(tid("usage-form-not-assessed"))).not.toBeChecked();
});

test("My usage reports: only unassessed uses show no «helped 0 of»", async ({ page }) => {
  await page.goto("/");
  const name = await activeSkill(page, "e2e-unassessed-me");
  await report(page, name, { uses: 4, helped: null, basis: "loaded" });
  await page.goto("/me");
  const row = page.locator(`${tid("me-usage-row")}[data-name="skill/${name}"]`);
  await expect(row).toContainText("not assessed: 4 uses");
  await expect(row).not.toContainText("helped 0");
});
