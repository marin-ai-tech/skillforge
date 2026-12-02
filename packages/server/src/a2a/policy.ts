import { isInternalIpLiteral, type Issue, type ParsedArtifact } from "@skillforge/core";
import type { Database } from "../repo.ts";

/**
 * Which addresses an A2A agent card and its interfaces may come from (a2a-agent-type). Admin only, one row. An entry
 * is `https://host[:port]`, `https://*.domain`, or, for an internal network, `http://<internal IP literal>:<port>`.
 */
export type A2aPolicy = { card_origins: string[] };

export const DEFAULT_A2A_POLICY: A2aPolicy = { card_origins: [] };
const MAX_ORIGINS = 100;

export class A2aPolicyError extends Error {}

function bare(u: URL): boolean {
  return (
    u.username === "" &&
    u.password === "" &&
    (u.pathname === "/" || u.pathname === "") &&
    u.search === "" &&
    u.hash === ""
  );
}

/** True for one of the three kinds of entry, written in its canonical form. */
function isOriginEntry(value: string): boolean {
  const wildcard = value.startsWith("https://*.");
  let u: URL;
  try {
    u = new URL(wildcard ? value.replace("https://*.", "https://") : value);
  } catch {
    return false;
  }
  if (!bare(u)) return false;
  if (u.protocol === "https:") return `https://${wildcard ? "*." : ""}${u.host}` === value;
  if (u.protocol !== "http:" || wildcard) return false;
  return u.port !== "" && isInternalIpLiteral(u.hostname) && `http://${u.host}` === value;
}

function parseOrigins(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_ORIGINS) {
    throw new A2aPolicyError(`card_origins must be a list of at most ${MAX_ORIGINS} origins`);
  }
  for (const v of value) {
    if (typeof v !== "string" || !isOriginEntry(v)) {
      throw new A2aPolicyError(
        "each card origin must be https://host[:port], https://*.domain or http://<internal IP address>:<port>",
      );
    }
  }
  return [...new Set(value as string[])];
}

export function applyA2aPolicyPatch(current: A2aPolicy, body: unknown): A2aPolicy {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new A2aPolicyError("body must be an object");
  }
  const next = { ...current };
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    if (key === "card_origins") next.card_origins = parseOrigins(value);
    else throw new A2aPolicyError(`unknown field ${key}`);
  }
  return next;
}

export function loadA2aPolicy(db: Database): A2aPolicy {
  const row = db.prepare("SELECT settings FROM a2a_policy WHERE id = 1").get() as
    { settings: string } | undefined;
  if (!row) return { card_origins: [] };
  try {
    return applyA2aPolicyPatch({ card_origins: [] }, JSON.parse(row.settings));
  } catch {
    return { card_origins: [] };
  }
}

export function saveA2aPolicy(db: Database, policy: A2aPolicy, actor: string): void {
  db.prepare(
    `INSERT INTO a2a_policy (id, settings, updated_by, updated_at) VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET settings = excluded.settings, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  ).run(JSON.stringify(policy), actor, new Date().toISOString());
}

/** `scheme://host[:port]` of an address, or null when it does not parse. */
export function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

function originAllowed(origin: string, allowed: readonly string[]): boolean {
  return allowed.some((entry) => {
    if (!entry.startsWith("https://*.")) return entry === origin;
    return origin.startsWith("https://") && origin.endsWith(`.${entry.slice("https://*.".length)}`);
  });
}

/** The addresses an A2A agent names: the card's own and those of its interfaces. */
export type A2aAddresses = { cardUrl: string | null; interfaces: string[] };

/** Why the policy refuses these addresses; field names and origins only, never paths or queries. */
export function a2aPolicyReasons(policy: A2aPolicy, a: A2aAddresses): string[] {
  const reasons: string[] = [];
  const check = (field: string, url: string | null) => {
    const origin = url === null ? null : originOf(url);
    if (origin === null) return;
    if (!originAllowed(origin, policy.card_origins)) {
      reasons.push(`${field} ${origin} is not in the A2A policy's card origins`);
    }
  };
  check("card_url", a.cardUrl);
  a.interfaces.forEach((url, i) => check(`supportedInterfaces[${i}].url`, url));
  return reasons;
}

/** The addresses of a parsed card text; unparsable parts are left out (the type checks report them). */
export function cardInterfaces(cardText: string | null): string[] {
  if (cardText === null) return [];
  try {
    const card = JSON.parse(cardText) as { supportedInterfaces?: unknown };
    if (!Array.isArray(card.supportedInterfaces)) return [];
    return card.supportedInterfaces
      .map((i: unknown) => (i && typeof i === "object" ? (i as { url?: unknown }).url : null))
      .filter((u): u is string => typeof u === "string");
  } catch {
    return [];
  }
}

function addressesOf(artifact: ParsedArtifact): A2aAddresses {
  const cardUrl = artifact.frontmatter?.card_url;
  const card = artifact.canonical.find((c) => /(^|\/)agent-card\.json$/.test(c.path));
  return {
    cardUrl: typeof cardUrl === "string" ? cardUrl : null,
    interfaces: cardInterfaces(card ? Buffer.from(card.content).toString("utf8") : null),
  };
}

/** Publish gate: one blocking issue when the policy refuses an a2a-agent version. */
export function a2aPolicyBlock(db: Database, artifact: ParsedArtifact): Issue | null {
  if (artifact.type !== "a2a-agent") return null;
  const reasons = a2aPolicyReasons(loadA2aPolicy(db), addressesOf(artifact));
  if (reasons.length === 0) return null;
  return { code: "E_A2A_POLICY", message: reasons.join("; "), path: "agent-card.json" };
}

/** The current policy's verdict on stored addresses (the policy may have changed since the snapshot). */
export function a2aPolicyVerdict(
  db: Database,
  a: A2aAddresses,
): { allowed: boolean; reasons: string[] } {
  const reasons = a2aPolicyReasons(loadA2aPolicy(db), a);
  return { allowed: reasons.length === 0, reasons };
}
