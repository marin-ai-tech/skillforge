// E2E (navigation-menu): the header in task order and the user menu as grouped disclosure navigation with an
// «Administration» branch. Oracle for «every page is reachable from the menu»: ROUTES of the web app, not the menu's
// own list. For each role every route without parameters that the role may open has a link in the header or in the
// menu (branch expanded); a route the role may not open has none. Negative cases: no admin branch for non-admins,
// links of a collapsed branch are not in the Tab order, no pair of menu items shares a line, no item is out of reach
// in a low window or at 320 px.
import { test, expect, type Page } from "@playwright/test";
import { loginAs, logout, USERS } from "./auth-helpers.ts";
import { ROUTES } from "../../packages/web/src/app/routes.ts";

const tid = (id: string) => `[data-testid="${id}"]`;
type Who = keyof typeof USERS;

// Reached from pages, not from the menu: a template with a parameter, the start page, sign-in and the help splat.
const NOT_IN_MENU: Record<string, string> = {
  "/": "the brand link and the start page",
  "/login": "the sign-in button for anonymous visitors",
  "/help/*": "topics are links of the help page",
  "*": "not found",
};
const STATIC = ROUTES.filter((r) => !r.includes(":") && !(r in NOT_IN_MENU));

const ALL = ["/artifacts", "/metrics", "/news", "/help", "/teams", "/me", "/me/tokens", "/me/password", "/me/agents", "/packs", "/me/notifications"];
const CONTRIBUTOR = [...ALL, "/publish", "/import"];
const REVIEWER = [...CONTRIBUTOR, "/lifecycle", "/start"];
const ALLOWED: Record<Who, string[]> = {
  bob: ALL,
  alice: CONTRIBUTOR,
  rita: REVIEWER,
  admin: STATIC.slice(),
};

async function openMenu(page: Page) {
  await page.locator(tid("nav-user")).click();
  await expect(page.locator(tid("user-menu"))).toBeVisible();
}

async function expandAdmin(page: Page) {
  const branch = page.locator(tid("menu-admin-group"));
  if ((await branch.getAttribute("aria-expanded")) !== "true") await branch.click();
  await expect(branch).toHaveAttribute("aria-expanded", "true");
}

async function hrefs(page: Page): Promise<Set<string>> {
  const list = await page.locator("header a[href]").evaluateAll((els) => els.map((e) => new URL((e as HTMLAnchorElement).href).pathname));
  return new Set(list);
}

for (const who of ["bob", "alice", "rita", "admin"] as const) {
  test(`every page the ${USERS[who].role} may open is in the header or the menu, and no other`, async ({ page }) => {
    await page.goto("/");
    await loginAs(page, who);
    await page.goto("/artifacts");
    await openMenu(page);
    if (who === "admin") await expandAdmin(page);
    else await expect(page.locator(tid("menu-admin-group"))).toHaveCount(0);
    const links = await hrefs(page);
    for (const route of STATIC) {
      const allowed = ALLOWED[who].includes(route);
      expect(links.has(route), `${who}: ${route} ${allowed ? "has no link" : "must not have a link"}`).toBe(allowed);
    }
    await logout(page);
  });
}

test("header sections in task order, for the admin and for an anonymous visitor", async ({ page }) => {
  const ORDER = ["nav-catalog", "nav-publish", "nav-teams", "nav-metrics", "nav-news", "nav-start", "nav-help"];
  const seen = () =>
    page.locator("header [data-testid]").evaluateAll(
      (els, ids) => els.map((e) => e.getAttribute("data-testid")).filter((id) => (ids as string[]).includes(id ?? "")),
      ORDER,
    );
  await page.goto("/");
  await expect(page.locator(tid("nav-login"))).toBeVisible();
  expect(await seen()).toEqual(["nav-catalog", "nav-metrics", "nav-news", "nav-help"]);
  await loginAs(page, "admin");
  await page.goto("/metrics");
  await expect(page.locator(tid("nav-user"))).toBeVisible();
  expect(await seen()).toEqual(ORDER);
  await expect(page.locator(tid("nav-metrics"))).toHaveAttribute("aria-current", "page");
  await logout(page);
});

test("the admin branch: collapsed outside the admin pages and out of the Tab order, expanded on them, current page marked", async ({ page }) => {
  await page.goto("/");
  await loginAs(page, "admin");
  await page.goto("/artifacts");
  await openMenu(page);
  const menu = page.locator(tid("user-menu"));
  expect(await menu.evaluate((e) => e.getAttribute("role"))).not.toBe("menu");
  await expect(page.locator(tid("menu-admin-group"))).toHaveAttribute("aria-expanded", "false");
  await expect(menu.locator(tid("menu-backups"))).toBeHidden();
  await expect(menu.locator("a, button").first()).toHaveAttribute("data-testid", "menu-me");

  // Tab from the menu button walks the visible items to Sign out and never lands in the collapsed branch.
  await page.locator(tid("nav-user")).focus();
  const walked: string[] = [];
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab");
    const id = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "");
    walked.push(id);
    if (id === "nav-logout") break;
  }
  expect(walked).toContain("menu-admin-group");
  expect(walked).toContain("nav-logout");
  expect(walked).not.toContain("menu-backups");
  expect(walked).not.toContain("menu-admin-lifecycle");

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(page.locator(tid("nav-user"))).toBeFocused();

  await openMenu(page);
  await expandAdmin(page);
  await page.locator(tid("menu-admin-lifecycle")).click();
  await expect(page).toHaveURL(/\/admin\/lifecycle$/);
  await openMenu(page);
  await expect(page.locator(tid("menu-admin-group"))).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(tid("menu-admin-lifecycle"))).toHaveAttribute("aria-current", "page");
  await expect(page.locator(tid("menu-admin-lifecycle"))).toHaveText("Registry policies");
  await expect(page.locator(tid("menu-admin-agents"))).toHaveText("Server agents");
  await expect(page.locator(tid("menu-agents"))).toHaveText("My agents");
  await logout(page);
});

