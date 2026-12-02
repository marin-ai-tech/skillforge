// E2E (install-commands-by-type): the Install tab of an active artifact whose type is not in the Claude
// Code marketplace shows no marketplace commands and no plugin archive link (it answers 404); the runtime choice with
// its commands or reason and the bundle zip stay. Negative cases: `install-claude-code`, `install-plugin-cmd` and
// `install-download-tgz` absent for an a2a-agent and a rule. The active hook keeps them (install.spec.ts). Each run uses
// its own names and port, so --repeat-each works.
import { test, expect } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loginAs, logout } from "./auth-helpers.ts";
import { ROOT } from "./state.ts";

const tid = (id: string) => `[data-testid="${id}"]`;
const CARD = readFileSync(join(ROOT, "tests", "fixtures", "a2a-agents", "reckon-card.json"), "utf8");
let agent: Server;
let origin = "";

test.beforeAll(async () => {
  agent = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" }).end(CARD.replaceAll("http://127.0.0.1:7710", origin));
  });
  await new Promise<void>((r) => agent.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(agent.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise((r) => agent.close(r));
});

test("Install tab: no marketplace commands for an active a2a-agent and an active rule", async ({ page }, info) => {
  const run = `${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  const AGENT = `e2e-inst-a2a-${run}`;
  const RULE = `e2e-inst-rule-${run}`;
  await page.goto("/");
  await loginAs(page, "admin");
  const policy = await page.request.put("/api/v1/admin/a2a-policy", { data: { card_origins: [origin] } });
  expect(policy.status(), await policy.text()).toBe(200);
  const reg = await page.request.post("/api/v1/a2a-agents", { data: { name: AGENT, card_url: `${origin}/.well-known/agent-card.json` } });
  expect(reg.status(), await reg.text()).toBe(201);
  const text = `---\nname: ${RULE}\ndescription: Keep API answers in one shape.\n---\n\nAnswer errors as { error, message }.\n`;
  const pub = await page.request.post("/api/v1/artifacts", {
    data: { type: "rule", files: [{ path: `rules/${RULE}.md`, content_base64: Buffer.from(text).toString("base64") }] },
  });
  expect(pub.status(), await pub.text()).toBe(201);
  for (const [type, name] of [["a2a-agent", AGENT], ["rule", RULE]]) {
    const t = await page.request.post(`/api/v1/artifacts/${type}/${name}/transitions`, { data: { to: "active", reason: "e2e install by type" } });
    expect(t.status(), await t.text()).toBe(200);
  }

  await page.goto(`/artifacts/a2a-agent/${AGENT}?tab=install`);
  await expect(page.locator(tid("install-runtime-unsupported"))).toContainText("A2A");
  await expect(page.locator(tid("install-download-zip"))).toBeVisible();
  await expect(page.locator(tid("install-claude-code"))).toHaveCount(0);
  await expect(page.locator(tid("install-plugin-cmd"))).toHaveCount(0);
  await expect(page.locator(tid("install-download-tgz"))).toHaveCount(0);
  await expect(page.locator(tid("install-not-active"))).toHaveCount(0);

  await page.goto(`/artifacts/rule/${RULE}?tab=install`);
  await expect(page.locator(tid("install-runtime-select"))).toBeVisible();
  await expect(page.locator(tid("install-download-zip"))).toBeVisible();
  await expect(page.locator(tid("install-claude-code"))).toHaveCount(0);
  await expect(page.locator(tid("install-plugin-cmd"))).toHaveCount(0);
  await expect(page.locator(tid("install-download-tgz"))).toHaveCount(0);
  await logout(page);
});
