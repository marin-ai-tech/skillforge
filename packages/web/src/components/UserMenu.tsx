import { useEffect, useRef, useState, type FocusEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { logout, type MeUser } from "../api/client.ts";
import { roleAtLeast } from "../lib/auth.tsx";
import { navCurrent } from "../lib/nav-current.ts";
import { STR } from "../lib/strings.ts";
import { HelpTip } from "./HelpTip.tsx";
import type { Action } from "../help/registry.ts";

type Props = { user: MeUser };

const ADMIN_LS = "sf.menu.admin";

type MenuItem = {
  id: Action;
  to: string;
  label: string;
  minRole?: MeUser["role"];
  hideLocal?: boolean;
};

type MenuGroup = { headingId: string; heading: string; items: MenuItem[] };

function readAdminOpen(): boolean {
  try {
    return localStorage.getItem(ADMIN_LS) === "true";
  } catch {
    return false;
  }
}

function writeAdminOpen(open: boolean): void {
  try {
    localStorage.setItem(ADMIN_LS, String(open));
  } catch {
    /* ignore quota / private mode */
  }
}

function visibleItems(items: MenuItem[], role: MeUser["role"], localMode: boolean): MenuItem[] {
  return items.filter((item) => {
    if (item.hideLocal && localMode) return false;
    if (item.minRole && !roleAtLeast(role, item.minRole)) return false;
    return true;
  });
}

const ITEM_CLASS =
  "block w-full border-l-2 px-3 py-1.5 text-left text-sm no-underline hover:bg-surface-2";

function itemClass(current: boolean): string {
  return current
    ? `${ITEM_CLASS} border-accent font-semibold text-ink`
    : `${ITEM_CLASS} border-transparent text-ink-2`;
}

function MenuLink({
  item,
  current,
  onNavigate,
}: {
  item: MenuItem;
  current: boolean;
  onNavigate: () => void;
}) {
  return (
    <li>
      <HelpTip action={item.id}>
        <Link
          to={item.to}
          data-testid={item.id}
          aria-current={current ? "page" : undefined}
          className={itemClass(current)}
          onClick={onNavigate}
        >
          {item.label}
        </Link>
      </HelpTip>
    </li>
  );
}

function MenuSection({
  headingId,
  heading,
  items,
  pathname,
  onNavigate,
}: {
  headingId: string;
  heading: string;
  items: MenuItem[];
  pathname: string;
  onNavigate: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <div
        id={headingId}
        className="px-3 pt-2 pb-1 text-xs font-medium uppercase tracking-wide text-muted"
      >
        {heading}
      </div>
      <ul aria-labelledby={headingId} className="m-0 list-none p-0">
        {items.map((item) => (
          <MenuLink
            key={item.id}
            item={item}
            current={navCurrent(pathname, item.to)}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </div>
  );
}

function AdminBranch({
  pathname,
  open,
  onToggle,
  onNavigate,
  groups,
}: {
  pathname: string;
  open: boolean;
  onToggle: () => void;
  onNavigate: () => void;
  groups: MenuGroup[];
}) {
  return (
    <section aria-labelledby="user-menu-admin-group">
      <HelpTip action="menu-admin-group">
        <button
          type="button"
          id="user-menu-admin-group"
          data-testid="menu-admin-group"
          aria-expanded={open}
          aria-controls="user-menu-admin"
          className="block w-full px-3 py-1.5 text-left text-sm font-medium text-ink-2 hover:bg-surface-2"
          onClick={onToggle}
        >
          {STR.ui.userMenu.groupAdmin}
        </button>
      </HelpTip>
      <div id="user-menu-admin" hidden={!open}>
        {groups.map((group) => (
          <MenuSection
            key={group.headingId}
            headingId={group.headingId}
            heading={group.heading}
            items={group.items}
            pathname={pathname}
            onNavigate={onNavigate}
          />
        ))}
      </div>
    </section>
  );
}

export function UserMenu({ user }: Props) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const [adminOpen, setAdminOpen] = useState(
    () => pathname.startsWith("/admin/") || readAdminOpen(),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const pointerInsideRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const localMode = user.username === "local";

  useEffect(() => {
    if (pathname.startsWith("/admin/")) setAdminOpen(true);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onDown = (e: MouseEvent) => {
      const inside = !!rootRef.current?.contains(e.target as Node);
      pointerInsideRef.current = inside;
      if (!inside) setOpen(false);
    };
    const onUp = () => {
      pointerInsideRef.current = false;
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("mouseup", onUp);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("mouseup", onUp);
    };
  }, [open]);

  async function onLogout() {
    setOpen(false);
    try {
      await logout();
    } catch {
      /* ignore */
    }
    await queryClient.invalidateQueries({ queryKey: ["me"] });
    navigate("/");
  }

  function toggleAdmin() {
    setAdminOpen((v) => {
      const next = !v;
      writeAdminOpen(next);
      return next;
    });
  }

  const close = () => setOpen(false);

  function onRootBlur(e: FocusEvent<HTMLDivElement>) {
    const next = e.relatedTarget as Node | null;
    if (next == null && pointerInsideRef.current) return;
    if (!e.currentTarget.contains(next)) setOpen(false);
  }
  const U = STR.ui.userMenu;
  const mine = visibleItems(
    [
      { id: "menu-me", to: "/me", label: STR.nav.menuMe },
      { id: "menu-agents", to: "/me/agents", label: U.agents },
      { id: "menu-tokens", to: "/me/tokens", label: STR.nav.menuTokens },
      { id: "menu-password", to: "/me/password", label: STR.nav.menuPassword, hideLocal: true },
    ],
    user.role,
    localMode,
  );
  const work = visibleItems(
    [
      { id: "menu-packs", to: "/packs", label: U.packs },
      { id: "menu-import", to: "/import", label: STR.nav.menuImport, minRole: "contributor" },
      { id: "menu-lifecycle", to: "/lifecycle", label: STR.nav.menuLifecycle, minRole: "reviewer" },
    ],
    user.role,
    localMode,
  );
  const adminGroups: MenuGroup[] = [
    {
      headingId: "user-menu-sub-people",
      heading: U.subPeople,
      items: [
        { id: "menu-admin", to: "/admin/users", label: STR.nav.menuAdmin },
        { id: "menu-admin-audit", to: "/admin/audit", label: U.audit },
      ],
    },
    {
      headingId: "user-menu-sub-policies",
      heading: U.subPolicies,
      items: [
        { id: "menu-admin-lifecycle", to: "/admin/lifecycle", label: STR.nav.menuAdminLifecycle },
        { id: "menu-admin-agents", to: "/admin/agents", label: U.agentsAdmin },
        { id: "menu-plugins", to: "/admin/plugins", label: U.plugins },
        { id: "menu-admin-assistant", to: "/admin/assistant", label: U.assistant },
      ],
    },
    {
      headingId: "user-menu-sub-reports",
      heading: U.subReports,
      items: [
        { id: "menu-admin-report", to: "/admin/report", label: U.report },
        { id: "menu-admin-inventory", to: "/admin/inventory", label: U.inventory },
      ],
    },
    {
      headingId: "user-menu-sub-distribution",
      heading: U.subDistribution,
      items: [
        { id: "menu-admin-rollout", to: "/admin/rollout", label: U.rollout },
        { id: "menu-admin-harvest", to: "/admin/harvest", label: U.harvest },
      ],
    },
    {
      headingId: "user-menu-sub-maintenance",
      heading: U.subMaintenance,
      items: [{ id: "menu-backups", to: "/admin/backups", label: STR.nav.menuBackups }],
    },
  ];

  const logoutBtn = (inMenu: boolean) => (
    <HelpTip action="nav-logout">
      <button
        type="button"
        data-testid="nav-logout"
        className={
          inMenu
            ? "block w-full px-3 py-1.5 text-left text-sm text-ink-2 hover:bg-surface-2"
            : "rounded-sf border border-line px-2 py-1.5 text-sm text-ink-2 hover:bg-surface-2"
        }
        onClick={() => void onLogout()}
      >
        {STR.nav.logout}
      </button>
    </HelpTip>
  );

  return (
    <div ref={rootRef} className="relative flex items-center gap-2" onBlur={onRootBlur}>
      <HelpTip action="nav-user">
        <button
          type="button"
          ref={buttonRef}
          data-testid="nav-user"
          translate="no"
          aria-expanded={open}
          aria-controls={open ? "user-menu" : undefined}
          className="rounded-sf border border-line px-2 py-1.5 text-sm text-ink-2 hover:bg-surface-2"
          onClick={() => setOpen((v) => !v)}
        >
          {user.username}
        </button>
      </HelpTip>
      {localMode ? (
        <span
          data-testid="local-mode"
          className="rounded-sf bg-surface-2 px-1.5 py-0.5 text-xs text-muted"
        >
          {STR.login.localMode}
        </span>
      ) : null}
      {!open && !localMode ? logoutBtn(false) : null}
      {open ? (
        <nav
          id="user-menu"
          data-testid="user-menu"
          aria-label={U.label}
          className="fixed right-2 z-20 w-72 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-sf border border-line bg-surface py-1 shadow-sm"
          style={{
            top: "calc(var(--sf-header-h, 0px) + 4px)",
            maxHeight: "calc(100vh - var(--sf-header-h, 0px) - 8px)",
          }}
        >
          <MenuSection
            headingId="user-menu-mine"
            heading={U.groupMine}
            items={mine}
            pathname={pathname}
            onNavigate={close}
          />
          <MenuSection
            headingId="user-menu-work"
            heading={U.groupWork}
            items={work}
            pathname={pathname}
            onNavigate={close}
          />
          {user.role === "admin" ? (
            <AdminBranch
              pathname={pathname}
              open={adminOpen}
              onToggle={toggleAdmin}
              onNavigate={close}
              groups={adminGroups}
            />
          ) : null}
          {!localMode ? <div className="mt-1 border-t border-line">{logoutBtn(true)}</div> : null}
        </nav>
      ) : null}
    </div>
  );
}
