// E2E (release-notes-draft): the publish form offers «Suggest» next to the release notes field only when the dry run
// says the model writes notes (`by_model`); the draft fills the field, a text of the author can be put back, a failed
// draft leaves the field alone. Server answers of the dry run and the draft are set with page.route (the e2e stand has
// no model): the draft answer is held to check the waiting state. Negative cases: no button with `by_model: false`;
// a 429 does not change the field. Each run uses its own names, so --repeat-each works.
import { test, expect, type Page, type Route } from "@playwright/test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loginAs, logout } from "./auth-helpers.ts";

const tid = (id: string) => `[data-testid="${id}"]`;
const DRAFT = "Adds a section about merging PDF files.";

function skillFolder(name: string, body: string): string {
  const dir = join(mkdtempSync(join(tmpdir(), "sf-notes-draft-")), name);
  mkdirSync(dir);
  writeFileSync(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Skill for the release notes draft check.\n---\n\n# ${name}\n\n${body}\n`);
  return dir;
}

async function firstVersion(page: Page, name: string) {
  const md = `---\nname: ${name}\ndescription: Skill for the release notes draft check.\n---\n\n# ${name}\n\nFirst.\n`;
  const r = await page.request.post("/api/v1/artifacts", {
    data: { type: "skill", files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(md).toString("base64") }] },
  });
  expect(r.status(), await r.text()).toBe(201);
}

/** The real dry run with `release_notes.by_model` set as the test needs. */
async function dryRunSays(page: Page, byModel: boolean) {
  await page.route("**/api/v1/artifacts/validate", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.release_notes = { required: !byModel, by_model: byModel };
    await route.fulfill({ response: res, json: body });
  });
}

test("release notes draft: waiting, inserted, own text back, a failed draft keeps the field", async ({ page }, info) => {
  const NAME = `e2e-draft-${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  await page.goto("/");
  await loginAs(page, "alice");
  await firstVersion(page, NAME);
  await dryRunSays(page, true);

  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  const answers: Array<(route: Route) => Promise<void>> = [
    async (route) => {
      await held;
      await route.fulfill({ json: { draft: DRAFT, model: "draft-model" } });
    },
    async (route) => route.fulfill({ json: { draft: DRAFT, model: "draft-model" } }),
    async (route) => route.fulfill({ status: 429, json: { error: "llm_budget_exhausted" } }),
  ];
  const bodies: unknown[] = [];
  await page.route("**/api/v1/artifacts/release-notes/draft", async (route) => {
    bodies.push(route.request().postDataJSON());
    await answers.shift()!(route);
  });

  await page.goto("/publish");
  await page.locator(tid("publish-dir-input")).setInputFiles(skillFolder(NAME, "A second version."));
  await expect(page.locator(tid("publish-summary"))).toContainText(NAME);
  const field = page.locator(tid("publish-changelog"));
  const suggest = page.locator(tid("publish-suggest-notes"));
  await expect(suggest).toBeVisible();
  // The detected type re-runs the dry run; click only once the form is quiet (GitHub CI: a click during the re-render
  // missed the button, no draft request was sent and aria-busy never appeared).
  await page.waitForLoadState("networkidle");

  // Waiting: the answer is held. If no draft request leaves, the failure says what the page showed and logged.
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  const sent = page
    .waitForRequest((r) => r.url().includes("/api/v1/artifacts/release-notes/draft"), { timeout: 10_000 })
    .then(() => true, () => false);
  await suggest.click();
  if (!(await sent)) {
    const shown = await page.locator(`${tid("publish-notes-draft-status")}, ${tid("publish-notes-draft-error")}`).allInnerTexts();
    const button = await suggest.evaluate((b) => b.outerHTML);
    throw new Error(`no draft request after the click; shown: ${JSON.stringify(shown)}; button: ${button}; ${problems.join(" | ")}`);
  }
  await expect(suggest).toHaveAttribute("aria-busy", "true");
  release();
  await expect(field).toHaveValue(DRAFT);
  await expect(field).toBeFocused();
  await expect(page.locator(tid("publish-notes-draft-status"))).toBeVisible();
  await expect(page.locator(tid("publish-notes-draft-undo"))).toHaveCount(0);
  expect(JSON.stringify(bodies[0])).toContain(NAME);

  // The author's own text can be put back.
  await field.fill("My own notes about the second version.");
  await suggest.click();
  await expect(field).toHaveValue(DRAFT);
  await page.locator(tid("publish-notes-draft-undo")).click();
  await expect(field).toHaveValue("My own notes about the second version.");

  // A failed draft leaves the field alone and says why.
  await suggest.click();
  await expect(page.locator(tid("publish-notes-draft-error"))).toBeVisible();
  await expect(field).toHaveValue("My own notes about the second version.");
  await logout(page);
});

test("release notes draft: no Suggest button when the model does not write notes", async ({ page }, info) => {
  const NAME = `e2e-draft-off-${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  await page.goto("/");
  await loginAs(page, "alice");
  await firstVersion(page, NAME);
  await dryRunSays(page, false);
  await page.goto("/publish");
  await page.locator(tid("publish-dir-input")).setInputFiles(skillFolder(NAME, "A second version."));
  await expect(page.locator(tid("publish-summary"))).toContainText(NAME);
  await expect(page.locator(tid("publish-changelog-required"))).toBeVisible();
  await expect(page.locator(tid("publish-suggest-notes"))).toHaveCount(0);
  await logout(page);
});
