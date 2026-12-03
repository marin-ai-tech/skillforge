// E2E (artifact-likes-rating): a person likes an artifact from its card, the owner sees the count without the button,
// the rating block shows «Not enough data» with the parts below three people, and the catalog offers sorting by
// rating. Negative cases: no like button for the owner; no rating number below the threshold. Each run uses its own
// names, so --repeat-each works.
import { test, expect } from "@playwright/test";
import { loginAs, logout } from "./auth-helpers.ts";

const tid = (id: string) => `[data-testid="${id}"]`;

test("likes and rating: like from the card, owner without the button, not enough data, sorting by rating", async ({ page }, info) => {
  const NAME = `e2e-like-${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  await page.goto("/");
  await loginAs(page, "alice");
  const md = `---\nname: ${NAME}\ndescription: Skill for the likes and rating e2e check.\n---\n\n# ${NAME}\n\nBody.\n`;
  const r = await page.request.post("/api/v1/artifacts", { data: { type: "skill", files: [{ path: `${NAME}/SKILL.md`, content_base64: Buffer.from(md).toString("base64") }] } });
  expect(r.status(), await r.text()).toBe(201);
  await page.goto(`/artifacts/skill/${NAME}`);
  // The card has loaded before the negative check (otherwise «no button» passes before the render), and its requests
  // are done before the logout (a request answered 401 after it sends the page to /login and aborts the next goto).
  await expect(page.locator(tid("artifact-rating"))).toBeVisible();
  await expect(page.locator(tid("artifact-like"))).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await logout(page);

  await loginAs(page, "bob");
  await page.goto(`/artifacts/skill/${NAME}`);
  const like = page.locator(tid("artifact-like"));
  await expect(like).toHaveAttribute("aria-pressed", "false");
  await like.click();
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await expect(like).toContainText("1");
  await page.reload();
  await expect(page.locator(tid("artifact-like"))).toHaveAttribute("aria-pressed", "true");

  const rating = page.locator(tid("artifact-rating"));
  await expect(rating).toContainText("Not enough data");
  for (const part of ["usage", "checks", "transfer", "likes", "quality"]) {
    await expect(rating.locator(`[data-part="${part}"]`)).toHaveCount(1);
  }

  await page.goto("/artifacts?sort=rating");
  await expect(page.locator(tid("catalog-sort"))).toHaveValue("rating");
  await logout(page);
});
