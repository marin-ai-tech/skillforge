import { FALLBACK_TYPE_IDS } from "./artifact-types.ts";

const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * The same artifact field rule as the server: `<type>/<name>` with a known
 * artifact type and the kebab-case name rule (1–64 characters).
 */
export function parseArtifactRef(value: unknown): { type: string; name: string } | null {
  if (typeof value !== "string") return null;
  const slash = value.indexOf("/");
  if (slash <= 0) return null;
  const type = value.slice(0, slash);
  const name = value.slice(slash + 1);
  if (!(FALLBACK_TYPE_IDS as readonly string[]).includes(type)) return null;
  if (name.length < 1 || name.length > 64 || !NAME_RE.test(name)) return null;
  return { type, name };
}

export function artifactRefString(value: unknown): string | null {
  const parsed = parseArtifactRef(value);
  return parsed ? `${parsed.type}/${parsed.name}` : null;
}
