// E2E (fix-help-tip-covers-trigger): a help tip never covers the control it explains and stays inside the window.
// GitHub CI: the «Suggest» button of the publish form sat near the bottom of the window, its tip opened above it with a
// guessed height (96 px) while the real tip is taller, the tip's «Learn more» link (pointer-events: auto) landed on the
// button, and the click went to the link — no draft request left. The width was guessed too (280 px, the tip is up to
// 320 px). The button is put at the bottom edge and at the right edge of the window on purpose, then hovered as a mouse
// does before a click. Negative case: the tip is shown (the fix must not hide it), and the point under the mouse is the
// button, not the tip. Each run uses its own names, so --repeat-each works.
import { test, expect, type Locator, type Page } from "@playwright/test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loginAs, logout } from "./auth-helpers.ts";

const tid = (id: string) => `[data-testid="${id}"]`;
type Box = { x: number; y: number; width: number; height: number };

function skillFolder(name: string): string {
  const dir = join(mkdtempSync(join(tmpdir(), "sf-help-tip-")), name);
  mkdirSync(dir);
  writeFileSync(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Skill for the help tip check.\n---\n\n# ${name}\n\nSecond.\n`);
  return dir;
}

/** The publish form with the «Suggest» button and its long tip, signed in as alice. */
async function suggestButton(page: Page, name: string): Promise<Locator> {
  await page.goto("/");
  await loginAs(page, "alice");
  const md = `---\nname: ${name}\ndescription: Skill for the help tip check.\n---\n\n# ${name}\n\nFirst.\n`;
  const r = await page.request.post("/api/v1/artifacts", {
    data: { type: "skill", files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(md).toString("base64") }] },
  });
  expect(r.status(), await r.text()).toBe(201);
  // The e2e stand has no model: the dry run is told the model writes notes, so the Suggest button with its tip shows.
  await page.route("**/api/v1/artifacts/validate", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.release_notes = { required: false, by_model: true };
    await route.fulfill({ response: res, json: body });
  });
  await page.goto("/publish");
  await page.locator(tid("publish-dir-input")).setInputFiles(skillFolder(name));
  const suggest = page.locator(tid("publish-suggest-notes"));
  await expect(suggest).toBeVisible();
  await page.waitForLoadState("networkidle");
  return suggest;
}

function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test("a help tip opened over a button at the bottom of the window does not cover the button", async ({ page }, info) => {
  const suggest = await suggestButton(page, `e2e-tip-${info.repeatEachIndex}-${Date.now() % 1_000_000}`);

  // The button's bottom edge a few pixels above the bottom of the window: no room for the tip below it.
  // (The page may be too short to scroll, so the window height is fitted to the button instead.)
  await page.evaluate(() => window.scrollTo(0, 0));
  const bottom = await suggest.evaluate((b) => Math.ceil(b.getBoundingClientRect().bottom));
  await page.setViewportSize({ width: page.viewportSize()!.width, height: bottom + 4 });
  await suggest.evaluate((b) => window.scrollBy(0, b.getBoundingClientRect().bottom - (window.innerHeight - 4)));
  const box = (await suggest.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(page.viewportSize()!.height - 40);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await expect(page.locator(tid("help-tip"))).toBeVisible();

  const under = await page.evaluate(
    ([px, py]) => {
      const el = document.elementFromPoint(px!, py!);
      return el?.closest('[data-testid="publish-suggest-notes"]') ? "button" : (el?.outerHTML.slice(0, 160) ?? "nothing");
    },
    [x, y],
  );
  expect(under, "the point under the mouse belongs to the button, not to its tip").toBe("button");

  const tip = (await page.locator(tid("help-tip")).boundingBox())!;
  expect(overlap(tip, box), `tip ${JSON.stringify(tip)} must not cover button ${JSON.stringify(box)}`).toBe(false);
  await logout(page);
});

test("a long help tip of a control at the right edge of the window stays inside the window", async ({ page }, info) => {
  const suggest = await suggestButton(page, `e2e-tip-right-${info.repeatEachIndex}-${Date.now() % 1_000_000}`);
  // The button's tip wrapper is pinned to the right edge: a long tip (up to 320 px) has to move left to fit.
  await suggest.evaluate((b) => {
    Object.assign(b.parentElement!.style, { position: "fixed", right: "4px", top: "200px" });
  });
  const box = (await suggest.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x + box.width).toBeGreaterThan(width - 20);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const tip = page.locator(tid("help-tip"));
  await expect(tip).toBeVisible();
  const t = (await tip.boundingBox())!;
  expect(t.x, "left edge inside the window").toBeGreaterThanOrEqual(0);
  expect(t.x + t.width, `tip ${JSON.stringify(t)} inside a ${width}px window`).toBeLessThanOrEqual(width);
  expect(overlap(t, box), `tip ${JSON.stringify(t)} must not cover the button ${JSON.stringify(box)}`).toBe(false);
  await logout(page);
});

test("a tip shown again on the same control before it hides is visible", async ({ page }) => {
  // The tip hides 200 ms after the mouse leaves; coming back sooner shows it again on the same control — it must not
  // stay hidden while it is still mounted (the measured placement must run again for every show).
  await page.goto("/");
  const toggle = page.locator(tid("theme-toggle"));
  await expect(toggle).toBeVisible();
  const box = (await toggle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const tip = page.locator(tid("help-tip"));
  await page.mouse.move(x, y);
  await expect(tip).toBeVisible();
  await page.mouse.move(x, y + 300);
  await page.mouse.move(x, y);
  await page.waitForTimeout(400);
  await expect(tip).toBeVisible();
});
