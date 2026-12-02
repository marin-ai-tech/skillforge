import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Moon, Sun, Monitor, Bell } from "lucide-react";
import { cycleTheme, initTheme, type Theme } from "../lib/theme.ts";
import { STR } from "../lib/strings.ts";
import { LANGS, nativeName, setLang, useLang, type Lang } from "../i18n/index.ts";
import { roleAtLeast, useMe } from "../lib/auth.tsx";
import { navCurrent } from "../lib/nav-current.ts";
import { UserMenu } from "../components/UserMenu.tsx";
import { HelpPanel } from "../components/HelpPanel.tsx";
import { HelpTip } from "../components/HelpTip.tsx";
import { useHeightVar } from "../components/StickyBar.tsx";
import { ApiError, getPluginsUi, listNews, listNotifications } from "../api/client.ts";
import type { Action } from "../help/registry.ts";

/**
 * The unread news count for the header item. Off on `/news` itself: the page marks the feed seen and its own request
 * is the only feed request there; the count is read again when another page shows the header.
 */
function useNewsUnread(signedIn: boolean): number {
  const { pathname } = useLocation();
  const onNews = pathname === "/news";
  const q = useQuery({
    queryKey: ["news-unread"],
    queryFn: async () => (await listNews({ limit: 1 })).unread_count,
    enabled: signedIn && !onNews,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
  return signedIn && !onNews ? (q.data ?? 0) : 0;
}

const NAV_LINK = "text-sm text-ink-2 no-underline hover:text-accent";

function HeaderNavLink({
  to,
  testId,
  action,
  children,
  translate,
  className = NAV_LINK,
}: {
  to: string;
  testId: string;
  action?: Action;
  children: ReactNode;
  translate?: "no";
  className?: string;
}) {
  const { pathname } = useLocation();
  const link = (
    <Link
      to={to}
      data-testid={testId}
      translate={translate}
      aria-current={navCurrent(pathname, to) ? "page" : undefined}
      className={className}
    >
      {children}
    </Link>
  );
  return action ? <HelpTip action={action}>{link}</HelpTip> : link;
}

/** Header item News: the unread count is part of its accessible name («News, 3 unread»). */
function NewsNav({ signedIn }: { signedIn: boolean }) {
  const unread = useNewsUnread(signedIn);
  const { pathname } = useLocation();
  return (
    <HelpTip action="nav-news">
      <Link
        to="/news"
        data-testid="nav-news"
        aria-current={navCurrent(pathname, "/news") ? "page" : undefined}
        aria-label={unread > 0 ? STR.news.navUnread(unread) : undefined}
        className="inline-flex min-h-6 items-center gap-1 text-sm text-ink-2 no-underline hover:text-accent"
      >
        {STR.news.nav}
        {unread > 0 ? (
          <span
            data-testid="nav-news-count"
            aria-hidden
            className="rounded-sf bg-accent px-1.5 py-0.5 text-xs font-medium text-on-accent"
          >
            {unread}
          </span>
        ) : null}
      </Link>
    </HelpTip>
  );
}

function ThemeIcon({ theme }: { theme: Theme }) {
  if (theme === "dark") return <Moon className="h-4 w-4" aria-hidden />;
  if (theme === "light") return <Sun className="h-4 w-4" aria-hidden />;
  return <Monitor className="h-4 w-4" aria-hidden />;
}

/** Interface language choice; nothing to choose when only one dictionary is built in. */
function LangSwitch({ lang }: { lang: Lang }) {
  if (LANGS.length < 2) return null;
  return (
    <HelpTip action="lang-switch">
      <select
        data-testid="lang-switch"
        aria-label={STR.meta.langSwitch}
        value={lang}
        onChange={(e) => setLang(e.target.value)}
        className="rounded-sf border border-line bg-bg px-2 py-1.5 text-sm text-ink-2"
      >
        {LANGS.map((l) => (
          <option key={l} value={l}>
            {nativeName(l)}
          </option>
        ))}
      </select>
    </HelpTip>
  );
}

function HeaderSections({
  role,
  signedIn,
  pluginNav,
}: {
  role: Parameters<typeof roleAtLeast>[0];
  signedIn: boolean;
  pluginNav: Array<{ plugin: string; id: string; path: string; label: string }>;
}) {
  return (
    <>
      <HeaderNavLink to="/artifacts" testId="nav-catalog" action="nav-catalog">
        {STR.nav.catalog}
      </HeaderNavLink>
      {roleAtLeast(role, "contributor") ? (
        <HeaderNavLink to="/publish" testId="nav-publish" action="nav-publish">
          {STR.nav.publish}
        </HeaderNavLink>
      ) : null}
      {signedIn ? (
        <HeaderNavLink to="/teams" testId="nav-teams">
          {STR.nav.teams}
        </HeaderNavLink>
      ) : null}
      <HeaderNavLink to="/metrics" testId="nav-metrics">
        {STR.nav.metrics}
      </HeaderNavLink>
      <NewsNav signedIn={signedIn} />
      {pluginNav.map((item) => (
        <HeaderNavLink
          key={`${item.plugin}-${item.id}`}
          to={item.path}
          testId={`nav-ext-${item.plugin}-${item.id}`}
          translate="no"
        >
          {item.label}
        </HeaderNavLink>
      ))}
      {roleAtLeast(role, "reviewer") ? (
        <HeaderNavLink to="/start" testId="nav-start">
          {STR.nav.start}
        </HeaderNavLink>
      ) : null}
      <HeaderNavLink to="/help" testId="nav-help">
        {STR.nav.help}
      </HeaderNavLink>
    </>
  );
}

export function Layout() {
  const navigate = useNavigate();
  const lang = useLang();
  const searchRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  useHeightVar(headerRef, "--sf-header-h");
  const [theme, setThemeState] = useState<Theme>("system");
  const [q, setQ] = useState("");
  const meQuery = useMe();
  const user = meQuery.data ?? null;
  const pluginsUi = useQuery({
    queryKey: ["plugins-ui"],
    queryFn: getPluginsUi,
    staleTime: 60_000,
  });
  const [notifStopped, setNotifStopped] = useState(false);
  const unreadQ = useQuery({
    queryKey: ["notif-unread"],
    queryFn: async () => {
      try {
        return await listNotifications({ unread: true, limit: 1 });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          setNotifStopped(true);
        }
        throw e;
      }
    },
    enabled: !!user && !notifStopped,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
  useEffect(() => {
    if (!user || notifStopped) return;
    const onFocus = () => {
      void unreadQ.refetch();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [user, notifStopped, unreadQ]);

  useEffect(() => {
    setThemeState(initTheme());
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="min-h-screen bg-bg text-ink">
      <header ref={headerRef} className="sticky top-0 z-40 border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-3 px-4 py-3">
          <Link to="/" className="text-base font-semibold text-ink no-underline">
            {STR.nav.brand}
          </Link>
          <HeaderSections
            role={user?.role}
            signedIn={!!user}
            pluginNav={pluginsUi.data?.nav ?? []}
          />
          <form
            className="ml-auto flex min-w-[200px] flex-1 max-w-md"
            onSubmit={(e) => {
              e.preventDefault();
              const value = q.trim();
              navigate(value ? `/artifacts?q=${encodeURIComponent(value)}` : "/artifacts");
            }}
          >
            <HelpTip action="nav-search">
              <input
                ref={searchRef}
                data-testid="nav-search"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={STR.nav.searchPlaceholder}
                className="w-full rounded-sf border border-line bg-bg px-3 py-1.5 text-sm text-ink placeholder:text-muted"
              />
            </HelpTip>
          </form>
          {user ? (
            <HelpTip action="nav-notifications">
              <Link
                to="/me/notifications"
                data-testid="nav-notifications"
                className="relative inline-flex items-center rounded-sf border border-line px-2 py-1.5 text-sm text-ink-2 hover:bg-surface-2"
                aria-label={STR.nav.notifications}
              >
                <Bell className="h-4 w-4" aria-hidden />
                {(unreadQ.data?.unread_count ?? 0) > 0 ? (
                  <span
                    data-testid="notif-count"
                    className="ml-1 rounded-sf bg-accent px-1.5 py-0.5 text-xs font-medium text-on-accent"
                  >
                    {unreadQ.data!.unread_count}
                  </span>
                ) : null}
              </Link>
            </HelpTip>
          ) : null}
          {/* While the session loads, the place stays empty: neither Sign in nor the menu flashes (fix-session-ui). */}
          {user ? (
            <UserMenu user={user} />
          ) : meQuery.isPending ? null : (
            <HelpTip action="nav-login">
              <Link
                to="/login"
                data-testid="nav-login"
                className="rounded-sf border border-line px-2 py-1.5 text-sm text-ink-2 no-underline hover:bg-surface-2"
              >
                {STR.nav.login}
              </Link>
            </HelpTip>
          )}
          <LangSwitch lang={lang} />
          <HelpTip action="theme-toggle">
            <button
              type="button"
              data-testid="theme-toggle"
              aria-label={STR.nav.theme}
              className="inline-flex items-center gap-1 rounded-sf border border-line px-2 py-1.5 text-sm text-ink-2 hover:bg-surface-2"
              onClick={() => setThemeState(cycleTheme())}
            >
              <ThemeIcon theme={theme} />
              <span className="sr-only">{STR.nav.themeNames[theme]}</span>
            </button>
          </HelpTip>
        </div>
      </header>
      <main className="mx-auto max-w-[1200px] px-4 py-6">
        <Outlet />
      </main>
      <HelpPanel />
    </div>
  );
}
