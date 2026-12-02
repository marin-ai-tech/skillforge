import semver from "semver";
import { a2aUrlProblem, validateName, type Issue } from "@skillforge/core";
import type { Database } from "../repo.ts";
import type { PublishRequestBody } from "../publish/types.ts";
import { a2aPolicyReasons, loadA2aPolicy } from "./policy.ts";

/**
 * a2a-agent-type: the registration of an A2A agent. The request is parsed and its address checked by the type rules
 * and the A2A policy before any request leaves the registry; the fetched card then becomes a version of two files
 * published the ordinary way (`prepareArtifactPublish` with the registration flag).
 */

export type Registration = {
  name: string;
  cardUrl: string;
  description: string | null;
  tags: string[];
  version: string | null;
  visibility: unknown;
  ownerTeam: unknown;
};

export type RegistrationCheck =
  | { ok: true; registration: Registration }
  | { ok: false; status: 400 | 422; payload: Record<string, unknown> };

const bad = (message: string): RegistrationCheck => ({
  ok: false,
  status: 400,
  payload: { error: "bad_request", message },
});
const refused = (errors: Issue[]): RegistrationCheck => ({
  ok: false,
  status: 422,
  payload: { error: "validation_failed", errors, warnings: [] },
});

const optionalText = (v: unknown): string | null | undefined =>
  v === undefined || v === null ? null : typeof v === "string" ? v : undefined;

function parseTags(v: unknown): string[] | null {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) && v.every((t) => typeof t === "string") ? (v as string[]) : null;
}

function parseBody(raw: unknown): RegistrationCheck {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad("body must be an object");
  const b = raw as Record<string, unknown>;
  if (!validateName(b.name)) return bad("name must be a kebab-case name");
  if (typeof b.card_url !== "string" || b.card_url.trim() === "")
    return bad("card_url is required");
  const description = optionalText(b.description);
  const version = optionalText(b.version);
  const tags = parseTags(b.tags);
  if (description === undefined || version === undefined || tags === null) {
    return bad("description and version must be strings, tags a list of strings");
  }
  return {
    ok: true,
    registration: {
      name: b.name,
      cardUrl: b.card_url,
      description,
      tags,
      version,
      visibility: b.visibility,
      ownerTeam: b.owner_team,
    },
  };
}

/** The request, or the refusal to answer with; no request to the agent is made here. */
export function checkRegistration(db: Database, raw: unknown): RegistrationCheck {
  const parsed = parseBody(raw);
  if (!parsed.ok) return parsed;
  const { cardUrl } = parsed.registration;
  const problem = a2aUrlProblem(cardUrl);
  if (problem) {
    return refused([{ code: "E_A2A_URL_INVALID", message: `card_url ${problem}`, path: "A2A.md" }]);
  }
  const reasons = a2aPolicyReasons(loadA2aPolicy(db), { cardUrl, interfaces: [] });
  if (reasons.length > 0) {
    return refused([{ code: "E_A2A_POLICY", message: reasons.join("; "), path: "A2A.md" }]);
  }
  return parsed;
}

function cardFields(bytes: Uint8Array): {
  version: string | null;
  description: string | null;
  title: string | null;
} {
  try {
    const card = JSON.parse(Buffer.from(bytes).toString("utf8")) as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);
    return {
      version: text(card.version),
      description: text(card.description),
      title: text(card.name),
    };
  } catch {
    return { version: null, description: null, title: null };
  }
}

/** The version: the request's, else the card's when it is semver; null when neither gives one. */
export function registrationVersion(r: Registration, bytes: Uint8Array): string | null {
  if (r.version !== null) return r.version;
  const v = cardFields(bytes).version;
  return v !== null && semver.valid(v) === v ? v : null;
}

/** `A2A.md`: the request's fields and the card's description; no time, so the same card gives the same digest. */
function a2aMarkdown(r: Registration, bytes: Uint8Array): string {
  const card = cardFields(bytes);
  const description = r.description ?? card.description ?? `A2A agent ${r.name}`;
  const lines = [
    "---",
    `name: ${r.name}`,
    `description: ${JSON.stringify(description)}`,
    ...(r.tags.length > 0 ? [`tags: ${JSON.stringify(r.tags)}`] : []),
    `card_url: ${JSON.stringify(r.cardUrl)}`,
    "---",
    "",
    `# ${(card.title ?? r.name).replace(/\s+/g, " ").trim()}`,
    "",
    "An A2A agent. The registry fetched its agent card from `card_url` itself: see `agent-card.json`.",
    "",
  ];
  return lines.join("\n");
}

/** The publish body of the registration: two files, the card byte for byte. */
export function registrationBody(
  r: Registration,
  bytes: Uint8Array,
  version: string,
): PublishRequestBody {
  return {
    type: "a2a-agent",
    version,
    files: [
      {
        path: `${r.name}/A2A.md`,
        content_base64: Buffer.from(a2aMarkdown(r, bytes)).toString("base64"),
      },
      { path: `${r.name}/agent-card.json`, content_base64: Buffer.from(bytes).toString("base64") },
    ],
    ...(r.visibility !== undefined ? { visibility: r.visibility } : {}),
    ...(r.ownerTeam !== undefined ? { owner_team: r.ownerTeam } : {}),
  };
}
