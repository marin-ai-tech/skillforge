// E2E (session-records): the metrics panel of a skill compares sessions with the skill and without it per agent and
// model — shares only with 20 sessions and 3 people on each side, «Not enough data» otherwise, and the line that this is
// a link, not a cause. My space shows a person's own records and, without records, the command that sends them; the
// delete dialog names session records. Negative cases: no shares for a pair below the threshold; no comparison block
// for a skill without records. Each run uses its own names and models, so --repeat-each works.
import { test, expect, type Page } from "@playwright/test";
import { loginAs, logout } from "./auth-helpers.ts";

const tid = (id: string) => `[data-testid="${id}"]`;
let n = 0;
const key = () => (0x5ec000 + (Date.now() % 100_000) * 64 + ++n).toString(16).padStart(32, "0");

async function records(page: Page, source: string, list: object[]) {
  const r = await page.request.post("/api/v1/me/session-records", { data: { source, records: list } });
  expect(r.status(), await r.text()).toBe(200);
  expect((await r.json()).accepted, "accepted").toBe(list.length);
}

test("session records: the comparison on the metrics panel, own records in My space, the delete dialog", async ({ page }, info) => {
  const run = `${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  const NAME = `e2e-records-${run}`;
  const QUIET = `e2e-records-quiet-${run}`;
  const M1 = `e2e-cmp-a-${run}`;
  const M2 = `e2e-cmp-b-${run}`;
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const rec = (model: string, skills: object[], outcome: string) => ({ session_key: key(), started_at: at, duration_s: 300, turns: 2, model, skills, outcome, failed_checks: 0 });
  const withSkill = [{ name: NAME, basis: "invoked" }];

  await page.goto("/");
  await loginAs(page, "alice");
  for (const name of [NAME, QUIET]) {
    const md = `---\nname: ${name}\ndescription: Skill for the session records e2e check.\n---\n\n# ${name}\n\nBody.\n`;
    const r = await page.request.post("/api/v1/artifacts", { data: { type: "skill", files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(md).toString("base64") }] } });
    expect(r.status(), await r.text()).toBe(201);
  }
  await logout(page);

  // Claude Code, model M1: 21 sessions with the skill (all pass) and 21 without (alice pass, bob and rita fail), three
  // people on each side. OpenCode, model M2: with the skill by three people, without it by two only.
  for (const [who, withoutOutcome] of [["alice", "pass"], ["bob", "fail"], ["rita", "fail"]] as const) {
    await loginAs(page, who);
    await records(page, "claude-code", [
      ...Array.from({ length: 7 }, () => rec(M1, withSkill, "pass")),
      ...Array.from({ length: 7 }, () => rec(M1, [], withoutOutcome)),
    ]);
    await records(page, "opencode", [
      ...Array.from({ length: 7 }, () => rec(M2, withSkill, "pass")),
      ...(who === "rita" ? [] : Array.from({ length: 11 }, () => rec(M2, [], "fail"))),
    ]);
    await logout(page);
  }

  await loginAs(page, "alice");
  await page.goto(`/artifacts/skill/${NAME}?tab=metrics`);
  const block = page.locator(tid("metrics-comparison"));
  await expect(block.getByRole("table", { name: "Sessions with the skill and without it" })).toBeVisible();
  const cc = block.locator(tid("metrics-comparison-row")).filter({ hasText: M1 });
  await expect(cc.locator('[data-col="with-sessions"]')).toHaveText("21");
  await expect(cc.locator('[data-col="with-green"]')).toHaveText("100%");
  await expect(cc.locator('[data-col="without-green"]')).toHaveText("33%");
  const oc = block.locator(tid("metrics-comparison-row")).filter({ hasText: M2 });
  await expect(oc.locator('[data-col="with-green"]')).toContainText("Not enough data");
  await expect(oc.locator('[data-col="without-green"]')).not.toContainText("%");
  await expect(block).toContainText("a link, not a cause");

  await page.goto(`/artifacts/skill/${QUIET}?tab=metrics`);
  await expect(page.locator(tid("metrics-comparison"))).toHaveCount(0);

  await page.goto("/me");
  const mine = page.locator(tid("me-session-records"));
  await expect(mine).toBeVisible();
  await expect(mine).toContainText("Claude Code");
  await page.locator(tid("me-sessions-delete")).click();
  await expect(page.getByRole("dialog")).toContainText("session records");
  await page.keyboard.press("Escape");
  await logout(page);

  await loginAs(page, "admin");
  await page.goto("/me");
  await expect(page.locator(tid("me-session-records-empty"))).toContainText("--include-sessions");
  await logout(page);
});
