// E2E (skill-value-evidence, E1): shadow skills. The administrator sees on the inventory page a «Shadow skills» table —
// name, fingerprint, people, agents, sessions, checks passed — without names of people. A person sees their own shadow
// skills in My space with a hint how to publish one; a person without shadow facts sees how to send them
// (`--include-local`). Negative cases: the admin table names nobody; nobody else's shadow skill in My space. Each run
// uses its own names, so --repeat-each works.
import { test, expect, type Page } from "@playwright/test";
import { loginAs, logout } from "./auth-helpers.ts";

const tid = (id: string) => `[data-testid="${id}"]`;
let n = 0;
const key = () => (0x5ad000 + (Date.now() % 100_000) * 64 + ++n).toString(16).padStart(32, "0");

async function shadow(page: Page, name: string, fingerprint: string, verification: string) {
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const r = await page.request.post("/api/v1/me/session-facts", {
    data: { source: "claude-code", facts: [], local_facts: [{ name, fingerprint, session_key: key(), used_at: at, verification }] },
  });
  expect(r.status(), await r.text()).toBe(200);
  expect((await r.json()).shadow?.accepted, "shadow.accepted").toBe(1);
}

test("shadow skills: the admin summary without people, my own in My space, the empty state", async ({ page }, info) => {
  const run = `${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  const NAME = `e2e-shadow-${run}`;
  // No person's name inside a skill name: the table is checked for «alice» and «bob» (the first run named it -bob-).
  const BOBS = `e2e-shadow-other-${run}`;
  const FP = "c".repeat(64);
  await page.goto("/");
  await loginAs(page, "alice");
  await shadow(page, NAME, FP, "pass");
  await logout(page);
  await loginAs(page, "bob");
  await shadow(page, NAME, FP, "fail");
  await shadow(page, BOBS, FP, "none");
  await logout(page);

  await loginAs(page, "admin");
  await page.goto("/admin/inventory");
  const table = page.getByRole("table", { name: "Shadow skills" });
  await expect(table).toBeVisible();
  const row = table.locator(`${tid("inventory-shadow-skill")}[data-name="${NAME}"]`);
  await expect(row).toHaveAttribute("data-fingerprint", FP);
  await expect(row.locator('[data-col="people"]')).toHaveText("2");
  await expect(row.locator('[data-col="sessions"]')).toHaveText("2");
  await expect(row.locator('[data-col="pass-rate"]')).toHaveText("50%");
  await expect(table).not.toContainText("alice");
  await expect(table).not.toContainText("bob");
  await expect(page.locator(tid("inventory-shadow-empty"))).toHaveCount(0);
  // One person sent BOBS: no row with its name, a count without names instead.
  await expect(table.locator(`${tid("inventory-shadow-skill")}[data-name="${BOBS}"]`)).toHaveCount(0);
  await expect(page.locator(tid("inventory-shadow-single"))).toBeVisible();
  await logout(page);

  await loginAs(page, "alice");
  await page.goto("/me");
  const mine = page.locator(tid("me-shadow-skills"));
  await expect(mine.locator(`${tid("me-shadow-skill")}[data-name="${NAME}"]`)).toBeVisible();
  await expect(mine.locator(`${tid("me-shadow-skill")}[data-name="${BOBS}"]`)).toHaveCount(0);
  await expect(mine.locator(tid("me-shadow-publish-hint"))).toContainText("skillforge publish");
  await logout(page);

  await loginAs(page, "rita");
  await page.goto("/me");
  await expect(page.locator(tid("me-shadow-empty"))).toContainText("--include-local");
  await expect(page.locator(tid("me-shadow-skill"))).toHaveCount(0);
  await logout(page);
});
