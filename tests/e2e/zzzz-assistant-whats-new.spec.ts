// E2E (assistant-whats-new): from the Versions tab a person opens the help assistant about this artifact; the chat
// shows the context and the question button sends `artifact` with the question. «What's new for my agents» on My
// agents opens onboarding. The assistant status and the chat stream are set with page.route (the e2e stand has no
// model). Negative cases: with the assistant off there are no links. Each run uses its own names, so --repeat-each works.
import { test, expect, type Page } from "@playwright/test";
import { loginAs, logout } from "./auth-helpers.ts";

const tid = (id: string) => `[data-testid="${id}"]`;

async function publishSkill(page: Page, name: string) {
  const md = `---\nname: ${name}\ndescription: Skill for the assistant what's new check.\n---\n\n# ${name}\n\nBody.\n`;
  const r = await page.request.post("/api/v1/artifacts", {
    data: { type: "skill", files: [{ path: `${name}/SKILL.md`, content_base64: Buffer.from(md).toString("base64") }] },
  });
  expect(r.status(), await r.text()).toBe(201);
  return md;
}

async function assistantStatus(page: Page, available: boolean) {
  await page.route("**/api/v1/assistant/status", (route) =>
    route.fulfill({ json: available ? { available: true, remaining_today: null } : { available: false, reason: "disabled" } }),
  );
}

test("what's new: from the Versions tab to the assistant with the artifact as context", async ({ page }, info) => {
  const NAME = `e2e-whatsnew-${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  await page.goto("/");
  await loginAs(page, "alice");
  await publishSkill(page, NAME);
  await assistantStatus(page, true);
  const sent: Array<{ artifact?: string; messages?: Array<{ content: string }> }> = [];
  await page.route("**/api/v1/assistant/chat", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: 'event: delta\ndata: {"text":"Version notes say little."}\n\nevent: done\ndata: {"usage":{}}\n\n',
    });
  });

  await page.goto(`/artifacts/skill/${NAME}?tab=versions`);
  await page.locator(tid("artifact-ask-whats-new")).click();
  await expect(page).toHaveURL(/assistant=consult/);
  await expect(page.locator(tid("assistant-artifact-context"))).toContainText(`skill/${NAME}`);
  await page.locator(tid("assistant-ask-whats-new")).click();
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  const last = sent.at(-1)!;
  expect(last.artifact).toBe(`skill/${NAME}`);
  expect(last.messages?.at(-1)?.content.trim().length ?? 0).toBeGreaterThan(0);
  await logout(page);
});

test("what's new: My agents opens onboarding; with the assistant off there are no links", async ({ page }, info) => {
  const NAME = `e2e-whatsnew-agent-${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  await page.goto("/");
  await loginAs(page, "alice");
  const md = await publishSkill(page, NAME);
  const put = await page.request.put(`/api/v1/me/agents/e2e-wn-${info.repeatEachIndex}`, {
    data: { runtime: "claude-code", files: [{ path: `skills/${NAME}/SKILL.md`, content_base64: Buffer.from(md).toString("base64") }] },
  });
  expect(put.ok(), await put.text()).toBe(true);

  await assistantStatus(page, true);
  await page.goto("/me/agents");
  await page.locator(tid("me-agents-whats-new")).click();
  await expect(page).toHaveURL(/assistant=onboarding/);

  await page.unroute("**/api/v1/assistant/status");
  await assistantStatus(page, false);
  await page.goto("/me/agents");
  await expect(page.getByText(`e2e-wn-${info.repeatEachIndex}`).first()).toBeVisible();
  await expect(page.locator(tid("me-agents-whats-new"))).toHaveCount(0);
  await page.goto(`/artifacts/skill/${NAME}?tab=versions`);
  await expect(page.locator(tid("detail-version"))).toBeVisible();
  await expect(page.locator(tid("artifact-ask-whats-new"))).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await logout(page);
});
