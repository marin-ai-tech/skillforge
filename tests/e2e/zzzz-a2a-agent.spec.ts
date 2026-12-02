// E2E (a2a-agent-type): an A2A agent on its card and the A2A policy on the admin page. A test agent on 127.0.0.1
// serves reckon 3.221.0's card (tests/fixtures/a2a-agents/reckon-card.json); the registry fetches it. The Overview
// shows the interfaces, the kind of authorization without a value with the line that the registry keeps no tokens, the
// skills and the verdict of the current policy; after the admin removes the address, the verdict says so and the
// snapshot time stays. Negative cases: a policy entry the server refuses keeps the saved list. Each run uses its own
// names and port, so --repeat-each works.
import { test, expect, type Page } from "@playwright/test";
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

async function setPolicy(page: Page, card_origins: string[]) {
  await loginAs(page, "admin");
  const r = await page.request.put("/api/v1/admin/a2a-policy", { data: { card_origins } });
  expect(r.status(), await r.text()).toBe(200);
  await logout(page);
}

test("the A2A section: interfaces, authorization without a value, skills, and the verdict of the current policy", async ({ page }, info) => {
  const NAME = `e2e-a2a-${info.repeatEachIndex}-${Date.now() % 1_000_000}`;
  await page.goto("/");
  await setPolicy(page, [origin]);
  await loginAs(page, "alice");
  const r = await page.request.post("/api/v1/a2a-agents", { data: { name: NAME, card_url: `${origin}/.well-known/agent-card.json` } });
  expect(r.status(), await r.text()).toBe(201);

  await page.goto(`/artifacts/a2a-agent/${NAME}`);
  const card = page.locator(tid("a2a-card"));
  await expect(card.locator(tid("a2a-card-interface"))).toHaveCount(1);
  await expect(card.locator(tid("a2a-card-interface"))).toContainText(`${origin}/a2a/v1`);
  await expect(card.locator(tid("a2a-card-interface"))).toContainText("JSONRPC");
  const auth = card.locator(tid("a2a-card-auth"));
  await expect(auth.locator('[data-kind="http-bearer"]')).toHaveCount(1);
  await expect(auth).toContainText("does not store tokens");
  await expect(card.locator(tid("a2a-card-skill"))).toHaveCount(3);
  await expect(card.locator(tid("a2a-card-skill")).first()).toContainText("Rescue");
  await expect(card.locator(tid("a2a-card-policy"))).toHaveAttribute("data-allowed", "1");
  const fetched = await card.locator(tid("a2a-card-fetched")).textContent();
  await logout(page);

  await setPolicy(page, ["http://172.17.0.1:7710"]);
  await loginAs(page, "alice");
  await page.goto(`/artifacts/a2a-agent/${NAME}`);
  await expect(page.locator(tid("a2a-card-policy"))).toHaveAttribute("data-allowed", "0");
  await expect(page.locator(tid("a2a-card-policy"))).toContainText("card_url");
  await expect(page.locator(tid("a2a-card-fetched"))).toHaveText(fetched ?? "");
  await logout(page);
});

test("the A2A policy panel: a saved entry stays, a refused one shows the server's text and changes nothing", async ({ page }) => {
  await page.goto("/");
  await setPolicy(page, []);
  await loginAs(page, "admin");
  await page.goto("/admin/lifecycle");
  const panel = page.locator(tid("a2a-policy"));
  await expect(panel.locator(tid("a2a-policy-empty"))).toBeVisible();
  await panel.locator(tid("a2a-policy-origins")).fill("http://172.17.0.1:7710");
  await panel.locator(tid("a2a-policy-save")).click();
  await expect(panel.locator(tid("a2a-policy-message"))).toHaveAttribute("role", "status");
  await page.reload();
  await expect(page.locator(tid("a2a-policy-origins"))).toHaveValue("http://172.17.0.1:7710");
  await expect(page.locator(tid("a2a-policy-empty"))).toHaveCount(0);

  await page.locator(tid("a2a-policy-origins")).fill("http://172.17.0.1:7710\nhttp://agents.example.com:7710");
  await page.locator(tid("a2a-policy-save")).click();
  const message = page.locator(tid("a2a-policy-message"));
  await expect(message).toHaveAttribute("role", "alert");
  await expect(message).toContainText("http://");
  await page.reload();
  await expect(page.locator(tid("a2a-policy-origins"))).toHaveValue("http://172.17.0.1:7710");
  await logout(page);
});
