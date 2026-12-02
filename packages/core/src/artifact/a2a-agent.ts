import { ISSUE_CODES } from "./types.ts";
import type { Issue, ParseInput } from "./types.ts";
import type { NormalizedFile } from "./paths.ts";
import { toUint8Array } from "./paths.ts";
import { contentToString, extractFrontmatter, extractTags } from "./frontmatter.ts";
import { validateName, resolveDescription, checkInputName, type TypeParseOk } from "./skill.ts";
import { compareUtf8Paths } from "../digest.ts";
import { checkAgentCard, checkCardUrl } from "./a2a-agent-checks.ts";

const A2A_MD = "A2A.md";
const CARD_JSON = "agent-card.json";

function empty(errors: Issue[], warnings: Issue[]): TypeParseOk {
  return {
    name: "",
    description: "",
    displayName: null,
    tags: [],
    frontmatter: null,
    canonical: [],
    errors,
    warnings,
  };
}

function resolveName(
  fm: Record<string, unknown>,
  rootDir: string | null,
  input: ParseInput,
  errors: Issue[],
): string {
  if (!validateName(fm.name)) {
    errors.push({
      code: ISSUE_CODES.E_NAME_INVALID,
      message: `Invalid A2A agent name: ${String(fm.name)}`,
      path: A2A_MD,
    });
    return "";
  }
  const name = fm.name;
  checkInputName(input, name, errors);
  if (rootDir && rootDir !== name) {
    errors.push({
      code: ISSUE_CODES.E_NAME_DIR_MISMATCH,
      message: `Directory "${rootDir}" does not match name "${name}"`,
      path: A2A_MD,
    });
  }
  return name;
}

/**
 * An A2A agent (a2a-agent-type): `A2A.md` (name, description, tags, `card_url`, `fetched_at`, documentation) and
 * `agent-card.json`, the agent card as the registry fetched it. Canonical paths live under `a2a/<name>/`.
 */
export function parseA2aAgent(
  files: NormalizedFile[],
  rootDir: string | null,
  input: ParseInput,
): TypeParseOk {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const md = files.find((f) => f.path === A2A_MD || f.path.toLowerCase() === "a2a.md");
  const extracted = md ? extractFrontmatter(contentToString(md.content)) : null;
  if (!extracted || !extracted.hasBlock || !extracted.frontmatter) {
    errors.push({
      code: ISSUE_CODES.E_FRONTMATTER_MISSING,
      message: "An A2A agent requires A2A.md with YAML frontmatter",
      path: A2A_MD,
    });
    return empty(errors, warnings);
  }
  const fm = { ...extracted.frontmatter };
  const name = resolveName(fm, rootDir, input, errors);
  const description = resolveDescription(input, fm.description, errors);
  checkCardUrl(fm.card_url, errors);
  const card = files.find((f) => f.path === CARD_JSON);
  checkAgentCard(card ? contentToString(card.content) : undefined, errors);

  const prefix = name ? `a2a/${name}/` : "a2a/";
  const canonical = files
    .map((f) => ({ path: `${prefix}${f.path}`, content: toUint8Array(f.content) }))
    .sort((a, b) => compareUtf8Paths(a.path, b.path));
  return {
    name,
    description,
    displayName: null,
    tags: extractTags(fm),
    frontmatter: fm,
    canonical,
    errors,
    warnings,
  };
}