test("menu items never share a line", async ({ page }) => {
  await page.goto("/");
  await loginAs(page, "admin");
  await page.goto("/artifacts");
  await openMenu(page);
  await expandAdmin(page);
  const boxes = await page.locator(`${tid("user-menu")} a, ${tid("user-menu")} button`).evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { id: e.getAttribute("data-testid"), top: r.top, bottom: r.bottom };
    }),
  );
  expect(boxes.length).toBeGreaterThanOrEqual(20);
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i].top, `${boxes[i].id} shares a line with ${boxes[i - 1].id}`).toBeGreaterThanOrEqual(boxes[i - 1].bottom - 1);
  }
  await logout(page);
});

for (const size of [{ width: 1280, height: 600 }, { width: 320, height: 640 }]) {
  test(`every menu item is reachable by Tab and fully in view at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await loginAs(page, "admin");
    await page.goto("/admin/users");
    await openMenu(page);
    await expect(page.locator(tid("menu-admin-group"))).toHaveAttribute("aria-expanded", "true");
    await page.locator(tid("nav-user")).focus();
    let reachedLogout = false;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const r = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement | null;
        if (!e || !e.closest('[data-testid="user-menu"]')) return null;
        const b = e.getBoundingClientRect();
        return { id: e.getAttribute("data-testid"), top: b.top, bottom: b.bottom, left: b.left, right: b.right };
      });
      if (!r) continue;
      expect(r.top, `${r.id} above the window`).toBeGreaterThanOrEqual(0);
      expect(r.bottom, `${r.id} below the window`).toBeLessThanOrEqual(size.height);
      expect(r.left, `${r.id} left of the window`).toBeGreaterThanOrEqual(0);
      expect(r.right, `${r.id} right of the window`).toBeLessThanOrEqual(size.width);
      if (r.id === "nav-logout") {
        reachedLogout = true;
        break;
      }
    }
    expect(reachedLogout, "Tab reaches Sign out inside the menu").toBe(true);
    await logout(page);
  });
}

test("the way to the A2A policy: Registry policies, then A2A in the table of contents, heading not under the header", async ({ page }) => {
  await page.goto("/");
  await loginAs(page, "admin");
  await page.goto("/artifacts");
  await openMenu(page);
  await expandAdmin(page);
  await page.locator(tid("menu-admin-lifecycle")).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Registry policies/);
  const toc = page.locator(tid("policies-toc"));
  for (const name of ["Security", "MCP", "A2A", "Quality rubric", "Lifecycle"]) {
    await expect(toc.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await toc.getByRole("link", { name: "A2A", exact: true }).click();
  const heading = page.getByRole("heading", { name: "A2A agents policy" });
  await expect(heading).toBeInViewport();
  const headerBottom = await page.locator("header").evaluate((e) => e.getBoundingClientRect().bottom);
  const top = await heading.evaluate((e) => e.getBoundingClientRect().top);
  expect(top, "the heading is not hidden under the sticky header").toBeGreaterThanOrEqual(headerBottom);
  await logout(page);
});

// UX audit of the merged menu (another model, 02.12.2026): leaving the menu by Tab closes it; group labels are not
// page headings; aria-controls names an element that exists; the current item is marked on a nested page too; the
// table of contents moves focus to the panel it opens.
test("menu: Tab out closes it, no headings inside, aria-controls only while open, nested page marked", async ({ page }) => {
  await page.goto("/");
  await loginAs(page, "admin");
  await page.goto("/artifacts");
  const button = page.locator(tid("nav-user"));
  expect(await button.getAttribute("aria-controls")).toBeNull();
  await openMenu(page);
  const menu = page.locator(tid("user-menu"));
  expect(await button.getAttribute("aria-controls")).toBe(await menu.getAttribute("id"));
  await expect(menu.locator("h1, h2, h3, h4, h5, h6, [role=heading]")).toHaveCount(0);
  await expect(menu.locator("ul[aria-labelledby]").first()).toBeVisible();

  await page.locator(tid("nav-logout")).focus();
  await page.keyboard.press("Tab");
  await expect(menu).toBeHidden();

  await page.goto("/me/agents/e2e-no-such-agent");
  await openMenu(page);
  await expect(page.locator(tid("menu-agents"))).toHaveAttribute("aria-current", "page");
  await expect(page.locator(tid("menu-me"))).not.toHaveAttribute("aria-current", "page");
  await logout(page);
});

test("policies table of contents: links are 24 px targets and move focus to the panel", async ({ page }) => {
  await page.goto("/");
  await loginAs(page, "admin");
  await page.goto("/admin/lifecycle");
  const toc = page.locator(tid("policies-toc"));
  const links = toc.getByRole("link");
  for (const h of await links.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
    expect(h).toBeGreaterThanOrEqual(24);
  }
  await toc.getByRole("link", { name: "A2A", exact: true }).click();
  const focusedId = await page.evaluate(() => document.activeElement?.id ?? "");
  expect(focusedId).toBe("policies-a2a");
  await logout(page);
});
