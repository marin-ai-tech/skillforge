/** Exact path, or a nested page, except `/me` which matches only itself. */
export function navCurrent(pathname: string, to: string): boolean {
  if (to === "/me") return pathname === "/me";
  return pathname === to || pathname.startsWith(`${to}/`);
}
