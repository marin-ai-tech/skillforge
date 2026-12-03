// E2E (version-release-notes): the Versions tab shows each version's notes; comparing two versions lists the notes of
// the versions after the first up to the second; the owner can edit notes, a viewer cannot. Negative cases: the notes
// of the starting version are not in the comparison; no edit control for a viewer. The model mark is covered by the
// API test (the e2e stand has no model). The publish form checks a next version without notes, asks for them and
// says why the button is off. Each run uses its own names, so --repeat-each works.
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loginAs, logout } from "./auth-helpers.ts";

const tid = (id: string) => `[data-testid="${id}"]`;

/** A skill folder for the publish form's folder picker (a single pasted .md is detected as a command). */
function skillFolder(name: string, body: string): string {
  const dir = join(mkdtempSync(join(tmpdir(), "sf-notes-form-")), name);
  mkdirSync(dir);
  writeFileSync(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Skill for the release notes form check.\n---\n\n# ${name}\n\n${body}\n`);
  return dir;
}

async function publish(page: Page, name: string, version: string, changelog?: string) {
  const md = `---\nname: ${name}\ndescription: Skill for the release notes e2e check.\n---\n\n# ${name}\n\nVersion ${version}.\n`;
  const r = await page.request.post("/api/v1/artifacts", {
    data: { type: "skill", version, ...(changelog ? { changelog } : {}), files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(md).toString("base64") }] },
  });
  expect(r.status(), await r.text()).toBe(201);
}

test("release notes: shown per version, listed between two versions, edited by the owner only", async ({ page }, info) => {
  const NAME = `e2e-notes-${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  await page.goto("/");
  await loginAs(page, "alice");
  await publish(page, NAME, "0.1.0", "First notes NOTE-A of the skill.");
  await publish(page, NAME, "0.2.0", "Second notes NOTE-B adds forms.");
  await publish(page, NAME, "0.3.0", "Third notes NOTE-C adds merging.");

  await page.goto(`/artifacts/skill/${NAME}?tab=versions`);
  const notes = page.locator(tid("version-notes"));
  await expect(notes.filter({ hasText: "NOTE-C" })).toBeVisible();
  await expect(notes.filter({ hasText: "NOTE-B" })).toBeVisible();

  await page.locator(tid("version-compare")).locator("summary").click();
  await page.locator(tid("compare-from")).selectOption("0.1.0");
  await page.locator(tid("compare-to")).selectOption("0.3.0");
  const between = page.locator(tid("compare-notes"));
  await expect(between).toContainText("NOTE-C");
  await expect(between).toContainText("NOTE-B");
  await expect(between).not.toContainText("NOTE-A");

  await expect(page.locator(tid("version-notes-edit")).first()).toBeVisible();
  await logout(page);

  await loginAs(page, "bob");
  await page.goto(`/artifacts/skill/${NAME}?tab=versions`);
  await expect(page.locator(tid("version-notes")).first()).toBeVisible();
  await expect(page.locator(tid("version-notes-edit"))).toHaveCount(0);
  await logout(page);
});

test("publish form: a next version without notes is checked, the field is required, the button says why", async ({ page }, info) => {
  const NAME = `e2e-notes-form-${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  await page.goto("/");
  await loginAs(page, "alice");
  await publish(page, NAME, "0.1.0");

  await page.goto("/publish");
  await page.locator(tid("publish-dir-input")).setInputFiles(skillFolder(NAME, "A second version."));

  // The dry run answers without notes: the summary is there (a skill, the next version), no refusal.
  await expect(page.locator(tid("publish-summary"))).toContainText(NAME);
  await expect(page.locator(tid("publish-summary"))).toContainText("skill");
  await expect(page.locator(tid("publish-summary"))).toContainText("0.1.1");
  await expect(page.getByText("release_notes_required")).toHaveCount(0);

  const field = page.locator(tid("publish-changelog"));
  await expect(field).toHaveAttribute("aria-required", "true");
  await expect(page.locator(tid("publish-changelog-required"))).toBeVisible();
  const submit = page.locator(tid("publish-submit"));
  await expect(submit).toBeDisabled();
  await expect(page.locator(tid("publish-submit-reason"))).toBeVisible();

  await field.fill("short");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await field.fill("Adds a second section about forms.");
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(tid("publish-submit-reason"))).toHaveCount(0);
  await expect(submit).toBeEnabled();
  await submit.click();
  // A successful publish opens the artifact page (`publish-result` is the dry-run block of the form, not the outcome).
  await expect(page).toHaveURL(new RegExp(`/artifacts/skill/${NAME}$`));

  await page.goto(`/artifacts/skill/${NAME}?tab=versions`);
  await expect(page.locator(tid("version-notes")).filter({ hasText: "Adds a second section about forms." })).toBeVisible();

  // Negative: a first version is not asked for notes and nothing blocks the button because of them.
  await page.goto("/publish");
  await page.locator(tid("publish-dir-input")).setInputFiles(skillFolder(`${NAME}-new`, "First."));
  await expect(page.locator(tid("publish-summary"))).toContainText(`${NAME}-new`);
  await expect(page.locator(tid("publish-summary"))).toContainText("0.1.0");
  await expect(page.locator(tid("publish-changelog-required"))).toHaveCount(0);
  await expect(page.locator(tid("publish-submit-reason"))).toHaveCount(0);
  await logout(page);
});
