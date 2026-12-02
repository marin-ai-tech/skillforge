import { readBlob } from "../blobs.ts";
import type { Database } from "../repo.ts";
import { getVersion } from "../repo.ts";
import { a2aPolicyVerdict, cardInterfaces } from "./policy.ts";

/**
 * a2a-agent-type: the A2A section of an a2a-agent card. A whitelist of the stored snapshot (what a reviewer and a
 * client need) with the verdict of the CURRENT A2A policy; authorization schemes are named by kind, never by value.
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export type A2aSchemeKind =
  "http-bearer" | "http" | "api-key" | "oauth2" | "openid-connect" | "mtls" | "unknown";

/** The kind of one A2A 1.0 SecurityScheme by its oneof key. */
export function schemeKind(scheme: unknown): A2aSchemeKind {
  if (!isObj(scheme)) return "unknown";
  const http = scheme.httpAuthSecurityScheme;
  if (isObj(http))
    return String(http.scheme ?? "").toLowerCase() === "bearer" ? "http-bearer" : "http";
  if (isObj(scheme.apiKeySecurityScheme)) return "api-key";
  if (isObj(scheme.oauth2SecurityScheme)) return "oauth2";
  if (isObj(scheme.openIdConnectSecurityScheme)) return "openid-connect";
  if (isObj(scheme.mtlsSecurityScheme)) return "mtls";
  return "unknown";
}

function cardText(dataDir: string, files: Array<{ path: string; sha256: string }>): string | null {
  const file = files.find((f) => /(^|\/)agent-card\.json$/.test(f.path));
  if (!file) return null;
  try {
    return Buffer.from(readBlob(dataDir, file.sha256)).toString("utf8");
  } catch {
    return null;
  }
}

function provider(card: Obj): { organization: string; url: string } | null {
  const p = card.provider;
  if (!isObj(p) || !text(p.organization) || !text(p.url)) return null;
  return { organization: p.organization as string, url: p.url as string };
}

function cardView(card: Obj) {
  const caps = isObj(card.capabilities) ? card.capabilities : {};
  return {
    name: text(card.name),
    description: text(card.description),
    agent_version: text(card.version),
    provider: provider(card),
    documentation_url: text(card.documentationUrl),
    interfaces: objects(card.supportedInterfaces).map((i) => ({
      url: text(i.url) ?? "",
      protocol_binding: text(i.protocolBinding) ?? "",
      protocol_version: text(i.protocolVersion) ?? "",
    })),
    security_schemes: Object.entries(isObj(card.securitySchemes) ? card.securitySchemes : {}).map(
      ([id, scheme]) => ({ id, kind: schemeKind(scheme) }),
    ),
    capabilities: {
      streaming: caps.streaming === true,
      push_notifications: caps.pushNotifications === true,
    },
    skills: objects(card.skills).map((s) => ({
      id: text(s.id) ?? "",
      name: text(s.name) ?? "",
      description: text(s.description),
      tags: strings(s.tags),
    })),
  };
}

export function a2aSection(db: Database, dataDir: string, artifactId: string, version: string) {
  const detail = getVersion(db, artifactId, version);
  if (!detail) return null;
  const raw = cardText(dataDir, detail.files);
  let card: unknown = null;
  try {
    card = raw === null ? null : JSON.parse(raw);
  } catch {
    card = null;
  }
  if (!isObj(card)) return null;
  const cardUrl = text(detail.frontmatter?.card_url);
  return {
    version,
    card_url: cardUrl,
    fetched_at: detail.published_at,
    ...cardView(card),
    policy: a2aPolicyVerdict(db, { cardUrl, interfaces: cardInterfaces(raw) }),
  };
}
