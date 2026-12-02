import { ISSUE_CODES } from "./types.ts";
import type { Issue } from "./types.ts";

/**
 * a2a-agent-type: checks of an A2A 1.0 agent card (`specification/a2a.proto`, fields with `field_behavior =
 * REQUIRED`) and of the addresses it names. Messages name fields, never values.
 */

const CARD = "agent-card.json";
type Obj = Record<string, unknown>;

/** Query parameter names that carry a key; the same list as for MCP server addresses. */
const SECRET_QUERY_NAMES = new Set([
  "key",
  "token",
  "secret",
  "password",
  "auth",
  "sig",
  "api_key",
]);

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isTextList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

function ipv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return null;
  const n = parts.map(Number);
  return n.every((x) => x <= 255) ? n : null;
}

/**
 * True for an IP literal of an internal network: 10/8, 172.16/12, 192.168/16, 127/8, ::1 or fc00::/7. A host name is never
 * internal here: only a literal cannot be re-pointed by DNS.
 */
export function isInternalIpLiteral(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const v4 = ipv4(host);
  if (v4) {
    const [a, b] = v4 as [number, number, number, number];
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  // Review of a2a-agent-type: fc00::/7 is a first hextet of four digits fc00–fdff (`fc:1::` is 0x00fc, not internal).
  return host === "::1" || /^f[cd][0-9a-f]{2}:/.test(host);
}

/** Why an address of an A2A agent is refused, or null: https anywhere, http only to an internal IP literal. */
export function a2aUrlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "is not a URL";
  }
  if (u.username !== "" || u.password !== "") return "must not carry credentials";
  const keys = [...u.searchParams.keys()].map((k) => k.toLowerCase());
  if (keys.some((k) => SECRET_QUERY_NAMES.has(k))) return "must not carry a key in the query";
  if (u.protocol === "https:") return null;
  if (u.protocol === "http:") {
    return isInternalIpLiteral(u.hostname) ? null : "may use http only with an internal IP address";
  }
  return "must use https, or http with an internal IP address";
}

function invalid(errors: Issue[], message: string): void {
  errors.push({ code: ISSUE_CODES.E_A2A_CARD_INVALID, message, path: CARD });
}

function checkInterfaces(card: Obj, errors: Issue[]): void {
  const list = card.supportedInterfaces;
  if (!Array.isArray(list) || list.length === 0) {
    invalid(errors, "supportedInterfaces must be a non-empty list (A2A 1.0)");
    return;
  }
  list.forEach((item, i) => {
    const where = `supportedInterfaces[${i}]`;
    if (!isObj(item)) return invalid(errors, `${where} must be an object`);
    for (const field of ["url", "protocolBinding", "protocolVersion"]) {
      if (!isText(item[field])) invalid(errors, `${where}.${field} is required`);
    }
    if (isText(item.url)) {
      const problem = a2aUrlProblem(item.url);
      if (problem) {
        errors.push({
          code: ISSUE_CODES.E_A2A_URL_INVALID,
          message: `${where}.url ${problem}`,
          path: CARD,
        });
      }
    }
  });
}

function checkSkills(card: Obj, errors: Issue[]): void {
  if (!Array.isArray(card.skills)) return invalid(errors, "skills must be a list");
  card.skills.forEach((skill, i) => {
    const where = `skills[${i}]`;
    if (!isObj(skill)) return invalid(errors, `${where} must be an object`);
    for (const field of ["id", "name", "description"]) {
      if (!isText(skill[field])) invalid(errors, `${where}.${field} is required`);
    }
    if (!isTextList(skill.tags)) invalid(errors, `${where}.tags must be a list of strings`);
  });
}

function checkTopLevel(card: Obj, errors: Issue[]): void {
  for (const field of ["name", "description", "version"]) {
    if (!isText(card[field])) invalid(errors, `${field} is required`);
  }
  if (!isObj(card.capabilities)) invalid(errors, "capabilities must be an object");
  for (const field of ["defaultInputModes", "defaultOutputModes"]) {
    if (!isTextList(card[field])) invalid(errors, `${field} must be a list of strings`);
  }
  if (card.provider !== undefined) {
    const p = card.provider;
    if (!isObj(p) || !isText(p.url) || !isText(p.organization)) {
      invalid(errors, "provider needs url and organization");
    }
  }
}

/** The parsed card, or null with E_A2A_CARD_INVALID; problems of the card are pushed to `errors`. */
export function checkAgentCard(text: string | undefined, errors: Issue[]): Obj | null {
  if (text === undefined) {
    invalid(errors, `${CARD} is missing`);
    return null;
  }
  let card: unknown;
  try {
    card = JSON.parse(text);
  } catch {
    invalid(errors, `${CARD} is not JSON`);
    return null;
  }
  if (!isObj(card)) {
    invalid(errors, `${CARD} must be a JSON object`);
    return null;
  }
  checkTopLevel(card, errors);
  checkInterfaces(card, errors);
  checkSkills(card, errors);
  return card;
}

/** `card_url` of A2A.md: required and an allowed kind of address. */
export function checkCardUrl(value: unknown, errors: Issue[]): void {
  if (!isText(value)) {
    errors.push({
      code: ISSUE_CODES.E_A2A_URL_INVALID,
      message: "card_url is required",
      path: "A2A.md",
    });
    return;
  }
  const problem = a2aUrlProblem(value);
  if (problem) {
    errors.push({
      code: ISSUE_CODES.E_A2A_URL_INVALID,
      message: `card_url ${problem}`,
      path: "A2A.md",
    });
  }
}
